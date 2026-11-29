  // Built-in descriptors and capture format selection are needed only by export-capable views.
  // Writers and host export hooks run under this safety timeout, separately from each source request's deadline.
  function exportTimeout(grid, options) {
    const timeout = options?.timeoutMs ?? grid.opts.exportTimeoutMs ?? 600000;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) throw new Error("CanopyX: invalid export timeout.");
    return timeout;
  }
  // The OfficeIMO core is a part of its own, so a page that already loads the same core for another engine does not load it twice.
  const officePart = (name, label, parts) => ({ name, label, parts, context: () => ({ EXPORT_IMPL, fill }) });
  const OFFICE_EXPORT_PART = officePart("office-export", "Office export writers", { officeimo: officePart("officeimo", "OfficeIMO document core", {}) });
  const officeExportWrite = (capture, context, grid) => loadPart(OFFICE_EXPORT_PART).then(() => EXPORT_IMPL.office(capture, context, grid));
  // CSV files come from OfficeIMO's CSV writer in the lazy csv-export part. The format is built in: "csv" is not a registrable id.
  const CSV_EXPORT_PART = { name: "csv-export", label: "CSV export writer", parts: {}, context: () => ({ EXPORT_IMPL }) };
  EXPORT_IMPL.csvFormat = grid => Object.freeze({ id: "csv", label: grid.labels.gridDownloadCsv, extension: "csv", mime: "text/csv;charset=utf-8", showInMenu: false,
    write: (capture, context) => loadPart(CSV_EXPORT_PART).then(() => EXPORT_IMPL.csv(capture, context, grid.columns[0]?.id)) });
  function officeExportFormats(grid) {
    return [{ id: "xlsx", label: grid.labels.gridDownloadXlsx, extension: "xlsx", values: "raw",
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", write: officeExportWrite },
    { id: "pdf", label: grid.labels.gridDownloadPdf, extension: "pdf", values: "raw", mime: "application/pdf",
      write: (capture, context) => officeExportWrite(EXPORT_IMPL.pdfRows(grid, capture), context, grid) }];
  }
  // Resolve once before a capture is taken. A format's writer and its captured fields then travel together, including
  // while a lazy export part loads. The host option wins, then declared ids, then registered and per-grid plugin formats.
  EXPORT_IMPL.formatsOf = function (grid) {
    const list = grid.opts.exportFormats ?? grid.view.exportFormats, known = new Map(EXPORT_FORMATS);
    if (list !== undefined) for (const format of officeExportFormats(grid)) if (!known.has(format.id)) known.set(format.id, exportFormat(format));
    for (const format of grid.plugins.filter(item => (grid.opts.plugins || []).some(local => local.name === item.name))
      .flatMap(item => item.exportFormats || [])) known.set(format.id, exportFormat(format));
    if (list === undefined) return [...known.values()];
    const formats = Array.isArray(list) ? list.map(item => typeof item === "string" ? known.get(item) : exportFormat(item)).filter(Boolean) : null;
    if (!formats || new Set(formats.map(format => format.id)).size !== formats.length) throw new Error("CanopyX: invalid exportFormats.");
    return formats;
  };
