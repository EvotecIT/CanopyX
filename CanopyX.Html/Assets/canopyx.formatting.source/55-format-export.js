  // ---------- export: resolved formats on records, and what a workbook needs to write the rules themselves ----------
  // Export records: the format of each cell (and of the record, for row targets) beside its value and text.
  function formatExported(target) {
    if (!target) return undefined;
    const out = { rules: target.rules.slice() };
    for (const name of ["tone", "emphasis", "badge", "cue", "band"]) if (target[name] !== undefined) out[name] = target[name];
    if (target.glyph) out.icon = target.glyph;
    if (target.bar) out.bar = { fraction: Math.round(target.bar.width * 1000) / 1000, tone: target.bar.tone };
    if (target.scale) { out.color = target.scale; out.scale = { ...target.mix, fraction: Math.round(target.mix.fraction * 1000) / 1000 }; }
    if (target.descriptions.length) out.description = target.descriptions.join(", ");
    return out;
  }
  // A workbook cell can hold a label instead of the value a rule compares: a value with its badges, or a link's text.
  // Rows a remote grid has yet to read can carry badges too, so their columns count as labelled until every row is here.
  function formatLabelled(grid, rules, request) {
    const read = new Set(), group = item => { for (const { column, valueColumn } of item?.filters || []) read.add(column).add(valueColumn); (item?.groups || []).forEach(group); };
    for (const rule of rules) group(rule.when);
    const columns = grid.columns.filter(column => column.kind === "text" && read.has(column.id));
    if (!columns.length) return [];
    const inline = grid.view.source.kind === "inline" && !grid.opts.source, rows = inline ? grid.view.rows : [...grid.rowCache.values()].map(row => row.h);
    const unread = !inline && !(rows.length >= (request.scope === "filtered" ? request.matched : request.total));
    return columns.filter(column => unread || (column.presenter || grid.view.reporting?.presenters?.[column.id])?.kind === "link" ||
      rows.some(row => row.cells[column.id]?.badges?.length)).map(column => column.id);
  }
  // The columns whose cells can have a tone of their own, which stays above a row rule's tint on screen but not in a live
  // workbook rule. Declared tones count without looking at the values; a remote grid adds the rows it has read.
  function formatToned(grid, rules) {
    if (!rules.some(rule => rule.target === "row" && rule.style.tone)) return [];
    const rows = grid.view.source.kind === "inline" && !grid.opts.source ? grid.view.rows : [...grid.rowCache.values()].map(row => row.h);
    return grid.columns.filter(({ id, valueTones, numericTones, presenter = grid.view.reporting?.presenters?.[id] }) => valueTones || numericTones?.length ||
      presenter?.tones || presenter?.thresholds?.length || presenter?.inverted || (grid.view.highlightRules || []).some(rule => rule.target === "cell" && rule.column === id && rule.tone) ||
      rows.some(row => row.cells[id]?.tone)).map(column => column.id);
  }
  // A stylesheet cannot reach a document, so each tone the host's theme defines is read as a plain colour.
  function formatHostColors(grid, rules) {
    const names = new Set();
    for (const { style } of rules) for (const tone of [style.tone, style.bar?.tone, ...(style.scale?.stops || []).map(stop => stop.tone), ...(style.bands || []).map(band => band.tone)])
      if (tone && toneOf(tone).host) names.add(tone);
    const colors = {};
    if (!names.size) return colors;
    const probe = h("span"), pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    probe.hidden = true; grid.host.appendChild(probe);
    for (const name of names) {
      probe.style.color = formatToneVar(name);
      // Each tone starts on white paper, so a translucent colour never mixes with the tone before it.
      pixel.fillStyle = "#fff"; pixel.fillRect(0, 0, 1, 1);
      pixel.fillStyle = getComputedStyle(probe).color; pixel.fillRect(0, 0, 1, 1);
      colors[name] = [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => value.toString(16).padStart(2, "0")).join("");
    }
    probe.remove();
    return colors;
  }
  // The export part hands each record here after building it (78-grid-export-text.js); grids without rules keep theirs.
  const FORMAT_EXPORTS = new WeakMap(), FORMAT_PREPARE_EXPORT = DataGrid.prototype.prepareExport;
  DataGrid.prototype.prepareExport = function (options, office) {
    const capture = FORMAT_PREPARE_EXPORT.call(this, options, office), now = Date.now(), rules = this.getFormatRules();
    const compiled = formatCompile(rules, this, () => now), stats = compiled.length && this.formatCompiled ? formatStats(this) : new Map();
    FORMAT_EXPORTS.set(capture.request, { rules: compiled, now, labelled: office ? formatLabelled(this, rules, capture.request) : [], toned: office ? formatToned(this, rules) : [], stats: new Map([...stats].map(([id, range]) => [id, range && { ...range }])) });
    return capture;
  };
  GRID_REPORTING.copyExportFormatting = (from, to) => { if (FORMAT_EXPORTS.has(from)) FORMAT_EXPORTS.set(to, FORMAT_EXPORTS.get(from)); };
  GRID_REPORTING.formatRecord = (grid, row, record, request) => {
    const capture = FORMAT_EXPORTS.get(request), result = capture && formatEvaluate(capture.rules, capture.stats, row);
    if (!result) return record;
    const cells = {};
    for (const [id, cell] of Object.entries(record.cells)) { const format = formatExported(result.cells.get(id)); cells[id] = format ? { ...cell, format } : cell; }
    return gridFreeze({ ...record, cells, ...(result.row ? { format: formatExported(result.row) } : {}) });
  };
  // The Office export part asks for the bounds, the clock and the theme colours the rules used on screen.
  DataGrid.prototype.formatWorkbook = function (request) {
    const capture = FORMAT_EXPORTS.get(request);
    if (!capture || !capture.rules.length) return null;
    const bounds = Object.fromEntries([...capture.stats].map(([id, range]) => [id, range && { minimum: range.min, maximum: range.max }]));
    return { formatContext: { now: capture.now, bounds, labelled: capture.labelled, toned: capture.toned }, toneColors: formatHostColors(this, capture.rules) };
  };
