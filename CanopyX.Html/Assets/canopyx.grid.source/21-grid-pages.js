  // ---------- bounded host windows; selection identities are independent of cached pages ----------
  Object.assign(DataGrid.prototype, {
    requestPage(query, signal) { return this.runGridHook(signal => this.source.query(query, { signal }), signal); },

    async waitForQuery() {
      while (!this.destroyed && this.pendingQuery) await new Promise(resolve => setTimeout(resolve, 16));
    },

    storePage(page) {
      const rows = page.items.map((item, i) => ({ key: item.id, h: item, _ri: page.offset + i, hpx: this.rowH }));
      const incoming = new Map(rows.map(row => [row.key, row._ri]));
      for (const cached of this.rowCache.values()) if (incoming.has(cached.key) && incoming.get(cached.key) !== cached._ri)
        throw new Error("CanopyX: inconsistent grid row identity.");
      for (const row of rows) {
        const existing = this.rowCache.get(row._ri);
        if (existing && existing.key !== row.key) throw new Error("CanopyX: inconsistent grid row identity.");
      }
      const retained = rows.map(row => this.rowCache.get(row._ri) || row);
      let restoreFocus = false;
      for (const row of retained) {
        const placeholder = this.placeholders.get(row._ri);
        if (this.focused === placeholder) {
          const element = this.rendered.get(placeholder);
          restoreFocus = !!(element && element.contains(document.activeElement));
          this.focused = row;
        }
        this.placeholders.delete(row._ri); this.rowCache.set(row._ri, row);
      }
      this.pages.set(page.offset, { rows: retained, offset: page.offset }); this.version++;
      return restoreFocus;
    },

    trimPages() {
      if (!this.window || this.pages.size <= this.cachePageLimit) return;
      const ranges = this.window.ranges || [this.window];
      const retained = page => page.rows?.includes(this.focused) || ranges.some(range => page.offset <= range.last &&
        page.offset + (page.rows?.length ?? this.pageSize) > range.first);
      const center = (this.window.first + this.window.last) / 2;
      // Loaded and failed pages share the same bounded window and focus retention rules.
      const removable = [...this.pages.values()].filter(page => !retained(page));
      removable.sort((a, b) => Math.abs(b.offset - center) - Math.abs(a.offset - center));
      while (this.pages.size > this.cachePageLimit && removable.length) {
        const page = removable.shift(); this.pages.delete(page.offset);
        for (const row of page.rows || []) if (this.rowCache.get(row._ri) === row) this.rowCache.delete(row._ri);
      }
    },

    loadWindow() {
      if (this.cursor || !this.window || !this.snapshot || this.pendingQuery || this.destroyed) return;
      const offsets = new Set();
      const bounds = this.rowBounds();
      for (const range of this.window.ranges || [this.window])
        for (let index = Math.max(bounds.first, range.first); index <= Math.min(bounds.last, range.last); index++)
          if (!this.rowCache.has(index)) offsets.add(Math.floor(index / this.pageSize) * this.pageSize);
      if (this.focused?.status && this.focused._ri >= 0) offsets.add(Math.floor(this.focused._ri / this.pageSize) * this.pageSize);
      for (const offset of offsets) {
        if (this.pendingPages.size >= 4) break;
        if (!this.pendingPages.has(offset) && !this.pages.get(offset)?.error) this.loadPage(offset);
      }
    },

    loadPage(offset) {
      if (this.pendingPages.has(offset)) return this.pendingPages.get(offset).promise;
      const { queryEpoch: epoch, dataLifetime: lifetime, snapshot } = this;
      const query = gridQuery(this.view, { ...this.acceptedQuery, offset, limit: this.pageSize, revision: snapshot.revision });
      const token = {}; this.pendingPages.set(offset, token);
      token.promise = this.requestPage(this.resultQuery(query), lifetime.signal).then(page => {
        if (this.destroyed || epoch !== this.queryEpoch || lifetime !== this.dataLifetime) return;
        const restoreFocus = this.storePage(validateGridPage(page, this.view, query, snapshot));
        if (restoreFocus) {
          this.render();
          const active = document.activeElement, element = this.rendered.get(this.focused);
          if (element && (!active || active === document.body)) element.focus({ preventScroll: true });
        } else this.scheduleRender();
      }).catch(error => {
        if (this.destroyed || epoch !== this.queryEpoch || lifetime !== this.dataLifetime || lifetime.signal.aborted) return;
        // This failure replaces the notice, so its action recovers the rows on show, not an earlier query that failed.
        this.lastFailedQuery = null; this.lastFailedPaging = null; this.lastFailedScopeState = null;
        this.pages.set(offset, { error, offset }); this.version++;
        this.setNotice(error instanceof Error || error instanceof DOMException ? error : fill(this.labels.loadError, { error: String(error) }), true); this.emit("error", { error }); this.scheduleRender();
      }).finally(() => {
        if (this.pendingPages.get(offset) === token) { this.pendingPages.delete(offset); this.loadWindow(); }
      });
      return token.promise;
    },

    async waitForRow(index, epoch, signal) {
      while (!this.destroyed && epoch === this.queryEpoch) {
        if (signal?.aborted) throw new DOMException("Grid navigation cancelled.", "AbortError");
        const row = this.rowItem(index);
        if (!row || row.status !== "loading") return row;
        const offset = Math.floor(index / this.pageSize) * this.pageSize, pending = this.pendingPages.get(offset);
        const wait = pending ? pending.promise : this.pendingPages.size < 4 ? this.loadPage(offset) :
          Promise.race([...this.pendingPages.values()].map(token => token.promise));
        // A reader cancels its wait, while pages already serving the grid keep their own lifetime.
        if (signal) await this.runGridHook(() => wait, signal);
        else await wait;
      }
      throw new DOMException("Grid navigation was superseded.", "AbortError");
    },

    // The notice drops its button when the request starts, so a reader who pressed it goes on to what came of it: the new
    // notice's button, or the rows. A focus the reader moved meanwhile stays.
    retry() {
      const held = this.notice.contains(document.activeElement), done = this.retryRequest();
      return held ? done.finally(() => {
        const active = document.activeElement;
        if (this.destroyed || active && active !== document.body) return;
        const again = this.notice.querySelector(".cx-grid-retry"), row = this.focused || this.rowItem(this.rowAt(this.logicalTop()));
        if (again || !row) (again || this.grid).focus({ preventScroll: true }); else this.setFocus(row, true);
      }) : done;
    },

    retryRequest() {
      const formats = !this.destroyed && this.failedFormatsCode !== undefined && this.loadCellFormats();
      // A page that found newer data cannot be fetched again at the accepted revision: reload the current result instead.
      if (!this.lastFailedQuery && this.snapshotChanged && this.acceptedQuery) {
        const query = this.setQuery(gridQueryStart(this.acceptedQuery, {}));
        return formats ? query.finally(() => formats) : query;
      }
      if (this.lastFailedQuery) {
        const query = this.lastFailedScopeState ? this.setState(this.lastFailedScopeState) : this.setQuery(this.lastFailedQuery, this.lastFailedPaging);
        return formats ? query.finally(() => formats) : query;
      }
      for (const [offset, page] of this.pages) if (page.error) this.pages.delete(offset);
      this.version++; this.setNotice("", false); this.scheduleRender(); return formats || Promise.resolve();
    }
  });
