  // ---------- immutable export requests, independent of viewport pages ----------
  const gridExportSignal = (signal, options) => AbortSignal.any([signal, options?.signal].filter(Boolean));

  // Keep the original presentation for formatting rows while exposing a text column to export writers.
  const GRID_EXPORT_TEXT_COLUMNS = new WeakMap();
  function gridExportTextColumn(column, descriptor, zone) {
    if (column.export !== "text") return descriptor;
    const { format, valueLabels, presenter, ...metadata } = descriptor;
    const text = { ...metadata, kind: "text", export: "text", ...(metadata.alignment ? { alignment: "left" } : {}) };
    GRID_EXPORT_TEXT_COLUMNS.set(text, gridFreeze(zone ? { ...descriptor, zone } : descriptor));
    return text;
  }

  Object.assign(DataGrid.prototype, {
    // The installed runtime owns this pure projection; capture and controls ask the same owner. Exports follow the column
    // chooser, not the screen width: a column hidden only to fit a narrow viewport still exports. exportHidden "always" (or
    // the Export menu's checkbox for "ask") keeps every hidden column; "declared" keeps the ones the definition starts hidden.
    defaultExportColumns(hidden = this.view.exportHidden === "always") {
      const declared = this.view.exportHidden === "declared" && new Set(this.view.columns.filter(column => column.hidden).map(column => column.id));
      return this.columns.filter(column => (hidden || !column.hidden || declared && declared.has(column.id)) && column.exportable !== false);
    },
    // The author's suggested name; an applied declared view's own name replaces it (canopyx.presets.source).
    exportFileName() { return this.view.exportFileName; },
    prepareExport(options, office = false) {
      if (options?.pivot !== undefined && typeof options.pivot !== "boolean") throw new Error("CanopyX: pivot table capture requires a boolean option.");
      if (options?.pivot) throw new Error("CanopyX: pivot table capture requires the reporting export bridge.");
      if (!this.view.reporting && ["fileName", "locale", "timeZone", "onProgress"].some(key => options?.[key] !== undefined))
        throw new Error("CanopyX: export metadata requires reporting.");
      if (this.destroyed || !this.acceptedQuery) throw new Error("CanopyX: export needs an accepted query.");
      if (!options || !["filtered", "selected", "all"].includes(options.scope)) throw new Error("CanopyX: explicit export scope required.");
      const { scope, values, signal } = options, filtered = scope === "filtered";
      const selection = scope === "selected" ? [...this.selected] : [];
      const columnIds = options.columns === undefined ? this.defaultExportColumns().map(column => column.id) : options.columns;
      if (options.columns === undefined && !columnIds.length) throw new Error(this.labels.gridNoExportColumns);
      const columns = Array.isArray(columnIds) ? columnIds.map(id => this.columns.find(column => column.id === id)) : [];
      if (!Array.isArray(columnIds) || !columnIds.length || new Set(columnIds).size !== columnIds.length ||
          columns.some(column => !column || column.exportable === false)) throw new Error("CanopyX: invalid or unsupported export columns.");
      if (values !== undefined && !["raw", "display"].includes(values)) throw new Error("CanopyX: export values must be raw/display.");
      if (signal !== undefined && !(signal instanceof AbortSignal)) throw new Error("CanopyX: export requires AbortSignal.");
      const query = this.resultQuery(gridQuery(this.view, { ...this.acceptedQuery, offset: 0, cursor: undefined, limit: this.pageSize,
        search: filtered ? this.acceptedQuery.search : "",
        filterGroup: filtered ? this.acceptedQuery.filterGroup : undefined,
        tupleFilters: filtered ? this.acceptedQuery.tupleFilters : undefined,
        filters: filtered ? this.acceptedQuery.filters : [] }));
      const { revision, total, matched } = this.snapshot, fileName = this.exportFileName();
      const viewScoped = !!this.activeViewPreset?.scope?.length;
      const request = gridFreeze({ scope, query, revision, total, matched, recordCount: scope === "selected" ? selection.length :
          filtered ? matched : this.resultTotal(), selection, ...(viewScoped ? { viewScoped, scopeTotal: this.resultTotal() } : {}),
        columns: office ? columns.map(column => gridExportColumn(this, column, this.fmt.zone, true)) : columns.map(column => {
          const { id, title, kind, format, valueLabels } = column;
          return gridExportTextColumn(column, { id, title, kind, ...(valueLabels ? { valueLabels: { ...valueLabels } } : {}), ...(format ? { format: gridExportFormat(format) } : {}) }, this.fmt.zone);
        }), presentation: office ? "semantic" : "text", ...(office ? { formatRules: this.getFormatRules() } : {}),
        values: values || "display", timeZone: this.local ? "local" : "utc", ...(fileName ? { fileName } : {}), ...GRID_REPORTING.exportRequest?.(this, options) });
      if (office) gridCaptureExport(this, request, office);
      // The descriptor is captured now, before the iterator is consumed or the UI query changes.
      return Object.freeze({ request, rows: options => this.exportRows(request, gridExportSignal(signal, options)) });
    }
  });
