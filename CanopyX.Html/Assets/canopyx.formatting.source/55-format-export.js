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
  // The text columns the rules compare. A workbook cell can hold a label there instead of the value: a value with its
  // badges, or a link's text.
  function formatCompared(grid, rules) {
    const read = new Set(), group = item => { for (const { column, valueColumn } of item?.filters || []) read.add(column).add(valueColumn); (item?.groups || []).forEach(group); };
    for (const rule of rules) group(rule.when);
    return grid.columns.filter(column => column.kind === "text" && read.has(column.id)).map(column => ({ id: column.id,
      declared: (column.presenter || grid.view.reporting?.presenters?.[column.id])?.kind === "link" }));
  }
  // The columns a row rule tints. A tone of a cell's own stays above that tint on screen, but not in a live workbook rule.
  // Declared tones count without looking at the values.
  function formatTinted(grid, rules, request) {
    if (!rules.some(rule => rule.target === "row" && rule.style.tone)) return [];
    const exported = new Set(request.columns.map(column => column.id));
    return grid.columns.filter(({ id }) => exported.has(id)).map(({ id, valueTones, numericTones, presenter = grid.view.reporting?.presenters?.[id] }) => ({ id,
      declared: !!(valueTones || numericTones?.length || presenter?.tones || presenter?.thresholds?.length || presenter?.inverted ||
        (grid.view.highlightRules || []).some(rule => rule.target === "cell" && rule.column === id && rule.tone)) }));
  }
  // The workbook needs these columns before its first row. Inline rows are all in the page, but the rows a remote grid has
  // loaded say nothing about the others. So a remote export of up to this many rows is read first; in a longer one, every
  // column that could hold a label or tone counts.
  const FORMAT_READ_AHEAD = 10000;
  async function formatReadAhead(grid, capture, signal, open) {
    const { recordCount } = capture.request, rows = [];
    if (open.length && grid.view.source.kind === "inline" && (!grid.opts.source || grid.enhanceStore)) {
      if (grid.view.rowData) await grid.source.decoded;
      return { rows: grid.view.rows, complete: true, capture };
    }
    if (!open.length || recordCount > FORMAT_READ_AHEAD) return { rows, complete: !open.length, capture };
    const source = capture.rows({ signal })[Symbol.asyncIterator]();
    let next = await source.next();
    for (; !next.done && rows.length < FORMAT_READ_AHEAD; next = await source.next()) rows.push(next.value);
    return { rows, complete: next.done, capture: Object.freeze({ request: capture.request, rows: async function* () {
      try { yield* rows; for (; !next.done; next = await source.next()) yield next.value; } finally { await source.return?.(); }
    } }) };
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
    FORMAT_EXPORTS.set(capture.request, { rules: compiled, now, compared: office ? formatCompared(this, rules) : [], tinted: office ? formatTinted(this, rules, capture.request) : [], stats: new Map([...stats].map(([id, range]) => [id, range && { ...range }])) });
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
  // The Office export part asks for the bounds, the clock and the theme colours the rules used on screen, and writes the
  // capture this returns, whose first rows are read already.
  DataGrid.prototype.formatWorkbook = async function (exported, signal) {
    const capture = FORMAT_EXPORTS.get(exported.request);
    if (!capture || !capture.rules.length) return null;
    const bounds = Object.fromEntries([...capture.stats].map(([id, range]) => [id, range && { minimum: range.min, maximum: range.max }]));
    const toneColors = formatHostColors(this, capture.rules), { compared, tinted } = capture;
    const read = await formatReadAhead(this, exported, signal, [...compared, ...tinted].filter(column => !column.declared));
    const holding = (columns, holds) => columns.filter(({ id, declared }) => declared || !read.complete || read.rows.some(row => holds(row.cells[id]))).map(column => column.id);
    return { formatContext: { now: capture.now, bounds, labelled: holding(compared, cell => cell?.badges?.length), toned: holding(tinted, cell => cell?.tone) }, toneColors, capture: read.capture };
  };
