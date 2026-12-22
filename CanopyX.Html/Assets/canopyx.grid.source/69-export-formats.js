  // Built-in descriptors and capture format selection are needed only by export-capable views.
  // Writers and host export hooks run under this safety timeout, separately from each source request's deadline.
  function exportTimeout(grid, options) {
    const timeout = options?.timeoutMs ?? grid.opts.exportTimeoutMs ?? 600000;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) throw new Error("CanopyX: invalid export timeout.");
    return timeout;
  }
  // The OfficeIMO core is a part of its own, so a page that already loads the same core for another engine does not load it twice.
  const officePart = (name, label, parts) => ({ name, label, parts, context: () => ({ EXPORT_IMPL, fill, PAGE, checkPdfFonts, PDF_FACES }) });
  const OFFICE_EXPORT_PART = officePart("office-export", "Office export writers", { officeimo: officePart("officeimo", "OfficeIMO document core", {}) });
  const officeExportWrite = (capture, context, grid) => loadPart(OFFICE_EXPORT_PART).then(() => EXPORT_IMPL.office(capture, context, grid));
  // A PDF export without the host's pdfFonts embeds the default Archivo faces of the pdf-fonts part; Excel exports never load it.
  const PDF_FONTS_PART = officePart("pdf-fonts", "default PDF fonts", {});
  const pdfExportWrite = (capture, context, grid, fonts, tagged) => {
    const rows = EXPORT_IMPL.pdfRows(grid, capture);
    const defaults = fonts == null && loadPart(PDF_FONTS_PART);
    return Promise.all([loadPart(OFFICE_EXPORT_PART), defaults])
      .then(() => EXPORT_IMPL.office(rows, context, grid, fonts ?? EXPORT_IMPL.defaultPdfFonts, tagged));
  };
  // CSV files come from OfficeIMO's CSV writer in the lazy csv-export part. The format is built in: "csv" is not a registrable id.
  const CSV_EXPORT_PART = { name: "csv-export", label: "CSV export writer", parts: {}, context: () => ({ EXPORT_IMPL }) };
  EXPORT_IMPL.csvFormat = grid => Object.freeze({ id: "csv", label: grid.labels.gridDownloadCsv, extension: "csv", mime: "text/csv;charset=utf-8", showInMenu: false,
    write: (capture, context) => loadPart(CSV_EXPORT_PART).then(() => EXPORT_IMPL.csv(capture, context, grid.columns[0]?.id)) });
  const BUILTIN_OFFICE_FORMATS = new WeakSet();
  function officeExportFormats(grid, capturePdfFonts) {
    // Capture fonts at exportAs, once the built-in PDF format is chosen. Listing the menu never reads them.
    const fonts = capturePdfFonts ? grid.opts.pdfFonts ?? grid.view.pdfFonts ?? pagePdfFonts() : undefined;
    const tagged = capturePdfFonts && grid.opts.pdfTagged === true;
    return [{ id: "xlsx", label: grid.labels.gridDownloadXlsx, extension: "xlsx", values: "raw",
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", write: (capture, context) => officeExportWrite(capture, context, grid) },
    { id: "pdf", label: grid.labels.gridDownloadPdf, extension: "pdf", values: "raw", mime: "application/pdf",
      write: (capture, context) => pdfExportWrite(capture, context, grid, fonts, tagged) }];
  }
  // Resolve once before a capture is taken. A format's writer and its captured fields then travel together, including
  // while a lazy export part loads. The host option wins, then declared ids, then registered and per-grid plugin formats.
  EXPORT_IMPL.formatsOf = function (grid, requested) {
    const list = grid.opts.exportFormats ?? grid.view.exportFormats, known = new Map(EXPORT_FORMATS);
    for (const format of grid.plugins.filter(item => (grid.opts.plugins || []).some(local => local.name === item.name))
      .flatMap(item => item.exportFormats || [])) known.set(format.id, exportFormat(format));
    if (list === undefined) return [...known.values()];
    const capturePdfFonts = requested === "pdf" && Array.isArray(list) && list.includes("pdf") && !known.has("pdf");
    for (const format of officeExportFormats(grid, capturePdfFonts)) if (!known.has(format.id)) {
      const provider = exportFormat(format);
      BUILTIN_OFFICE_FORMATS.add(provider);
      known.set(format.id, provider);
    }
    const formats = Array.isArray(list) ? list.map(item => typeof item === "string" ? known.get(item) : exportFormat(item)).filter(Boolean) : null;
    if (!formats || new Set(formats.map(format => format.id)).size !== formats.length) throw new Error("CanopyX: invalid exportFormats.");
    return formats;
  };
