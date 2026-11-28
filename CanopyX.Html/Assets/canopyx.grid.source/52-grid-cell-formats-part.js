  // ---------- cell formats: byte sizes, durations, a named time zone and cell links come with a part ----------
  // canopyx-cell-formats.js formats a number column's bytes or duration style, dates in the grid's IANA timeZone, and links a
  // cell's href or a column's linkTemplate. A grid that declares any of them loads it with its first query and is ready once it
  // is; a cell href in loaded rows loads it on first paint. Until then cells show plain numbers, UTC dates and plain text.
  // The unit labels are the grid's, so label packs can translate them before the part loads.
  DEFAULT_LABELS = Object.freeze(Object.assign({}, DEFAULT_LABELS, {
    gridSizeBytes: "{value} B", gridSizeKilobytes: "{value} KB", gridSizeMegabytes: "{value} MB", gridSizeGigabytes: "{value} GB",
    gridSizeTerabytes: "{value} TB", gridDurationDays: "{value} d", gridDurationHours: "{value} h", gridDurationMinutes: "{value} m",
    gridDurationSeconds: "{value} s", gridZoneTime: "{time} {zone}"
  }));
  const GRID_CELL_FORMATS = {}, GRID_CELL_FORMATS_PART = definePart(DataGrid, "cell-formats", "cell formats", () => ({
    GRID_CELL_FORMATS, NUMBER_STYLES, DEFAULT_LABELS, numberFormat, numberText, fill, h, setAttr, isCellObject, cellValue }));
  /** The name when it is an IANA zone the browser knows (not utc or local), else null. */
  function gridZoneName(name) {
    if (typeof name !== "string" || name.length > 64 || !/^[A-Za-z][\w+-]*(?:\/[\w+-]+)*$/.test(name) || name === "utc" || name === "local") return null;
    try { new Intl.DateTimeFormat("en", { timeZone: name }); return name; } catch (_) { return null; }
  }
  /** A grid's cell formatting: its language, UTC or local time or its named zone (once the part is in), and its labels. */
  function gridFormatting(grid) {
    return formatting(grid.lang, grid.local, grid.labels, grid.zone && GRID_CELL_FORMATS.clock ? GRID_CELL_FORMATS.clock(grid.zone, grid.labels) : null);
  }
  /** Links a plain cell's text to its href or its column's template, or takes the link away; asks for the part first. */
  function gridCellLink(grid, slot, column, cell, cells) {
    if (!GRID_CELL_FORMATS.href) { grid.loadCellFormats(); return; }
    GRID_CELL_FORMATS.link(slot, slot.text.data && !(isCellObject(cell) && typeof cell.html === "string") ? GRID_CELL_FORMATS.href(column, cells, grid.columns) : null, column.linkNewWindow);
  }
  const CELL_FORMATS_INIT = DataGrid.prototype.initializeState;
  Object.assign(DataGrid.prototype, {
    loadCellFormats() {
      return this.cellFormatsLoad ||= loadPart(GRID_CELL_FORMATS_PART).then(() => {
        if (this.destroyed) return;
        this.fmt = gridFormatting(this); this.version++; this.scheduleRender();
      }, error => { this.cellFormatsLoad = null; this.emit("error", { error }); });
    },
    initializeState() {
      const ready = CELL_FORMATS_INIT.call(this);
      return this.zone || this.columns.some(column => column.format?.style || column.linkTemplate) ? Promise.all([ready, this.loadCellFormats()]).then(([result]) => result) : ready;
    },
    // setTimeZone also takes an IANA name; "utc" and "local" switch away from it, as they switch between each other.
    setTimeZone(zone) {
      const named = gridZoneName(zone);
      if (!named && zone !== "utc" && zone !== "local") throw new Error("CanopyX: the time zone is 'local', 'utc' or an IANA zone name.");
      if (named === this.zone && this.local === (zone === "local")) return;
      this.zone = named; this.local = zone === "local"; this.fmt = gridFormatting(this);
      if (named) this.loadCellFormats();
      this.version++; this.scheduleRender(); this.stateChanged();
    }
  });
