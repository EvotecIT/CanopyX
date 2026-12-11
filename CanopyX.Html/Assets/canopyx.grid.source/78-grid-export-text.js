  // ---------- export part: record enumeration, CSV and clipboard text, and the host export hook ----------
  // This part ships in the lazy export file. The grid runtime keeps stable methods that capture the export first and
  // call these implementations once the part is installed, so reporting wrappers of those methods keep working. Trees load
  // it too, for exportText, the CSV of tree captures.
  function gridWriteClipboard(grid, text, signal) {
    return grid.runGridHook(() => {
      const clipboard = global.navigator.clipboard;
      if (typeof clipboard?.writeText !== "function") throw new Error("CanopyX: clipboard unavailable.");
      return clipboard.writeText(text);
    }, signal);
  }

  Object.assign(EXPORT_IMPL, {
    async *exportRows(request, signal) {
      const { scope } = request, capture = GRID_EXPORT_PRESENTATION?.get(request);
      const fmt = formatting(request.locale || this.lang, request.timeZone === "local", this.labels);
      // Each source request owns its deadline and linked grid/caller cancellation in runGridHook.
      // The iterator checks the same lifetime between records and owns no background request at a yield.
      gridOperationActive(this, signal);
      const remaining = new Set(request.selection), seen = new Set(), declared = new Map(this.columns.map(column => [column.id, column]));
      if (scope === "selected" && !remaining.size) return;
      const scopeTotal = request.viewScoped ? request.scopeTotal : request.total;
      const expected = { revision: request.revision, total: request.total,
        matched: scope === "filtered" ? request.matched : this.cursor ? undefined : scopeTotal };
      const tokens = new Set(); let cursor, offset = 0;
      while (this.cursor || offset < expected.matched) {
          gridOperationActive(this, signal);
          const query = gridQuery(this.view, { ...request.query, offset: this.cursor ? undefined : offset, cursor });
          const page = (this.cursor ? validateGridCursorPage : validateGridPage)(await this.requestPage(query, signal), this.view, query, expected);
          if (this.cursor && (page.offset !== offset || scope !== "filtered" && scopeTotal !== null &&
              (page.matched !== null && page.matched !== scopeTotal || page.nextCursor === undefined && page.offset + page.items.length !== scopeTotal)))
            throw new Error("CanopyX: incomplete cursor export.");
          expected.matched = page.matched;
          for (const row of page.items) {
            gridOperationActive(this, signal);
            if (seen.has(row.id)) throw new Error("CanopyX: repeated export row ID.");
            seen.add(row.id);
            if (scope !== "selected" || remaining.delete(row.id)) {
              let record = capture ? gridExportRecord(request, row, capture) : gridFreeze({ id: row.id,
                cells: Object.fromEntries(request.columns.map(column => {
                  const cell = row.cells[column.id], display = GRID_EXPORT_TEXT_COLUMNS?.get(column);
                  const text = cellText(cell, display || column, display?.zone ? { ...fmt, zone: display.zone } : fmt);
                  return [column.id, { value: display ? text : cellValue(cell) ?? null, text, ...exportCellPresentation(declared.get(column.id), cell) }];
                })),
                ...(row.tone ? { tone: row.tone } : {}) });
              record = GRID_REPORTING.exportDetail?.(this, request, row, record) ?? record;
              // The formatting part adds each cell's resolved format (canopyx-formatting.js).
              yield GRID_REPORTING.formatRecord ? GRID_REPORTING.formatRecord(this, row, record, request) : record;
            }
          }
          offset += this.cursor ? page.items.length : request.query.limit;
          if (this.cursor) {
            cursor = page.nextCursor; if (cursor === undefined) break;
            if (tokens.has(cursor)) throw new Error("CanopyX: cursor export repeated a token.");
            tokens.add(cursor);
          }
      }
      gridOperationActive(this, signal);
      if (remaining.size) throw new Error("CanopyX: selected IDs absent from revision.");
    },

    async exportText(exported, maxRows = 50000, delimiter, signal) {
      if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 1000000) throw new Error("CanopyX: export row limit is 1 to 1000000.");
      const request = exported.request;
      if (request.recordCount > maxRows) throw new Error("CanopyX: client row limit exceeded.");
      const lines = [request.columns.map(column => gridExportField(column.title, delimiter)).join(delimiter)];
      let count = 0;
      for await (const row of exported.rows()) {
        if (++count > maxRows) throw new Error("CanopyX: client row limit exceeded.");
        // Tree rows indent the tree column by level, two spaces a level, as the tree shows them.
        lines.push(request.columns.map(column => { const value = request.values === "raw" ? row.cells[column.id]?.value : row.cells[column.id]?.text;
          return gridExportField(row.level > 1 && column.id === this.columns[0].id ? "  ".repeat(row.level - 1) + (value ?? "") : value, delimiter); }).join(delimiter));
      }
      gridOperationActive(this, signal);
      return lines.join("\r\n") + "\r\n";
    },

    // CSV text from OfficeIMO's writer. The text is held in memory, so the row limit stays; the Export menu downloads without one.
    async toCsv(capture, options) {
      const maxRows = options.maxRows ?? 50000;
      if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 1000000) throw new Error("CanopyX: export row limit is 1 to 1000000.");
      if (capture.request.recordCount > maxRows) throw new Error("CanopyX: client row limit exceeded.");
      // One deadline covers writing and decoding the text.
      let count = 0; const deadline = Date.now() + exportTimeout(this, options);
      const limited = { request: capture.request, rows: async function* (more) {
        count = 0;
        for await (const row of capture.rows(more)) { if (++count > maxRows) throw new Error("CanopyX: client row limit exceeded."); yield row; }
      } };
      const { blob } = await EXPORT_IMPL.run(this, "csv", { signal: options.signal, timeoutMs: options.timeoutMs, download: false }, limited, EXPORT_IMPL.csvFormat(this));
      // Decoding races the rest of the deadline, cancellation and grid destruction.
      const signal = AbortSignal.any([this.lifetime.signal, options.signal].filter(Boolean));
      const text = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("CanopyX: export timed out.")), Math.max(0, deadline - Date.now()));
        const abort = () => reject(new DOMException("Export cancelled.", "AbortError"));
        signal.addEventListener("abort", abort, { once: true }); if (signal.aborted) abort();
        blob.text().then(resolve, reject).finally(() => { clearTimeout(timer); signal.removeEventListener("abort", abort); });
      });
      // Cancellation or destruction while the text decodes still rejects, as it does while records are read.
      gridOperationActive(this, options.signal);
      if (Date.now() > deadline) throw new Error("CanopyX: export timed out.");
      // The reporting runtime's capture reports reading progress; the finished text is its ready phase.
      GRID_REPORTING.exportReady?.(this, capture, count, options.signal);
      return text;
    },

    // A Markdown table of the captured rows. Cell text stays literal, and tree rows indent the tree column
    // by two no-break spaces a level.
    async toMarkdown(capture, options) {
      const maxRows = options.maxRows ?? 50000;
      if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 1000000) throw new Error("CanopyX: export row limit is 1 to 1000000.");
      const request = capture.request;
      if (request.recordCount > maxRows) throw new Error("CanopyX: client row limit exceeded.");
      const cell = value => String(value ?? "").replace(/\s*[\r\n]+\s*/g, " ").trim()
        .replace(/[\\|\x60*_~[\]<>!&:@]/g, "\\$&").replace(/\bwww\./gi, word => word.slice(0, -1) + "\\.");
      const line = values => "| " + values.join(" | ") + " |";
      const lines = [line(request.columns.map(column => cell(column.title))), "|" + request.columns.map(() => " --- |").join("")];
      let count = 0;
      for await (const row of capture.rows({ signal: options.signal })) {
        if (++count > maxRows) throw new Error("CanopyX: client row limit exceeded.");
        lines.push(line(request.columns.map(column => {
          const value = request.values === "raw" ? row.cells[column.id]?.value : row.cells[column.id]?.text;
          return (row.level > 1 && column.id === this.columns[0].id ? "\u00a0\u00a0".repeat(row.level - 1) : "") + cell(value);
        })));
      }
      gridOperationActive(this, options.signal);
      const markdown = lines.join("\n") + "\n";
      GRID_REPORTING.exportReady?.(this, capture, count, options.signal);
      return markdown;
    },

    async copy(capture, options) {
      const text = await this.exportText(capture, options.maxRows === undefined ? 10000 : options.maxRows, "\t", options.signal);
      await gridWriteClipboard(this, text, options.signal); return text;
    },

    copyFocused(row, cell) {
      if (this.selected.size) return this.copy({ scope: "selected" });
      // The row may have been recycled while the export part loaded; the whole row is copied then.
      const columns = this.visibleColumns(), element = this.rendered.get(row), index = cell && element ? this.rowCells(element).indexOf(cell) : -1;
      const text = index >= 0 ? gridExportField(cellText(row.h.cells[columns[index].id], columns[index], this.fmt), "\t") :
        columns.map(column => gridExportField(cellText(row.h.cells[column.id], column, this.fmt), "\t")).join("\t");
      return gridWriteClipboard(this, text);
    },

    // The host hook is a writer: it runs under the export safety timeout, not the source request deadline.
    exportToHost(capture, format, options) {
      if (typeof format !== "string" || !format.trim() || typeof this.opts.onExport !== "function") throw new Error("CanopyX: invalid host export.");
      return this.runGridHook(signal => this.opts.onExport({ format, request: capture.request, capture, signal }), options.signal, exportTimeout(this, options));
    }
  });
