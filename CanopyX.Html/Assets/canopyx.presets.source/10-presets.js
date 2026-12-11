  // ---------- declared views and quick filters: the part behind a grid's viewPresets and quickFilters (docs/data-protocol.md, declared views and quick filters) ----------
  // Quick filter chips toggle one predicate each in the reader's query. A chip is on while the accepted query holds its
  // predicate as the runtime normalises it, whoever added it. Counts come from the host, or from the rows a grid holds in
  // the page, counted in slices so a large grid stays responsive.
  const PRESET_TEXT = { presetQuickFilters: "Quick filters", presetQuickFilterCount: "{label} ({count})", presetDeclaredViews: "Suggested views",
    presetReaderViews: "My views", presetDeclaredViewFixed: "This view comes with the grid. Save it under a new name to change it." };
  const gridPresetLabel = (value, what) => {
    if (typeof value !== "string" || !value.trim() || value.trim().length > 100) throw new Error("CanopyX: " + what + " labels need 1 to 100 nonblank characters.");
  };
  function gridPresetList(list, what, check) {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > 32) throw new Error("CanopyX: a grid declares at most 32 " + what + ".");
    const ids = new Set();
    for (const item of list) {
      if (!item || typeof item !== "object") throw new Error("CanopyX: invalid " + what + ".");
      requireIdentifier(item.id, what + " ID"); gridPresetLabel(item.label, what);
      if (ids.has(item.id)) throw new Error("CanopyX: " + what + " need unique IDs.");
      ids.add(item.id); check(item);
    }
    return list;
  }
  function gridExportFileName(value) {
    if (typeof value !== "string" || !value || value.length > 200 || value.length > 100 && [...value].length > 100 ||
        value !== value.trim() || /[\\/:*?"<>|\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value) ||
        /^\.|\.$/.test(value) || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(value))
      throw new Error("CanopyX: export file name must be a safe basename of at most 100 characters.");
    requireIdentifier(value, "export file name");
  }

  function validateGridPresets(view) {
    if (view.exportFileName !== undefined) gridExportFileName(view.exportFileName);
    const columns = new Set(view.columns.map(column => column.id));
    const presets = gridPresetList(view.viewPresets, "declared views", preset => {
      if (preset.columns !== undefined && (!Array.isArray(preset.columns) || new Set(preset.columns).size !== preset.columns.length || preset.columns.some(id => !columns.has(id))))
        throw new Error("CanopyX: a declared view lists each declared column once.");
      if (preset.search !== undefined && (typeof preset.search !== "string" || preset.search.length > 4096)) throw new Error("CanopyX: invalid declared view search.");
      if (["sort", "filters", "scope"].some(key => preset[key] !== undefined && !Array.isArray(preset[key])) || preset.default !== undefined && typeof preset.default !== "boolean")
        throw new Error("CanopyX: invalid declared view.");
      if (preset.exportFileName !== undefined) gridExportFileName(preset.exportFileName);
      if (preset.scopeLabel !== undefined) gridPresetLabel(preset.scopeLabel, "view scope");
      const { search, sort, filters = [], filterGroup, scope = [] } = preset;
      gridQuery(view, { search, sort, filters: [...scope, ...filters], filterGroup });
    });
    const defaults = presets.filter(preset => preset.default).length;
    if (defaults > 1) throw new Error("CanopyX: at most one declared view is the default.");
    if (defaults && view.query !== undefined) throw new Error("CanopyX: a default declared view replaces the initial query; set one of them.");
    gridPresetList(view.quickFilters, "quick filters", quick => {
      if (!quick.filter || typeof quick.filter !== "object" || !columns.has(quick.filter.column)) throw new Error("CanopyX: a quick filter must target a declared column.");
      if (quick.showCount !== undefined && typeof quick.showCount !== "boolean" || quick.count !== undefined && (!Number.isSafeInteger(quick.count) || quick.count < 0 || !quick.showCount))
        throw new Error("CanopyX: invalid quick filter count.");
    });
  }

  const gridPresetSame = (left, right) => left.column === right.column && left.operator === right.operator &&
    JSON.stringify(left.values) === JSON.stringify(right.values) && JSON.stringify(left.bucket) === JSON.stringify(right.bucket);

  Object.assign(DataGrid.prototype, {
    quickFilterPredicate(quick) {
      return this.quickPredicates.get(quick.id);
    },
    getQuickFilters() {
      if (!this.presetsReady) return [];
      const filters = this.acceptedQuery?.filters || [];
      const cached = this.quickCount;
      const scope = this.activeViewPreset?.scope;
      const counts = cached?.revision === this.snapshot?.revision && cached?.rows === this.view.rows && cached?.scope === scope ? cached?.counts : null;
      return (this.view.quickFilters || []).map(quick => ({ id: quick.id, label: quick.label,
        active: filters.some(filter => gridPresetSame(filter, this.quickFilterPredicate(quick))), count: counts?.get(quick.id) ?? quick.count ?? null }));
    },
    async setQuickFilter(id, active) {
      const quick = this.presetsReady && (this.view.quickFilters || []).find(item => item.id === id);
      if (!quick) throw new Error("CanopyX: the quick filter does not exist.");
      if (typeof active !== "boolean") throw new Error("CanopyX: a quick filter is turned on or off.");
      const query = this.queryForChange(true), predicate = this.quickFilterPredicate(quick);
      const filters = query.filters.filter(filter => !gridPresetSame(filter, predicate));
      if (active) filters.push(predicate);
      return this.setQuery(gridQueryStart(query, { filters }));
    },
    // A declared view as grid state: its columns visible in order, the others hidden, and its query; the reader's time zone stays.
    viewPresetState(preset) {
      const base = this.presetBase || this.defaultState, current = new Map(base.columns.map(column => [column.id, column])), listed = preset.columns || [];
      const declared = new Set(this.view.columns.map(column => column.id));
      const columns = listed.length ? [...listed.map(id => ({ ...current.get(id), hidden: false })),
        ...base.columns.filter(column => !listed.includes(column.id)).map(column => declared.has(column.id) ? { ...column, hidden: true } : column)] : base.columns;
      const query = { ...base.query, search: preset.search || "", sort: preset.sort || [], filters: preset.filters || [],
        filterGroup: preset.filterGroup, referenceTime: undefined };
      delete query.tupleFilters;
      const state = this.readGridState({ ...base, columns, query, timeZone: this.local ? "local" : "utc", timeZoneName: this.zone || undefined, selection: [], scrollTop: 0 });
      PRESET_STATES.set(state, preset);
      return state;
    },
    getViewPresets() { return (this.presetsReady && this.view.viewPresets || []).map(({ id, label, default: initial }) => ({ id, label, default: !!initial })); },
    async applyViewPreset(id) {
      const preset = this.presetsReady && (this.view.viewPresets || []).find(item => item.id === id);
      if (!preset) throw new Error("CanopyX: the declared view does not exist.");
      const result = await this.setState(this.viewPresetState(preset));
      this.selectViewPreset(id);
      return result;
    },
    selectViewPreset(id) {
      const option = id && [...(this.savedChoice?.options || [])].find(item => item.dataset.cxViewPreset === id);
      if (option && !option.selected) {
        option.selected = true;
        this.savedChoice.dispatchEvent(new Event("change"));
      }
    }
  });
  Object.assign(DataGrid.prototype, {
    syncQuickFilters() {
      if (!this.quickBar) return;
      const numbers = numberFormat(this.lang);
      for (const item of this.getQuickFilters()) {
        const button = this.quickBar.querySelector('[data-cx-quick="' + CSS.escape(item.id) + '"]');
        button.setAttribute("aria-pressed", String(item.active));
        const counted = this.view.quickFilters.find(quick => quick.id === item.id).showCount && item.count !== null;
        setText(button.firstChild, counted ? fill(this.presetText.presetQuickFilterCount, { label: item.label, count: numbers.format(item.count) }) : item.label);
      }
    },
    // Editing can change rows in place without running a query. Discard the old count and recount once for the batch.
    invalidatePresetCounts() {
      if (this.scopeCount) this.scopeCount.revision = null;
      if (!this.quickBar || this.quickCount === null) return;
      this.quickCount = null;
      queueMicrotask(() => {
        if (this.destroyed || this.quickCount !== null) return;
        this.quickCount = undefined;
        this.countQuickFilters().catch(error => this.emit("error", { error }));
      });
    },
    // Live changes can replace the rows without changing the revision. Compact rows finish decoding into the same array.
    async countQuickFilters() {
      const wanted = (this.view.quickFilters || []).filter(quick => quick.showCount && quick.count === undefined);
      const revision = this.snapshot?.revision, rows = this.view.rows, cached = this.quickCount;
      const scope = this.activeViewPreset?.scope, relative = [...wanted.map(quick => quick.filter), ...(scope || [])]
        .some(filter => ["olderThan", "withinLast", "withinNext"].includes(filter.operator));
      const clock = relative ? this.acceptedQuery?.referenceTime ?? this.view.referenceTime ?? this.version : undefined;
      if (!this.presetsReady || !wanted.length || this.view.source.kind !== "inline" || this.opts.source ||
          revision === undefined || cached?.revision === revision && cached.rows === rows && cached.clock === clock && cached.scope === scope) return;
      const count = this.quickCount = { revision, rows, clock, scope, counts: null };
      const active = () => !this.destroyed && this.quickCount === count && this.snapshot?.revision === revision && this.view.rows === rows;
      try {
        const columns = new Map(this.view.columns.map(column => [column.id, column]));
        const tests = wanted.map(quick => {
          const predicate = this.quickFilterPredicate(quick);
          return { id: quick.id, predicate, column: columns.get(predicate.column), count: 0 };
        });
        const conditions = scope?.length ? gridQuery(this.view, { filters: scope }).filters : [];
        await this.source.decoded;
        if (tests.some(test => test.predicate.bucket) || conditions.some(filter => filter.bucket)) await loadGridBuckets();
        if (!active()) return;
        const matches = GRID_OPTIONS.matcher?.(this.view) || gridMatches;
        const now = typeof clock === "string" ? Date.parse(clock) : Date.now();
        for (let start = 0; start < rows.length; start += 20000) {
          const end = Math.min(start + 20000, rows.length);
          for (let index = start; index < end; index++) {
            const row = rows[index];
            if (conditions.some(filter => !matches(row, filter, columns.get(filter.column), now))) continue;
            for (const test of tests) if (matches(row, test.predicate, test.column, now)) test.count++;
          }
          if (end < rows.length) await gridYield();
          if (!active()) return;
        }
        count.counts = new Map(tests.map(({ id, count }) => [id, count]));
        this.syncQuickFilters();
      } catch (error) {
        if (!active()) return;
        this.quickCount = undefined;
        throw error;
      }
    },
    buildQuickFilters() {
      const bar = this.quickBar = h("div", "cx-grid-quick"); bar.setAttribute("role", "group"); bar.setAttribute("aria-label", this.presetText.presetQuickFilters);
      for (const quick of this.view.quickFilters) {
        const button = gridButton("", () => {
          const on = button.getAttribute("aria-pressed") !== "true";
          this.setQuickFilter(quick.id, on).catch(error => this.emit("error", { error }));
        });
        button.classList.add("cx-grid-quick-chip"); button.setAttribute("data-cx-quick", quick.id); button.setAttribute("aria-pressed", "false");
        button.textContent = ""; button.append(h("span"));
        bar.appendChild(button);
      }
      if (this.querySummary?.parentNode) this.querySummary.before(bar); else this.toolbar.after(bar);
      this.syncQuickFilters(); this.countQuickFilters().catch(error => this.emit("error", { error })); this.fitHeight?.();
    },

    syncDeclaredViews(selectedPreset) {
      const choice = this.savedChoice;
      if (!choice || !this.presetsReady || !this.view.viewPresets?.length) return;
      const selected = choice.selectedOptions[0], own = [...choice.options].slice(1);
      const declared = h("optgroup"), mine = h("optgroup");
      declared.label = this.presetText.presetDeclaredViews; mine.label = this.presetText.presetReaderViews;
      let chosen = selected;
      for (const preset of this.view.viewPresets) {
        const option = h("option"); option.value = ""; option.dataset.cxViewPreset = preset.id; setText(option, preset.label);
        declared.appendChild(option);
        if (preset.id === selectedPreset) chosen = option;
      }
      mine.append(...own);
      choice.append(declared); if (own.length) choice.append(mine);
      chosen.selected = true;
    }
  });

  const PRESET_SYNC_VIEWS = DataGrid.prototype.syncSavedViews, PRESET_SUMMARY = DataGrid.prototype.syncQuerySummary,
    PRESET_DESTROY = DataGrid.prototype.destroy, PRESET_RESET = DataGrid.prototype.resetView,
    PRESET_READ_STATE = DataGrid.prototype.readGridState, PRESET_GET_STATE = DataGrid.prototype.getState,
    PRESET_FILE_NAME = DataGrid.prototype.exportFileName, PRESET_STATES = new WeakMap();
  Object.assign(DataGrid.prototype, {
    syncSavedViews() {
      const selected = this.savedChoice?.selectedOptions[0]?.dataset.cxViewPreset;
      PRESET_SYNC_VIEWS.call(this);
      this.syncDeclaredViews(selected);
    },
    syncQuerySummary() {
      if (this.quickBar) { this.countQuickFilters().catch(error => this.emit("error", { error })); this.syncQuickFilters(); }
      return PRESET_SUMMARY.call(this);
    },
    readGridState(input) {
      const state = PRESET_READ_STATE.call(this, input);
      const preset = PRESET_STATES.get(input) || this.view.viewPresets?.find(item => item.id === state.viewPreset && item.scope?.length);
      if (preset) {
        PRESET_STATES.set(state, preset);
        if (preset.scope?.length) {
          state.viewPreset = preset.id;
          if (preset !== this.activeViewPreset) state.selection = [];
        }
      }
      return state;
    },
    getState() {
      const state = PRESET_GET_STATE.call(this);
      if (this.activeViewPreset?.scope?.length) state.viewPreset = this.activeViewPreset.id;
      return state;
    },
    presetForQuery() {
      const restore = this.stateQueryRestore;
      return restore?.epoch === this.queryEpoch + 1 ? PRESET_STATES.get(restore.state) ?? null : this.activeViewPreset;
    },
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
          this.selected.size && this.scopeCount?.revision !== page.revision) {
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
    exportFileName() { return this.activeViewPreset?.exportFileName ?? PRESET_FILE_NAME.call(this); },
    async resetView() {
      const result = await PRESET_RESET.call(this);
      this.selectViewPreset(this.defaultPreset);
      return result;
    },
    destroy() { this.quickBar?.remove(); this.quickBar = null; return PRESET_DESTROY.call(this); }
  });

  // Checks both lists once, then opens the default declared view: it is where the grid starts and where Reset view
  // returns, while a stored reader state still wins.
  GRID_PRESETS_IMPL.prepare = function () {
    validateGridPresets(this.view);
    this.presetText = Object.fromEntries(Object.entries(PRESET_TEXT).map(([name, text]) => [name, this.labels[name] || text]));
    this.presetBase = this.defaultState;
    this.quickPredicates = new Map((this.view.quickFilters || []).map(quick =>
      [quick.id, gridQuery(this.view, { filters: [quick.filter] }).filters[0]]));
    const preset = (this.view.viewPresets || []).find(item => item.default);
    if (preset) {
      this.defaultPreset = preset.id;
      this.defaultState = this.viewPresetState(preset);
      if (!this.initialState) this.initialState = this.defaultState;
    }
    this.presetsReady = true;
  };

  GRID_PRESETS_IMPL.build = function () {
    if (this.view.quickFilters?.length && !this.quickBar) this.buildQuickFilters();
    this.syncSavedViews();
    this.selectViewPreset(this.activeViewPreset?.id);
  };
