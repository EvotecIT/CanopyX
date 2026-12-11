  // ---------- declared views and quick filters come with a part ----------
  // Validate named exports and prepare a default declared view before any control can query the source.
  const GRID_PRESETS_IMPL = {}, GRID_PRESETS = definePart(DataGrid, "presets", "declared views and quick filters",
    () => ({ DataGrid, GRID_PRESETS_IMPL, h, setText, fill, numberFormat, gridQuery, gridQueryStart, gridMatches, gridYield, gridButton, requireIdentifier, GRID_OPTIONS, loadGridBuckets,
      gridIcon, UI_TOOLS, validateGridPage, validateGridCursorPage }));
  const GRID_PRESETS_INIT = DataGrid.prototype.initializeState, GRID_PRESETS_RETRY = DataGrid.prototype.retry;
  const gridNeedsPresetStartup = view => view.exportFileName !== undefined ||
    Array.isArray(view.viewPresets) && view.viewPresets.some(preset => preset?.default === true || preset?.scope?.length);
  for (const name of ["setQuery", "setState"]) {
    const original = DataGrid.prototype[name];
    DataGrid.prototype[name] = function (...args) {
      if (this.presetStartupBlocked ?? gridNeedsPresetStartup(this.view)) return Promise.reject(new Error("CanopyX: grid settings unavailable."));
      return original.apply(this, args);
    };
  }
  DataGrid.prototype.initializeState = function () {
    const required = gridNeedsPresetStartup(this.view);
    if (!required && !this.view.viewPresets && !this.view.quickFilters) return GRID_PRESETS_INIT.call(this);
    this.presetStartupBlocked = !this.presetsReady && required;
    const prepared = this.presetsReady ? Promise.resolve() : loadPart(GRID_PRESETS).then(async () => {
      // Calculated columns rebuild the base state before the declared view can replace its defaults.
      if (!this.destroyed) await this.prepareCalculations();
      if (!this.destroyed) GRID_PRESETS_IMPL.prepare.call(this);
    }).catch(error => {
      if (this.destroyed) return;
      if (this.presetStartupBlocked) this.setNotice(fill(this.labels.queryFailed, { error: error.message }), true);
      this.emit("error", { error });
      if (this.presetStartupBlocked) throw error;
    });
    this.presetStartup = prepared.then(() => {
      this.presetStartupBlocked = false;
      return this.destroyed ? null : GRID_PRESETS_INIT.call(this);
    }).then(result => {
      if (this.presetsReady && !this.destroyed) GRID_PRESETS_IMPL.build.call(this);
      this.presetStartupComplete = true;
      return result;
    }).catch(error => { this.presetStartupFailed = true; throw error; });
    return this.presetStartup;
  };
  DataGrid.prototype.retry = function () {
    if (!this.presetStartup || this.presetStartupComplete) return GRID_PRESETS_RETRY.call(this);
    if (this.presetStartupFailed) {
      this.presetStartupFailed = false;
      this.presetStartup = this.initializeState();
    }
    return this.presetStartup;
  };
