  // ---------- declared views and quick filters: the part behind a grid's viewPresets and quickFilters (docs/data-protocol.md, declared views and quick filters) ----------
  // Quick filter chips toggle one predicate each in the reader's query. A chip is on while the accepted query holds its
  // predicate as the runtime normalises it, whoever added it. Counts come from the host, or from the rows a grid holds in
  // the page, counted once per data revision in slices so a large grid stays responsive.
  const PRESET_MARK = "\u0000";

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
  function validateGridPresets(view) {
    const columns = new Set(view.columns.map(column => column.id));
    const presets = gridPresetList(view.viewPresets, "declared views", preset => {
      if (preset.columns !== undefined && (!Array.isArray(preset.columns) || new Set(preset.columns).size !== preset.columns.length || preset.columns.some(id => !columns.has(id))))
        throw new Error("CanopyX: a declared view lists each declared column once.");
      if (preset.search !== undefined && (typeof preset.search !== "string" || preset.search.length > 4096)) throw new Error("CanopyX: invalid declared view search.");
      if (["sort", "filters"].some(key => preset[key] !== undefined && !Array.isArray(preset[key])) || preset.default !== undefined && typeof preset.default !== "boolean")
        throw new Error("CanopyX: invalid declared view.");
    });
    if (presets.filter(preset => preset.default).length > 1) throw new Error("CanopyX: at most one declared view is the default.");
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
      return (this.quickPredicates ||= new Map()).get(quick.id) ?? this.quickPredicates.set(quick.id, gridQuery(this.view, gridQueryStart(this.presetBase.query, { search: "", filters: [quick.filter], filterGroup: undefined })).filters[0]).get(quick.id);
    },
    getQuickFilters() {
      const filters = this.acceptedQuery?.filters || [];
      return (this.view.quickFilters || []).map(quick => ({ id: quick.id, label: quick.label,
        active: filters.some(filter => gridPresetSame(filter, this.quickFilterPredicate(quick))), count: this.quickCounts?.get(quick.id) ?? quick.count ?? null }));
    },
    setQuickFilter(id, active) {
      const quick = (this.view.quickFilters || []).find(item => item.id === id);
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
      const columns = listed.length ? [...listed.map(id => ({ ...current.get(id), hidden: false })),
        ...base.columns.filter(column => !listed.includes(column.id)).map(column => ({ ...column, hidden: true }))] : base.columns;
      const query = { ...base.query, search: preset.search || "", sort: preset.sort || [], filters: preset.filters || [], filterGroup: preset.filterGroup };
      return this.readGridState({ ...base, columns, query, timeZone: this.local ? "local" : "utc", selection: [], scrollTop: 0 });
    },
    getViewPresets() { return (this.view.viewPresets || []).map(({ id, label, default: initial }) => ({ id, label, default: !!initial })); },
    applyViewPreset(id) {
      const preset = (this.view.viewPresets || []).find(item => item.id === id);
      if (!preset) throw new Error("CanopyX: the declared view does not exist.");
      this.activePreset = id;
      return this.setState(this.viewPresetState(preset));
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
    // Counted rows are the ones this page holds; a hosted grid shows only counts its host declared.
    async countQuickFilters() {
      const rows = Array.isArray(this.view.rows) ? this.view.rows : null, wanted = (this.view.quickFilters || []).filter(quick => quick.showCount && quick.count === undefined);
      const revision = this.snapshot?.revision;
      if (!rows || !wanted.length || this.view.source.kind !== "inline" || revision === undefined || this.quickCountRevision === revision) return;
      this.quickCountRevision = revision;
      const columns = new Map(this.view.columns.map(column => [column.id, column])), counts = new Map(wanted.map(quick => [quick.id, 0]));
      const tests = wanted.map(quick => [quick.id, this.quickFilterPredicate(quick)]);
      for (let start = 0; start < rows.length; start += 20000) {
        for (const row of rows.slice(start, start + 20000)) for (const [id, predicate] of tests) if (gridMatches(row, predicate, columns.get(predicate.column))) counts.set(id, counts.get(id) + 1);
        if (start + 20000 < rows.length) await gridYield();
        if (this.destroyed || this.quickCountRevision !== revision) return;
      }
      this.quickCounts = counts; this.syncQuickFilters();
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

    // The Views menu lists declared views first. Their options carry a marked value no reader name can take, so the menu's
    // buttons reach applyViewPreset for them and refuse to rename, remove or make one the reader's default.
    syncDeclaredViews() {
      const choice = this.savedChoice;
      if (!choice || !this.view.viewPresets?.length) return;
      const selected = choice.value, own = [...choice.options].filter(option => option.value && !option.value.startsWith(PRESET_MARK));
      const declared = h("optgroup"), mine = h("optgroup"); declared.label = this.presetText.presetDeclaredViews; mine.label = this.presetText.presetReaderViews;
      for (const preset of this.view.viewPresets) { const option = h("option"); option.value = PRESET_MARK + preset.id; setText(option, preset.label); declared.appendChild(option); }
      mine.append(...own);
      for (const group of choice.querySelectorAll("optgroup")) group.remove();
      choice.append(declared); if (own.length) choice.append(mine);
      choice.value = [...choice.options].some(option => option.value === selected) ? selected : this.activePreset ? PRESET_MARK + this.activePreset : "";
    }
  });

  const PRESET_SYNC_VIEWS = DataGrid.prototype.syncSavedViews, PRESET_VIEW_NAME = DataGrid.prototype.viewName,
    PRESET_APPLY = DataGrid.prototype.applySavedView, PRESET_SUMMARY = DataGrid.prototype.syncQuerySummary,
    PRESET_DESTROY = DataGrid.prototype.destroy, PRESET_RENAME = DataGrid.prototype.renameSavedView;
  Object.assign(DataGrid.prototype, {
    syncSavedViews() { PRESET_SYNC_VIEWS.call(this); this.syncDeclaredViews(); },
    applySavedView(name) {
      return typeof name === "string" && name.startsWith(PRESET_MARK) && this.view.viewPresets ? this.applyViewPreset(name.slice(1)) : PRESET_APPLY.call(this, name);
    },
    viewName(name) {
      if (typeof name === "string" && name.startsWith(PRESET_MARK) && this.view.viewPresets) throw new Error(this.presetText.presetDeclaredViewFixed);
      return PRESET_VIEW_NAME.call(this, name);
    },
    syncQuerySummary() { this.syncQuickFilters(); this.countQuickFilters().catch(error => this.emit("error", { error })); return PRESET_SUMMARY.call(this); },
    destroy() { this.quickBar?.remove(); this.quickBar = null; return PRESET_DESTROY.call(this); }
  });
  // Reporting grids rename views by name; a declared view is refused before the new name is read.
  if (PRESET_RENAME) DataGrid.prototype.renameSavedView = function (oldName, newName) { this.viewName(oldName); return PRESET_RENAME.call(this, oldName, newName); };
  const PRESET_APPLY_VIEW = DataGrid.prototype.applyViewPreset;
  DataGrid.prototype.applyViewPreset = function (id) { const pending = PRESET_APPLY_VIEW.call(this, id); this.syncDeclaredViews(); return pending; };

  // Checks both lists once, then opens the default declared view: it is where the grid starts and where Reset view
  // returns, while a stored reader state still wins.
  GRID_PRESETS_IMPL.prepare = function () {
    validateGridPresets(this.view);
    this.presetText = Object.fromEntries(Object.entries(PRESET_TEXT).map(([name, text]) => [name, this.labels[name] || text]));
    this.presetBase = this.defaultState;
    const preset = (this.view.viewPresets || []).find(item => item.default);
    if (preset) {
      this.defaultState = this.viewPresetState(preset);
      if (!this.initialState) { this.initialState = this.defaultState; this.activePreset = preset.id; }
    }
    this.presetsReady = true;
  };

  GRID_PRESETS_IMPL.build = function () {
    if (this.view.quickFilters?.length && !this.quickBar) this.buildQuickFilters();
    if (this.savedChoice) {
      this.syncSavedViews();
      // A declared view's marked value never becomes the name a reader types.
      this.savedChoice.addEventListener("change", () => {
        const input = this.savedChoice.closest(".cx-grid-panel")?.querySelector('input[type="text"]');
        if (input && this.savedChoice.value.startsWith(PRESET_MARK)) input.value = "";
      });
    }
  };
