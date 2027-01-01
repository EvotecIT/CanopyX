  // ---------- pasting: tab-separated text into editable cells ----------
  // A paste fills the cells from the first range's top-left corner (or the focused cell), as many rows and columns as the
  // text has; a single value fills every range. Each value is read as its column's kind: numbers as the page language or
  // plainly writes them, dates as ISO or the language's day, month and year order (in the grid's time zone), true and false.
  // Cells copied from a grid bring their values along, so those are never read back from a text.
  // CanopyX never writes data itself. The cancelable paste event (onPaste) offers the cells to the host first; with the
  // editing part each cell then goes through the editing API: its read-only rules, its checks, and one undo step for all.
  // Cells that cannot take their value are refused and listed in a report above the grid.
  function crParse(text) {
    const rows = [[]];
    let field = "", quoted = false;
    const source = String(text).replace(/\r\n?/g, "\n").replace(/\n$/, "");
    for (let index = 0; index < source.length; index++) {
      const character = source[index];
      if (quoted) {
        if (character === '"' && source[index + 1] === '"') { field += '"'; index++; }
        else if (character === '"') quoted = false;
        else field += character;
      } else if (character === '"' && field === "") quoted = true;
      else if (character === "\t") { rows[rows.length - 1].push(field); field = ""; }
      else if (character === "\n") { rows[rows.length - 1].push(field); field = ""; rows.push([]); }
      else field += character;
    }
    rows[rows.length - 1].push(field);
    return rows;
  }

  function crNumber(text, lang) {
    const plain = crPlainNumber(text, lang), number = Number(plain);
    return plain !== undefined && Math.abs(number) <= Number.MAX_SAFE_INTEGER && numberKept(plain) ? number : undefined;
  }
  // A pasted number as plain text ("-1234.5"), or undefined for text that is none: as a number editor reads it, or with a
  // currency or unit around it, a sign or accounting parentheses. The number runs from its first digit to its last, with the
  // decimal separator a fraction may start with. Nothing else is dropped but letters, symbols and spaces: a second sign, a
  // parenthesis or a separator outside the number ("Rs. 500", "5,-") leaves the amount in doubt, so the text is refused.
  function crPlainNumber(text, lang) {
    const typed = editNumberPlain(text, lang);
    if (typed !== null) return typed;
    const found = /^(\D*?)([.,\u066b]?\d(?:.*\d)?)(\D*)$/s.exec(editNumberDigits(text, lang));
    if (!found) return undefined;
    const [, before, written, after] = found, marks = part => part.replace(/[^-+().,\u066b\u066c]/g, ""), around = marks(before) + "|" + marks(after);
    if (!["|", "-|", "+|", "(|)"].includes(around) || /^\D/.test(written) && /\p{L}\s*$/u.test(before)) return undefined;
    // Spaces and apostrophes group digits by three in every language.
    const number = written.replace(/^\d{1,3}(?:[\s'\u2019]\d{3})+(?!\d)/, digits => digits.replace(/\D/g, ""));
    const plain = editNumberPlain(number, lang) ?? (/^(\d{1,3}(,\d{3})*|\d+)(\.\d+)?(e[-+]?\d+)?$/i.test(number) ? number.replace(/,/g, "") : undefined);
    return plain && (around === "-|" || around === "(|)" ? "-" : "") + plain;
  }

  // The order of day, month and year in the page language's dates.
  function crDateOrder(lang) {
    try { return new Intl.DateTimeFormat(lang || undefined).formatToParts(new Date(2001, 10, 22)).filter(part => ["day", "month", "year"].includes(part.type)).map(part => part.type); }
    catch (_) { return ["month", "day", "year"]; }
  }
  function crDateValue(text, grid) {
    let value = editNumberDigits(text, grid.lang);
    for (const affix of [...grid.fmt.utc, ...grid.fmt.other]) if (affix.trim()) value = value.split(affix.trim()).join("").trim();
    const zoned = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.exec(value);
    if (zoned) {
      // Date.parse accepts calendar rollover. Check the written wall time before applying its explicit offset.
      const parts = zoned.slice(1).map(part => Number(part || 0));
      if (!gridMomentFromParts(...parts, false)) return undefined;
      const moment = Date.parse(value);
      return Number.isFinite(moment) ? new Date(moment).toISOString() : undefined;
    }
    let parts = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(value), year, month, day;
    if (parts) [, year, month, day] = parts.map(Number);
    else {
      parts = /^(\d{1,4})[./\-\s]+(\d{1,2})[./\-\s]+(\d{1,4})\.?(?:[,\sT]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(value);
      if (!parts) return undefined;
      const order = crDateOrder(grid.lang), read = {};
      order.forEach((name, index) => read[name] = Number(parts[index + 1]));
      ({ year, month, day } = read);
      if (year < 100) year += 2000;
    }
    const [hours = 0, minutes = 0, seconds = 0] = parts.slice(4, 7).map(item => item === undefined ? 0 : Number(item));
    const date = gridMomentFromParts(year, month, day, hours, minutes, seconds, grid.local);
    // Match native editors: validate the written wall time first, then retain its millisecond fraction.
    if (date) date.setTime(date.getTime() + Number((parts[7] || "").padEnd(3, "0")));
    return date ? date.toISOString() : undefined;
  }

  // What a copied cell holds beside its text (crCell in 50-range-clipboard.js): a number, true or false, { d: an instant } or
  // { s: the text of a cell whose field reads differently, null for a missing value }; null where the field says it all.
  const CR_VALUES = /<table[^>]* data-cx-cells="([^"]*)"/;
  /** The copied values in the clipboard's HTML, one line per line of its text, or null for HTML that no grid wrote. */
  function crHeldValues(html, matrix) {
    const found = CR_VALUES.exec(String(html || ""));
    if (!found) return null;
    const plain = found[1].replace(/&(quot|#34|lt|gt|#39|nbsp|amp);/g, (_, name) => ({ quot: '"', "#34": '"', lt: "<", gt: ">", "#39": "'", nbsp: "\u00a0", amp: "&" })[name]);
    try {
      const held = JSON.parse(plain);
      return Array.isArray(held) && held.length === matrix.length && held.every((line, index) => line === null || Array.isArray(line) && line.length === matrix[index].length) ? held : null;
    } catch (_) { return null; }
  }
  /** A copied value in a column, undefined when it takes none. Among choices it is the choice of that value; only without one is
   *  the shown text a label. Elsewhere it stays as it is where the column takes its kind, and else its text is read. */
  function crHeldValue(grid, column, held, shown, previous, lang) {
    const spec = grid.edit?.specs.get(column.id), text = held.s;
    if (text === null) return crValue(grid, column, "", previous, lang);
    if (spec?.options) {
      const own = String(held.d ?? text ?? held), bare = shown.slice(1);
      // The apostrophe that keeps a shown text from starting a formula is no part of it.
      const label = foldText((shown[0] === "'" && gridExportField(bare, "\t") === shown ? bare : shown).trim());
      const option = spec.options.find(item => String(item.value) === own) ?? spec.options.find(item => foldText(item.label) === label);
      if (option) return option.value;
      if (spec.type === "select") return crValue(grid, column, text === "" ? "" : shown, previous, lang);
    }
    if (typeof text === "string" && column.kind === "text" && spec?.type !== "toggle" && typeof previous !== "boolean") return text;
    if (typeof held === "number" && column.kind === "number" && Math.abs(held) <= Number.MAX_SAFE_INTEGER) return held;
    if (typeof held === "boolean" && (spec?.type === "toggle" || typeof previous === "boolean")) return held;
    if (column.kind === "datetime" && typeof held.d === "string" && Number.isFinite(Date.parse(held.d))) return new Date(held.d).toISOString();
    return crValue(grid, column, text ?? shown, previous, lang);
  }

  /** A pasted text as a value of the column: undefined when it is not one. */
  function crValue(grid, column, text, previous, lang = grid.lang) {
    const spec = grid.edit?.specs.get(column.id), trimmed = text.trim();
    if (!trimmed) return column.kind === "text" && !["toggle", "select"].includes(spec?.type) && typeof previous !== "boolean" ? "" : null;
    const option = spec?.options?.find(item => foldText(item.label) === foldText(trimmed) || foldText(String(item.value)) === foldText(trimmed));
    // A select's labels describe its raw values, including numeric, date and boolean choices. Other editors may accept
    // free-form values, but a paste into a select must stay in its configured list, just like choosing in the editor.
    if (spec?.type === "select") return option?.value;
    if (column.kind === "number") return crNumber(trimmed, lang);
    if (column.kind === "datetime") return crDateValue(trimmed, grid);
    if (spec?.type === "toggle" || typeof previous === "boolean") {
      const folded = foldText(trimmed);
      if (["true", "1", "yes", foldText(grid.labels.yes)].includes(folded)) return true;
      if (["false", "0", "no", foldText(grid.labels.no)].includes(folded)) return false;
      return undefined;
    }
    return option ? option.value : text;
  }

  /** The cells a paste of rows of texts covers, from an origin or the ranges, with their parsed values. */
  async function crTargets(grid, matrix, origin, { held: values, lang }) {
    const rects = crRects(grid), bounds = crBounds(grid), single = matrix.length === 1 && matrix[0].length === 1;
    let blocks;
    if (single && rects.length && !origin) blocks = rects.map(rect => ({ rows: Array.from({ length: rect.bottom - rect.top + 1 }, (_, index) => rect.top + index), left: rect.left, right: rect.right }));
    else {
      const start = origin || (rects[0] ? { row: rects[0].top, column: grid.cols[rects[0].left].id } : crHit(grid, document.activeElement));
      const left = start ? grid.cols.findIndex(column => column.id === start.column) : -1;
      if (!start || left < 0 || start.row < bounds.first || start.row > bounds.last) crBad("pasting needs a range, a focused cell or a row and column to start at");
      const width = Math.max(...matrix.map(line => line.length)), rows = [], view = crRows(grid);
      for (let position = start.row; rows.length < matrix.length && position <= bounds.last; position++) {
        const row = view.rowItem(position);
        if (row && (!row.status || row.status === "loading" || row.status === "error")) rows.push(position);
      }
      blocks = [{ rows, left, right: Math.min(grid.cols.length - 1, left + width - 1) }];
    }
    if (!single && grid.cellOptions?.enabled && blocks[0].rows.length) {
      const block = blocks[0];
      grid.cellRanges = [{ anchor: { row: block.rows[0], column: grid.cols[block.left].id }, end: { row: block.rows[block.rows.length - 1], column: grid.cols[block.right].id } }];
      grid.cellAnchor = grid.cellRanges[0].anchor; crChanged(grid, false);
    }
    const loaded = await crLoad(grid, blocks), cells = [], refused = [];
    for (const block of blocks) block.rows.forEach((position, line) => {
      const row = loaded.get(position);
      if (!row) return;
      for (let index = block.left; index <= block.right; index++) {
        const column = grid.cols[index], at = single ? [0, 0] : [line, index - block.left], shown = matrix[at[0]]?.[at[1]], copied = values?.[at[0]];
        if (shown === undefined) continue;
        const held = copied ? copied[at[1]] ?? { s: shown || null } : null, text = held && held.s !== undefined ? held.s ?? "" : shown;
        const previous = cellValue(row.h.cells[column.id]), value = held === null ? crValue(grid, column, text, previous, lang) : crHeldValue(grid, column, held, shown, previous, lang);
        const cell = { id: row.key, column: column.id, row: position, text, value, previous: previous ?? null };
        if (value === undefined) refused.push({ ...cell, value: null, reason: column.kind === "number" && grid.edit?.specs.get(column.id)?.type !== "select" && crPlainNumber(text, lang) !== undefined ?
          grid.labels.numberTooPrecise : fill(grid.labels.gridPasteType, { value: text, column: column.title }) });
        else cells.push(cell);
      }
    });
    return { cells, refused };
  }

  /** Applies cells through the editing part: one undo step, each cell's rules and checks; returns how many it applied. */
  async function crApplyEditing(grid, cells, source, refused) {
    let applied = 0;
    const candidates = [], proposals = new Map(), epoch = grid.queryEpoch;
    const current = proposed => {
      if (grid.destroyed || epoch !== grid.queryEpoch || JSON.stringify(proposed.record.cells) !== proposed.original)
        throw new DOMException("The paste row or query changed during validation.", "AbortError");
    };
    const reject = (candidate, reason) => { refused.push({ ...candidate.cell, reason }); candidate.refused = true; };
    grid.cancelEdit?.();
    for (const cell of cells) {
      const spec = grid.edit.specs.get(cell.column), record = grid.editRecord(cell.id);
      if (!spec || !record || !grid.canEditCell(record, cell.column)) { refused.push({ ...cell, reason: grid.labels.gridPasteReadOnly }); continue; }
      const proposed = proposals.get(cell.id) || { record, original: JSON.stringify(record.cells), pending: [], rounds: 0, dirty: true };
      const candidate = { cell, spec, proposed };
      proposed.pending.push(candidate); proposals.set(cell.id, proposed); candidates.push(candidate);
    }
    // A rejected proposal can invalidate another cell in its row. Shrink and recheck that row, never checking a value
    // against one that will not be applied. At most eight rounds per row (and never more than its candidate count) keep
    // a 200,000-cell paste linear in validator calls; a longer dependency chain conservatively refuses its remainder.
    for (const proposed of proposals.values()) proposed.limit = Math.min(8, proposed.pending.length);
    while ([...proposals.values()].some(proposed => proposed.dirty && proposed.pending.length)) {
      for (const proposed of proposals.values()) {
        while (proposed.dirty && proposed.pending.length) {
          current(proposed);
          if (proposed.rounds++ === proposed.limit) {
            for (const candidate of proposed.pending) reject(candidate, proposed.reason || grid.labels.gridPasteReadOnly);
            proposed.pending = []; break;
          }
          proposed.dirty = false;
          proposed.preview = grid.editPreview(proposed.record, proposed.pending.map(({ spec, cell }) => [spec, cell.value]));
          proposed.checked = { result: null, row: JSON.stringify(proposed.preview.cells), prepared: true };
          for (const candidate of proposed.pending) {
            let message = grid.editRules(candidate.spec, candidate.cell.value, proposed.preview);
            if (message && typeof message.then === "function") { message = await message; current(proposed); }
            if (message) { reject(candidate, message); proposed.reason = message; proposed.dirty = true; }
          }
          current(proposed);
          proposed.pending = proposed.pending.filter(candidate => !candidate.refused);
        }
      }
      // Guards and cancelable changing hooks see each row's accepted prefix in the offered order. They all run before
      // any real mutation; a veto therefore joins the same shrinking validation pass without undoing escaped changes.
      const prefixes = new Map();
      for (const candidate of candidates) {
        if (candidate.refused) continue;
        const { cell, spec, proposed } = candidate;
        let prefix = prefixes.get(proposed);
        if (!prefix) { prefix = grid.editPreview(proposed.record, []); prefixes.set(proposed, prefix); }
        const previous = cellValue(prefix.cells[cell.column]);
        let accepted = grid.canEditCell(prefix, cell.column);
        if (accepted && !candidate.prepared && !(previous === cell.value || previous == null && cell.value == null))
          accepted = grid.emit("cellValueChanging", { id: cell.id, column: cell.column, value: cell.value, previous,
            row: gridFreeze(JSON.parse(JSON.stringify(prefix))), source });
        if (!accepted) { reject(candidate, grid.labels.gridPasteReadOnly); proposed.dirty = true; }
        else { candidate.prepared = true; prefix.cells[cell.column] = proposed.preview.cells[cell.column]; }
      }
      for (const proposed of proposals.values()) { current(proposed); proposed.pending = proposed.pending.filter(candidate => !candidate.refused); }
    }
    for (const proposed of proposals.values()) current(proposed);
    grid.editGroup(() => {
      for (const { cell, spec, proposed, refused: rejected } of candidates) {
        if (rejected) continue;
        if (grid.editApply(cell.id, spec, cell.value, source, proposed.record, proposed.checked)) applied++;
        else refused.push({ ...cell, reason: grid.labels.gridPasteReadOnly });
      }
    });
    return applied;
  }

  /**
   * Offers the cells to the host (the cancelable paste event, whose handler may answer with respondWith), then applies them
   * through the editing part when the grid edits. Resolves with { applied, refused, cancelled }.
   */
  async function crApply(grid, cells, refused, source) {
    let answer;
    const detail = { source, cells: gridFreeze(JSON.parse(JSON.stringify(cells))), refused: gridFreeze(JSON.parse(JSON.stringify(refused))), respondWith(result) { answer = result; } };
    if (!grid.emit("paste", detail)) return Object.freeze({ applied: 0, refused: [], cancelled: true });
    const declined = new Set(), editing = !!grid.edit && typeof grid.editApply === "function";
    if (answer !== undefined) {
      const result = await answer, list = Array.isArray(result?.refused) ? result.refused : result === false ? cells : [];
      for (const item of list) {
        const cell = cells.find(entry => entry.id === item?.id && entry.column === item?.column);
        if (!cell || declined.has(cell)) continue;
        declined.add(cell);
        refused.push({ ...cell, reason: typeof item.reason === "string" && item.reason.trim() && item !== cell ? item.reason : grid.labels.gridPasteReadOnly });
      }
    }
    // Without the editing part the grid changes nothing: what the host's answer did not refuse counts as applied by the host.
    const remaining = cells.filter(cell => !declined.has(cell));
    const applied = editing ? await crApplyEditing(grid, remaining, source, refused) : answer !== undefined ? remaining.length : 0;
    crReport(grid, applied, refused, source);
    return gridFreeze({ applied, refused: JSON.parse(JSON.stringify(refused)), cancelled: false });
  }

  async function crPaste(grid, text, origin, source, { html, raw } = {}) {
    if (typeof text !== "string") crBad("pasteCells takes text");
    const matrix = crParse(text);
    if (!text) return gridFreeze({ applied: 0, refused: [], cancelled: false });
    const { cells, refused } = await crTargets(grid, matrix, origin, { held: crHeldValues(html, matrix), lang: raw ? "en" : grid.lang });
    return crApply(grid, cells, refused, source);
  }

  /** Announces what a paste or fill changed and lists the refused cells above the grid until dismissed. */
  function crReport(grid, applied, refused, source) {
    const count = value => numberFormat(grid.lang).format(value);
    const said = [fill(grid.labels[source === "fill" ? "gridCellsFilled" : "gridCellsPasted"], { count: count(applied) })];
    if (refused.length) said.push(fill(grid.labels.gridPasteRefused, { count: count(refused.length) }));
    setText(grid.live, said.join(". "));
    grid.pasteReport?.remove(); grid.pasteReport = null;
    if (!refused.length) return;
    const panel = h("div", "cx-paste-report"), summary = h("p"), details = h("details"), title = h("summary"), list = h("ul");
    panel.setAttribute("role", "region"); panel.setAttribute("aria-label", grid.labels.gridPasteReport);
    setText(summary, said.join(". ")); setText(title, grid.labels.gridPasteReport);
    const identity = grid.columns.find(column => column.rowHeader) || grid.cols[0], rows = crRows(grid);
    for (const cell of refused.slice(0, 200)) {
      const item = h("li"), row = rows.rowItem(cell.row), column = grid.columns.find(entry => entry.id === cell.column);
      const name = row && !row.status ? cellText(row.h.cells[identity.id], identity, grid.fmt) || cell.id : String(cell.row + 1);
      setText(item, fill(grid.labels.gridPasteCell, { row: name, column: column ? column.title : cell.column, reason: cell.reason })); list.appendChild(item);
    }
    const close = gridDecorateButton(gridButton("", () => { panel.remove(); if (grid.pasteReport === panel) grid.pasteReport = null; grid.grid.focus({ preventScroll: true }); }), "close", true);
    close.classList.add("icon"); close.setAttribute("aria-label", grid.labels.gridDone);
    details.append(title, list); panel.append(summary, close, details);
    grid.host.insertBefore(panel, grid.grid); grid.pasteReport = panel;
  }
