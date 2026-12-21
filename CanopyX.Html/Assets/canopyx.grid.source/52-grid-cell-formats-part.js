  // ---------- cell formats: byte sizes, durations, a named time zone and cell links come with a part ----------
  // canopyx-cell-formats.js formats a number column's bytes or duration style, a date column's format, dates in the grid's IANA timeZone, and links a
  // cell's href or a column's linkTemplate, and cuts long text in the middle where a column asks for it. A grid that declares any of them loads it with its first query and is ready once it
  // is; a cell href in loaded rows loads it on first paint. Until then cells show plain numbers, UTC dates and plain text,
  // and a page that cannot load it keeps them that way without retrying on each paint.
  // The unit labels are the grid's, so label packs can translate them before the part loads.
  DEFAULT_LABELS = Object.freeze(Object.assign({}, DEFAULT_LABELS, {
    gridSizeBytes: "{value} B", gridSizeKilobytes: "{value} KB", gridSizeMegabytes: "{value} MB", gridSizeGigabytes: "{value} GB",
    gridSizeTerabytes: "{value} TB", gridDurationDays: "{value} d", gridDurationHours: "{value} h", gridDurationMinutes: "{value} m",
    gridDurationSeconds: "{value} s", gridDurationMilliseconds: "{value} ms", gridZoneTime: "{time} {zone}"
  }));
  const GRID_CELL_FORMATS = {}, GRID_CELL_FORMATS_PART = definePart(DataGrid, "cell-formats", "cell formats", () => ({
    GRID_CELL_FORMATS, NUMBER_STYLES, DATE_STYLES, DEFAULT_LABELS, numberFormat, numberText, fill, h, setAttr, isCellObject, cellValue, isIdentifier, safeLinkHref, gridFollowLink }));
  /** The name when it is an IANA zone the browser knows (not utc or local), else null. */
  function gridZoneName(name) {
    if (typeof name !== "string" || name.length > 64 || !/^[A-Za-z][\w+-]*(?:\/[\w+-]+)*$/.test(name) || name === "utc" || name === "local") return null;
    try { new Intl.DateTimeFormat("en", { timeZone: name }); return name; } catch (_) { return null; }
  }
  /** A grid's cell formatting: its language, UTC or local time or its named zone (once the part is in), and its labels. */
  function gridFormatting(grid) {
    return formatting(grid.lang, grid.local, grid.labels, grid.zone && GRID_CELL_FORMATS.clock ? GRID_CELL_FORMATS.clock(grid.zone, grid.labels) : null);
  }
  /** Links plain text from a cell or projected field, or removes a recycled link. */
  function gridCellLink(grid, slot, column, cells) {
    const cell = cells[column.id];
    if (!slot.link && !column.linkTemplate && !(isCellObject(cell) && cell.href !== undefined)) return;
    if (!GRID_CELL_FORMATS.link) return grid.loadCellFormats(true);
    GRID_CELL_FORMATS.link(slot, column, cells, grid.columns);
  }
  const CELL_FORMATS_INIT = DataGrid.prototype.initializeState, CELL_FORMATS_RENDER = DataGrid.prototype.render, CELL_FORMATS_WIDTHS = DataGrid.prototype.applyWidths;
  Object.assign(DataGrid.prototype, {
    // Text cut in the middle is measured where it shows, so a new row or width measures it again.
    render() { const result = CELL_FORMATS_RENDER.apply(this, arguments); GRID_CELL_FORMATS.cut?.(this); return result; },
    applyWidths() { CELL_FORMATS_WIDTHS.apply(this, arguments); GRID_CELL_FORMATS.cut?.(this); },
    loadCellFormats(onPaint) {
      if (this.cellFormatsLoad) return this.cellFormatsLoad;
      // A host can register the part later, and another grid can install it first.
      const registration = PART_CODE.get(GRID_CELL_FORMATS_PART.name) ?? null;
      if (onPaint && !GRID_CELL_FORMATS.link && this.failedFormatsCode === registration) return;
      return this.cellFormatsLoad = loadPart(GRID_CELL_FORMATS_PART).then(() => {
        if (this.destroyed) return;
        this.failedFormatsCode = undefined;
        this.fmt = gridFormatting(this); this.version++; this.scheduleRender();
        this.flushDrawerLinks?.(); if (PAGE.printing) this.redrawPrintCopy?.();
      }, error => { this.cellFormatsLoad = null; this.failedFormatsCode = registration; this.emit("error", { error }); });
    },
    initializeState() {
      const usesUnits = item => !!item.format?.style || typeof item.format === "string";
      const needsPart = this.zone || this.initialState?.timeZoneName || this.columns.some(column => usesUnits(column) || column.linkTemplate || column.truncate) ||
        this.view.footers?.some(footer => footer.aggregates.some(usesUnits)) || this.view.reporting?.aggregates?.some(usesUnits);
      // Load before the first query so totals, fitted widths and rows all use the same format.
      return needsPart ? this.loadCellFormats().then(() => CELL_FORMATS_INIT.call(this)) : CELL_FORMATS_INIT.call(this);
    },
    // setTimeZone also takes an IANA name; "utc" and "local" switch away from it, as they switch between each other.
    setTimeZone(zone) {
      const named = gridZoneName(zone);
      if (!named && zone !== "utc" && zone !== "local") throw new Error("CanopyX: the time zone is 'local', 'utc' or an IANA zone name.");
      if (named && !GRID_CELL_FORMATS.clock) {
        this.pendingZone = named;
        this.loadCellFormats().then(() => {
          if (!this.destroyed && this.pendingZone === named) {
            this.pendingZone = null;
            if (GRID_CELL_FORMATS.clock) this.setTimeZone(named);
          }
        });
        return;
      }
      this.pendingZone = null;
      if (named === this.zone && this.local === (zone === "local")) return;
      this.zone = named; this.local = zone === "local"; this.fmt = gridFormatting(this);
      this.fitKey = null;
      if (this.sized && this.grid.clientWidth) this.applyWidths();
      this.version++; this.scheduleRender(); this.stateChanged();
    }
  });
