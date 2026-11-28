  // ---------- cell formats: byte sizes, durations, a named time zone and cell links come with a part ----------
  // canopyx-cell-formats.js formats a number column's bytes or duration style, dates in the grid's IANA timeZone, and links a
  // cell's href or a column's linkTemplate. A grid that declares any of them loads it with its first query and is ready once it
  // is; a cell href in loaded rows loads it on first paint. Until then cells show plain numbers, UTC dates and plain text,
  // and a page that cannot load it keeps them that way without retrying on each paint.
  // The unit labels are the grid's, so label packs can translate them before the part loads.
  DEFAULT_LABELS = Object.freeze(Object.assign({}, DEFAULT_LABELS, {
    gridSizeBytes: "{value} B", gridSizeKilobytes: "{value} KB", gridSizeMegabytes: "{value} MB", gridSizeGigabytes: "{value} GB",
    gridSizeTerabytes: "{value} TB", gridDurationDays: "{value} d", gridDurationHours: "{value} h", gridDurationMinutes: "{value} m",
    gridDurationSeconds: "{value} s", gridZoneTime: "{time} {zone}"
  }));
  const GRID_CELL_FORMATS = {}, GRID_CELL_FORMATS_PART = definePart(DataGrid, "cell-formats", "cell formats", () => ({
    GRID_CELL_FORMATS, NUMBER_STYLES, DEFAULT_LABELS, numberFormat, numberText, fill, h, setAttr, isCellObject, cellValue, isIdentifier, safeLinkHref }));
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
    if (!GRID_CELL_FORMATS.href) return grid.loadCellFormatsForLink();
    if (slot.link && slot.textSpan.parentNode !== slot.link) slot.link = null;
    GRID_CELL_FORMATS.link(slot, slot.text.data ? GRID_CELL_FORMATS.href(column, cells, grid.columns) : null, column.linkNewWindow);
    if (slot.link) slot.link.dataset.cxColumn = column.id;
  }
  const CELL_FORMATS_INIT = DataGrid.prototype.initializeState, CELL_FORMATS_RETRY = DataGrid.prototype.retry;
  Object.assign(DataGrid.prototype, {
    linkDrawerField(column, row, span, signal) {
      if (signal.aborted || !column.linkTemplate && row.cells[column.id]?.href === undefined) return;
      const linkField = () => {
        if (signal.aborted || !GRID_CELL_FORMATS.href) return;
        const slot = { textSpan: span, text: span.firstChild };
        gridCellLink(this, slot, column, row.cells);
        if (!slot.link) return;
        slot.link.removeAttribute("tabindex");
        slot.link.addEventListener("click", event => gridFollowLink(this, event, row, slot.link, column.id));
      };
      if (GRID_CELL_FORMATS.href) { linkField(); return; }
      // Keep the field until its paint is replaced or the part loads. Linking it in place preserves drawer focus.
      const grid = DataGrid.activeDrawers.get(this.recordDrawer) ?? this;
      const pending = grid.pendingDrawerLinks ||= new Set();
      const discard = () => pending.delete(apply);
      const apply = () => { signal.removeEventListener("abort", discard); linkField(); };
      pending.add(apply);
      signal.addEventListener("abort", discard, { once: true });
      grid.loadCellFormatsForLink();
    },
    loadCellFormatsForLink() {
      if (this.cellFormatsLoad) return this.cellFormatsLoad;
      // A host can register the part later, and another grid can install it first.
      const registration = PART_CODE.get(GRID_CELL_FORMATS_PART.name) ?? null;
      if (GRID_CELL_FORMATS.href || this.failedCellFormatsRegistration !== registration) return this.loadCellFormats();
    },
    loadCellFormats() {
      const registration = PART_CODE.get(GRID_CELL_FORMATS_PART.name) ?? null;
      return this.cellFormatsLoad ||= loadPart(GRID_CELL_FORMATS_PART).then(() => {
        if (this.destroyed) return;
        this.failedCellFormatsRegistration = undefined;
        this.fmt = gridFormatting(this); this.version++; this.scheduleRender();
        const pending = this.pendingDrawerLinks;
        this.pendingDrawerLinks = null;
        pending?.forEach(linkField => linkField());
      }, error => { this.cellFormatsLoad = null; this.failedCellFormatsRegistration = registration; this.emit("error", { error }); });
    },
    retry() {
      const query = CELL_FORMATS_RETRY.call(this);
      if (this.destroyed || this.failedCellFormatsRegistration === undefined) return query;
      return Promise.all([query, this.loadCellFormats()]).then(([result]) => result);
    },
    initializeState() {
      const usesUnits = item => !!item.format?.style;
      const needsPart = this.zone || this.initialState?.timeZoneName || this.columns.some(column => usesUnits(column) || column.linkTemplate) ||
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
