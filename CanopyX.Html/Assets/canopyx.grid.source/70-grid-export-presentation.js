  // Portable export semantics are captured independently of DOM rendering and CSS.
  const GRID_EXPORT_PRESENTATION = new WeakMap();
  /** A column format as an export keeps it: a date format is a word, a number format an object of its own. */
  const gridExportFormat = format => typeof format === "string" ? format : { ...format };
  function gridCopyExportPresentation(from, to) {
    GRID_REPORTING.copyExportFormatting?.(from, to);
    const capture = GRID_EXPORT_PRESENTATION.get(from);
    if (capture) GRID_EXPORT_PRESENTATION.set(to, capture);
  }
  function gridCaptureExport(grid, request, office) {
    const instant = grid.acceptedQuery?.referenceTime ?? grid.view.referenceTime;
    GRID_EXPORT_PRESENTATION.set(request, { ...JSON.parse(JSON.stringify({ rules: grid.view.highlightRules || [],
      columns: grid.view.columns, labels: grid.labels, locale: grid.lang, rtl: office ? isRtl(grid.host) : undefined })),
      now: instant === undefined ? Date.now() : Date.parse(instant) });
  }
  EXPORT_IMPL.gridPresentation = request => GRID_EXPORT_PRESENTATION.get(request);
  function gridCaptureCardText(request, columns) {
    const capture = GRID_EXPORT_PRESENTATION.get(request);
    if (capture) capture.cardTextColumns = new Set(columns);
  }
  function gridExportColumn(grid, column, zone, office = false) {
    const policy = grid.columnLayouts?.get(column.id), presenter = column.presenter || grid.view.reporting?.presenters?.[column.id];
    const pin = office ? column.pin : column.effectivePin;
    const width = column.hidden || column.fitHidden || column.responsiveHidden ? column.width : column.renderWidth ?? column.width;
    const minimum = column.minWidth ?? policy?.minimum ?? 40, maximum = column.maxWidth ?? policy?.maximum;
    return gridExportTextColumn(column, { id: column.id, title: column.title, kind: column.kind,
      width: { unit: "css-px", preferred: width, minimum, ...(maximum === undefined ? {} : { maximum }) },
      pinned: pin === "left" || pin === "right" ? pin : null,
      wrap: !!column.wrap, alignment: column.kind === "number" ? "right" : "left", ...(column.format ? { format: gridExportFormat(column.format) } : {}),
      ...(presenter ? { presenter: JSON.parse(JSON.stringify(presenter)) } : {}),
      ...JSON.parse(JSON.stringify({ valueLabels:column.valueLabels, valueTones:column.valueTones, numericTones:column.numericTones })),
      ...(column.render && column.hostRenderer !== false ? { diagnostics: ["custom-renderer"] } : {}) }, zone);
  }
