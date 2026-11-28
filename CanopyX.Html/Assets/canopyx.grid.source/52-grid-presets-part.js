  // ---------- declared views and quick filters come with a part ----------
  // A grid whose view declares viewPresets or quickFilters loads canopyx-presets.js (Build/parts.json) before its first
  // query, because a default declared view decides that query. If the part can't load, the grid opens as if it declared
  // neither and reports the error.
  const GRID_PRESETS_IMPL = {}, GRID_PRESETS = definePart(DataGrid, "presets", "declared views and quick filters",
    () => ({ DataGrid, GRID_PRESETS_IMPL, h, setText, fill, numberFormat, gridQuery, gridQueryStart, gridMatches, gridYield, gridButton, requireIdentifier }));
  const GRID_PRESETS_INIT = DataGrid.prototype.initializeState;
  DataGrid.prototype.initializeState = function () {
    if (!this.view.viewPresets && !this.view.quickFilters) return GRID_PRESETS_INIT.call(this);
    const ready = loadPart(GRID_PRESETS).then(() => this.destroyed || GRID_PRESETS_IMPL.prepare.call(this)).catch(error => this.emit("error", { error }));
    return ready.then(() => this.destroyed ? null : GRID_PRESETS_INIT.call(this))
      .then(result => { if (this.presetsReady && !this.destroyed) GRID_PRESETS_IMPL.build.call(this); return result; });
  };
