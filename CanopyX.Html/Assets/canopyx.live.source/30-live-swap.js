  // ---------- live data: the accepted result changes in place ----------
  // A live change keeps the accepted query, its sort, filters and search, and replaces the rows of the result without a new
  // query: the row objects the grid painted stay (so focus, an open editor and the rendered rows follow their records),
  // pending edits are drawn again over the new values, the row at the top of the view stays where it was (unless the view
  // is at its very start and the reader is elsewhere, so new rows at the top show), removed rows leave the selection, and an
  // open record drawer paints the record again at its new place. Pages still loading for the old result are retired. Views
  // whose rows are projected into groups, summaries or detail rows run their query again instead, keep the open drawer and
  // restore the same places.
  Object.assign(DataGrid.prototype, {
    liveInline() { return this.view.source.kind === "inline" && !this.opts.source; },
    /** Whether the accepted result needs group, summary, footer or detail projection. */
    liveProjected() {
      const reporting = this.view.reporting;
      return !!(this.view.footers?.length || reporting && (reporting.grouping || this.acceptedQuery?.groupBy?.length || reporting.aggregates?.length || reporting.detail) || this.opts.detail);
    },
    /**
     * The row that holds the reader's place: the one at the top of the view. When rows changed places (positionOf), that one
     * may have gone anywhere, so it is the focused row, else the visible row that moved as far as most of them did.
     */
    liveAnchor(positionOf) {
      const rows = this.rowProjection || this, top = this.logicalTop();
      let index = rows.rowAt(top), row = this.rowProjection ? rows.rowItem(index) : this.rowCache.get(index);
      if (positionOf) {
        const moves = [];
        for (const item of this.rendered.keys()) {
          const shown = item.status ? -1 : rows.indexOf(item), at = shown < index || rows.rowTop(shown) >= top + this.grid.clientHeight ? -1 : positionOf(item.key);
          // The result can be longer than the one on screen; only a page limits where a row can stay in view.
          if (at >= 0 && (!this.paged || at >= this.pageOffset && at < this.pageOffset + this.pageLength)) moves.push([at - item._ri, item]);
        }
        const focused = this.canvas.contains(document.activeElement) && moves.find(([, item]) => item === this.focused);
        const kept = focused || moves.sort((a, b) => a[0] - b[0])[moves.length >> 1];
        if (kept) { row = kept[1]; index = rows.indexOf(row); }
      }
      return { top, index, id: row && !row.status ? row.key : null, delta: top - rows.rowTop(index) };
    },
    /**
     * Replaces the result: snapshot is { revision, total, matched }, pagesFor(anchorIndex, focusIndex) gives the pages to keep
     * (a Map of offset to owned rows), positionOf(id) a record's new position (-1 when it left), changed the rows by id that
     * changed (with their changed columns), removed the ids that are gone, shifted whether positions may have moved, and
     * reordered whether the source sent its rows in another order.
     */
    liveSwap(snapshot, pagesFor, positionOf, changed, removed, shifted = true, reordered = false) {
      const first = !this.liveFilled;
      const hadFocus = this.canvas.contains(document.activeElement), anchor = this.liveAnchor(reordered && positionOf), old = new Map();
      const focused = this.focused, focusIndex = focused ? focused._ri : -1, focusId = focused && !focused.status ? focused.key : null;
      for (const row of this.rowCache.values()) old.set(row.key, row);
      if (this.pageAll) this.pageLength = this.allRowsLength();
      const length = this.pageLength;
      if (this.paged && !this.cursor && this.pageOffset > 0 && this.pageOffset >= snapshot.matched)
        this.pageOffset = Math.max(0, Math.floor((snapshot.matched - 1) / length) * length);
      const anchorIndex = anchor.id === null ? -1 : positionOf(anchor.id), newFocus = focusId === null ? -1 : positionOf(focusId);
      const pages = pagesFor(anchorIndex >= 0 ? anchorIndex : anchor.index, newFocus);
      // Pages and navigation still under way read the old result: a new epoch retires them, as a new query would. Without
      // any, the epoch stays, so work that follows the accepted query (a value list, a range copy) is not cancelled.
      if (this.pendingPages.size || this.pendingNavigation) { this.queryEpoch++; this.pendingPages.clear(); this.pendingNavigation = null; }
      this.pages.clear(); this.rowCache.clear(); this.placeholders.clear();
      this.snapshot = { revision: snapshot.revision, total: snapshot.total, matched: snapshot.matched };
      const heights = this.autoRows ? new Map() : null;
      for (const [offset, items] of [...pages].sort((a, b) => a[0] - b[0])) {
        items.forEach((item, index) => {
          const row = old.get(item.id);
          if (!row) return;
          if (heights && this.rowHeights.has(row._ri)) heights.set(offset + index, this.rowHeights.get(row._ri));
          row.h = item; row._ri = offset + index; row.hpx = this.rowH; this.rowCache.set(row._ri, row);
        });
        this.storePage({ protocol: PROTOCOL, type: "gridPage", view: this.view.id, revision: snapshot.revision, offset, items });
      }
      this.liveFilled ||= snapshot.total > 0;
      const accepted = this.acceptedQuery, offset = this.paged && !this.cursor ? this.pageOffset : accepted.offset;
      if (accepted.revision !== snapshot.revision || accepted.offset !== offset) this.acceptedQuery = gridQuery(this.view, { ...accepted, offset, revision: snapshot.revision });
      this.version++;
      // Measured rows keep their heights at their new places, so the reader's place is computed from real offsets.
      if (heights) { this.rowHeights = heights; this.rowOffsets = null; this.syncRowOffsets(); }
      else this.total = (this.paged ? Math.max(0, Math.min(length, snapshot.matched - this.pageOffset)) : snapshot.matched) * this.rowH;
      this.grid.setAttribute("aria-rowcount", String(snapshot.matched + 1 + (this.headDepth || 0)));
      this.grid.tabIndex = snapshot.matched ? -1 : 0;
      let top = anchor.top;
      if (anchorIndex >= 0 && (anchor.top > 0 || hadFocus)) top = this.rowTop(anchorIndex) + anchor.delta;
      this.syncScrollRange(Math.max(0, Math.min(top, this.total)));
      if (focused) this.focused = newFocus >= 0 ? this.rowCache.get(newFocus) || this.rowItem(newFocus) :
        snapshot.matched ? this.rowItem(Math.max(this.rowBounds().first, Math.min(focusIndex, this.rowBounds().last))) : null;
      this.setNotice(snapshot.matched ? "" : this.labels.searchNoResults, false);
      // Fit before measuring automatic row heights. At zero width, the resize observer will fit when the grid shows.
      if (this.fitWithoutRows && this.rowCache.size) {
        this.fitKey = null;
        if (this.fitAvailableWidth()) this.applyWidths();
      }
      this.render();
      if (hadFocus && !this.canvas.contains(document.activeElement)) { const element = this.focused && this.rendered.get(this.focused); (element || this.grid).focus({ preventScroll: true }); }
      this.liveSwapping = true; try { this.syncQuerySummary(); } finally { this.liveSwapping = false; }
      this.syncPager(); this.syncGridChrome();
      this.liveAfterChange(changed, removed, positionOf, shifted, first);
    },
    /** What every live change ends with: selection, formatting bounds, highlight counts, the open drawer and flashing cells. */
    liveAfterChange(changed, removed, positionOf, shifted, first) {
      const gone = new Set(removed);
      if (this.querySelection) {
        // Select all matching: removed rows leave the exclusions, and the count follows the result.
        let touched = false;
        for (const id of gone) touched = this.selectionExcluded.delete(id) || touched;
        if (this.querySelection.matched !== this.snapshot.matched || this.querySelection.revision !== this.snapshot.revision) {
          this.querySelection = gridFreeze({ ...this.querySelection, matched: this.snapshot.matched, revision: this.snapshot.revision }); touched = true;
        }
        if (touched) this.publishQuerySelection?.();
      } else if (gone.size && [...this.selected].some(id => gone.has(id))) this.setSelection([...this.selected].filter(id => !gone.has(id)));
      if (this.formatStatsKey !== undefined) this.formatStatsKey = null;
      VIEW_MODES.refresh?.(this);
      const dialog = this.recordDrawer, id = dialog?.isConnected ? dialog.getAttribute("data-cx-record") : null;
      if (id && typeof dialog._cxPaint === "function" && (changed.has(id) || gone.has(id) || shifted)) {
        const index = gone.has(id) ? -1 : positionOf(id), row = index >= 0 ? this.rowCache.get(index) : null;
        const record = row ? row.h : gone.has(id) || !this.liveInline() ? null : this.liveRows().get(id);
        if (record) dialog._cxPaint(row ? record : liveCopy(record), index >= 0 ? index : null);
        else if (gone.has(id)) { dialog._cxPaint(dialog._cxRecord, null); this.liveNote(this.labels.gridLiveRecordRemoved); }
        // A record whose position is not known (outside the result, or a hosted row not loaded) keeps its values and loses its neighbours.
        else if (shifted && !changed.has(id)) dialog._cxPaint(dialog._cxRecord, index >= 0 ? index : null);
      }
      if (!first) this.liveFlash(changed);
    },
    /**
     * A projected view (groups, summaries, detail rows) runs its query again and restores the reader's place. The work of
     * the accepted result (the open drawer above all) stays bound to its lifetime until the next query of the reader.
     * moved says that the source sent its rows in another order, so the place is a row's rather than a distance.
     */
    async liveRequery(changed, removed, moved = false, ownerSignal) {
      const first = !this.liveFilled, matched = this.snapshot.matched;
      // Inline rows are in place before their query runs, so every new position is known; a host's are known once loaded.
      const order = this.liveInline() && (moved || this.recordDrawer?.isConnected) ? this.liveOrderOf() : null;
      // The source answers the query, with its totals; the order only tells where rows went.
      this.liveOrder = null;
      const positionOf = order && (id => order.at.get(id) ?? -1);
      const anchor = this.liveAnchor(moved && positionOf), active = document.activeElement, hadFocus = this.canvas.contains(active);
      const focusedId = this.focused && !this.focused.status ? this.focused.key : null, keep = this.dataLifetime;
      this.dataLifetime = new AbortController();
      // The grouping part keeps the summary of a query and revision; inline rows changed under the same revision.
      this.summaryCandidate = null;
      this.invalidatePresetCounts?.();
      let queryLifetime, queryEpoch;
      const cancel = () => queryLifetime?.abort();
      try {
        const query = this.setQuery({ ...this.acceptedQuery, offset: this.paged ? this.pageOffset : 0, revision: undefined });
        queryLifetime = this.dataLifetime;
        queryEpoch = this.queryEpoch;
        ownerSignal?.addEventListener("abort", cancel, { once: true });
        if (ownerSignal?.aborted) cancel();
        await query;
      }
      finally {
        ownerSignal?.removeEventListener("abort", cancel);
        const current = this.dataLifetime;
        if (this.queryEpoch !== queryEpoch || current.signal.aborted || this.destroyed) keep.abort(); else current.signal.addEventListener("abort", () => keep.abort(), { once: true });
      }
      const rows = this.rowProjection, at = moved && order && (anchor.top > 0 || hadFocus) ? positionOf(anchor.id) : -1, index = at < 0 || !rows ? at : rows.recordIndex(at);
      this.setLogicalTop(Math.max(0, Math.min(index < 0 ? anchor.top : (rows || this).rowTop(index) + anchor.delta, this.total))); this.render();
      for (let wait = 0; wait < 8 && this.pendingPages.size && !this.destroyed; wait++) await Promise.race([...this.pendingPages.values()].map(token => token.promise));
      const focus = focusedId && [...this.rowCache.values()].find(row => row.key === focusedId);
      if (focus) this.focused = focus;
      // The query leaves the focus on its first row when the reader's row is on a page it had not loaded yet.
      if (hadFocus && focus && !this.rendered.has(focus)) this.render();
      const element = focus && this.rendered.get(focus);
      if (hadFocus && !(element || this.canvas).contains(document.activeElement)) (element || this.grid).focus({ preventScroll: true });
      const dialog = this.recordDrawer, id = dialog?.isConnected ? dialog.getAttribute("data-cx-record") : null, row = id && [...this.rowCache.values()].find(item => item.key === id);
      const place = id ? positionOf ? positionOf(id) : row ? row._ri : -1 : -1;
      const shifted = !!id && (!!order || place >= 0) && (dialog._cxIndex !== (place < 0 ? null : place) || this.snapshot.matched !== matched);
      this.liveAfterChange(changed, removed, record => record === id ? place : -1, shifted, first);
      if (dialog?.contains(active) && !dialog.contains(document.activeElement)) active.focus?.({ preventScroll: true });
    }
  });
