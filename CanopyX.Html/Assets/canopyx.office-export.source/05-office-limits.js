  // The bridge keeps column widths and links within the writer's limits and reports each trim as a warning. XLSX text
  // over 32,767 characters moves to the writer's overflow sheet, which links the cell to its full text.
  const OFFICE_BADGES = 64, XLSX_CELL_TEXT = 32767, XLSX_WIDTH_PX = 1790, BADGE_SEPARATOR = " · ";
  const OFFICE_LINKS = Object.freeze({ xlsx: 65530, pdf: 100000 });
  // For link budgeting, count the same readable badge labels OfficeIMO appends to the captured text.
  function officeCellText(cell) {
    const labels = Array.isArray(cell.badges) ? cell.badges.map(badge => typeof badge === "string" ? badge : badge?.text)
      .filter(text => typeof text === "string" && text.trim()).slice(0, OFFICE_BADGES).map(text => text.trim()).join(BADGE_SEPARATOR) : "";
    const text = typeof cell.text === "string" ? cell.text : "";
    return labels ? text ? text + BADGE_SEPARATOR + labels : labels : text;
  }
  // A paged PDF of many thousand rows runs into the writer's page limit part way through. Above this many records the PDF
  // writer refuses at once and points to the workbook, which streams any size. A source without a count stops at the limit.
  const PDF_ROW_LIMIT = 20000;
  function pdfRowLimit(grid, capture) {
    const refuse = () => new Error(fill(grid.labels.gridExportPdfTooLarge, { limit: numberFormat(grid.lang).format(PDF_ROW_LIMIT) }));
    if (capture.request.recordCount !== null && capture.request.recordCount > PDF_ROW_LIMIT) throw refuse();
    return Object.freeze({ request: capture.request, rows: async function* (options) {
      let count = 0;
      for await (const row of capture.rows(options)) { if (++count > PDF_ROW_LIMIT) throw refuse(); yield row; }
    } });
  }
  function officeLimits(format, report) {
    const budget = OFFICE_LINKS[format];
    let links = 0, first = null, bands = 1;
    function cell(rowId, columnId, input) {
      if (!input || typeof input !== "object") return input;
      // Excel keeps text over 32,767 characters through an internal link to an overflow sheet, which also counts as a link.
      const text = officeCellText(input);
      const long = format === "xlsx" && (text.length > XLSX_CELL_TEXT || typeof input.value === "string" && input.value.length > XLSX_CELL_TEXT);
      if (long) links++;
      if (input.link === undefined || budget === undefined) return input;
      // A PDF too wide for its page prints in horizontal bands and may repeat the first column in each, with one link
      // annotation a band. The band count is the writer's layout, so a first-column link is budgeted at the most bands
      // the columns allow: one for each other column.
      const cost = format === "pdf" && columnId === first ? bands : 1;
      const code = long ? "LINK_ON_LONG_TEXT" : format === "pdf" && !text.trim() ? "LINK_WITHOUT_TEXT" : links + cost > budget ? "LINKS_TRUNCATED:" + budget : "";
      if (!code) { links += cost; return input; }
      report(code === "LINKS_TRUNCATED:" + budget ? { code } : { code, rowId, columnId });
      const { link, ...rest } = input;
      return Object.freeze(rest);
    }
    return Object.freeze({
      request(request) {
        first = request.columns[0].id;
        bands = Math.max(1, request.columns.length - 1);
        if (format !== "xlsx" || !request.columns.some(column => column.width?.preferred > XLSX_WIDTH_PX)) return request;
        const clamp = value => Math.min(value, XLSX_WIDTH_PX);
        return Object.freeze({ ...request, columns: Object.freeze(request.columns.map(column => {
          if (!(column.width?.preferred > XLSX_WIDTH_PX)) return column;
          report({ code: "COLUMN_WIDTH_CLAMPED", columnId: column.id });
          return Object.freeze({ ...column, width: Object.freeze({ ...column.width, preferred: XLSX_WIDTH_PX, minimum: clamp(column.width.minimum),
            ...(column.width.maximum === undefined ? {} : { maximum: XLSX_WIDTH_PX }) }) });
        })) });
      },
      row(row) {
        if (!row?.cells || typeof row.cells !== "object") return row;
        let cells = null;
        for (const [id, value] of Object.entries(row.cells)) {
          const next = cell(row.id, id, value);
          if (next !== value) (cells ??= { ...row.cells })[id] = next;
        }
        return cells ? Object.freeze({ ...row, cells: Object.freeze(cells) }) : row;
      }
    });
  }
