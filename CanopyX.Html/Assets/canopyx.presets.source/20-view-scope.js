  // ---------- locked view scope: counts, selection and the scope popover ----------
  Object.assign(DataGrid.prototype, {
    async countViewScope(preset, query, page, signal) {
      const scoped = { preset, revision: page.revision, referenceTime: query.referenceTime, total: page.matched };
      if (!query.search && !query.filters.length && !query.filterGroup && !query.tupleFilters?.length) return scoped;
      const cached = this.scopeCount;
      if (cached?.preset === preset && cached.revision === page.revision && cached.referenceTime === query.referenceTime) return cached;
      const request = gridQuery(this.view, { limit: 1, filters: preset.scope, revision: page.revision, referenceTime: query.referenceTime });
      if (preset.scope.some(filter => filter.bucket)) await loadGridBuckets();
      const result = await this.runGridHook(signal => this.source.query(request, { signal }), signal);
      scoped.total = (this.cursor ? validateGridCursorPage : validateGridPage)(result, this.view, request,
        { revision: page.revision, total: page.total }).matched;
      return scoped;
    },
    async scopedSelection(ids, scope, total, found, signal) {
      const missing = new Set(ids.filter(id => !found.has(id)));
      if (!missing.size) return ids;
      if (scope.total === 0) return [];
      const criteria = { filters: scope.preset.scope, revision: scope.revision, referenceTime: scope.referenceTime };
      if (scope.preset.scope.some(filter => filter.bucket)) await loadGridBuckets();
      const validate = this.cursor ? validateGridCursorPage : validateGridPage;
      if (typeof this.source.position === "function" && missing.size <= 8 && !this.cursor) {
        const query = gridQuery(this.view, criteria);
        await Promise.all([...missing].map(id => this.runGridHook(hook => this.source.position(query, id, { signal: hook }), signal)
          .then(index => { if (Number.isSafeInteger(index) && index >= 0 && index < scope.total) found.add(id); })));
      } else {
        const tokens = new Set(), expected = { revision: scope.revision, total, matched: scope.total ?? undefined };
        let offset = 0, cursor;
        while (missing.size && (scope.total === null || offset < scope.total)) {
          const query = gridQuery(this.view, { ...criteria, limit: 10000, offset: this.cursor ? undefined : offset, cursor });
          const page = validate(await this.runGridHook(hook => this.source.query(query, { signal: hook }), signal), this.view, query, expected);
          if (page.offset !== offset) throw new Error("CanopyX: incomplete scope selection.");
          for (const row of page.items) if (missing.delete(row.id)) found.add(row.id);
          offset += page.items.length;
          if (this.cursor) {
            cursor = page.nextCursor;
            if (cursor === undefined) break;
            if (tokens.has(cursor)) throw new Error("CanopyX: repeated scope selection cursor.");
            tokens.add(cursor);
          }
        }
      }
      return ids.filter(id => found.has(id));
    },
    async revalidateScopeSelection(scope, page, epoch, signal) {
      const restored = this.stateQueryRestore?.epoch === epoch ? this.stateQueryRestore.state : null;
      const known = () => new Set(page.items.map(row => row.id));
      if (restored?.selection.length) {
        restored.selection = await this.scopedSelection(restored.selection, scope, page.total, known(), signal);
      } else if (scope.preset === this.activeViewPreset && this.view.rowIdentity !== "ordinal" &&
          this.selected.size && (this.scopeCount.revision !== scope.revision || this.scopeCount.referenceTime !== scope.referenceTime)) {
        return this.selectionOutsideScope(scope, page.total, known(), signal);
      }
    },
    async selectionOutsideScope(scope, total, found, signal) {
      let selection;
      do {
        selection = this.selected;
        const ids = [...selection];
        const valid = new Set(await this.scopedSelection(ids, scope, total, new Set(found), signal));
        if (this.selected === selection) return ids.filter(id => !valid.has(id));
      } while (!signal.aborted);
      throw new DOMException("The query was superseded.", "AbortError");
    },
    renderViewScope() {
      const preset = this.activeViewPreset;
      if (this.scopeButton && this.gridPopover?.anchor === this.scopeButton) this.closeGridPopover(false);
      if (!preset?.scope?.length) { this.scopeButton = null; return; }
      const text = preset.scopeLabel || this.labels.presetScope;
      const name = preset.scopeLabel ? fill(this.labels.presetScopeNamed, { label: text }) : text;
      const open = async () => {
        await this.requirePart("filter-editor");
        if (button !== this.scopeButton || document.activeElement !== button) return;
        if (this.gridPopover?.anchor === button) return;
        const panel = this.openGridPopover(button, "cx-grid-scope-popover", name, null,
          (element, signal) => UI_TOOLS.overlay(element, { host: this.host, trigger: button, kind: "popover", focus: false }, signal));
        if (!panel) return;
        const list = h("ul");
        for (const filter of preset.scope) { const item = h("li"); setText(item, this.conditionCaption(filter)); list.append(item); }
        panel.append(list);
      };
      const show = () => open().catch(error => this.emit("error", { error }));
      const button = this.scopeButton = gridButton("", show);
      const label = h("span");
      setText(label, text);
      button.append(gridIcon(null, '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>'), label);
      button.classList.add("cx-grid-scope");
      button.setAttribute("aria-label", name);
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("data-cx-condition", "scope");
      button.addEventListener("focus", show);
      this.queryChips.append(button);
    },
  });
