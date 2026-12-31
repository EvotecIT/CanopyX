  // ---------- flat grids on paper: a bounded print copy for the browser's own Print ----------
  // The interactive grid is hidden on paper (canopyx.css), so a flat grid prints a plain table in its place: its visible
  // columns, their titles and the cells as the grid formats them, at most printRows rows (500 unless the view says otherwise)
  // and a note when there are more. Headers repeat on every page and a row is never split. A mounted grid draws it at
  // beforeprint from its current result; a grid that has not mounted yet draws it from its document and the rows it already
  // has, without building the grid (CanopyX.drawPrintCopy, which a deferred fragment's print handler and hosts call). The copy
  // is made of elements, so a strict policy allows it, and every copy is removed again after printing.
  const GRID_PRINT_ROWS = 500;
  const gridPrintRows = value => Number.isInteger(value) && value >= 1 && value <= 10000;
  // Boards, calendars, plans, paths and stacks draw their own print copies when they mount.
  const gridPrintsItself = view => [view.board, view.calendar, view.plan, view.path, view.stack].some(value => value != null);
  // Shared across entry-point upgrades, so the current CanopyX.drawPrintCopy finds a grid an earlier entry point mounted.
  const GRID_PRINT_HOSTS = PAGE.printHosts ||= new WeakMap();
  // A cell prints its text and then its badges' text, as the grid shows them.
  const gridPrintText = (cell, column, fmt) => {
    const text = cellText(cell, column, fmt), badges = Array.isArray(cell?.badges) ? cell.badges.map(badge => badge?.text).filter(Boolean) : [];
    return badges.length ? [text, ...badges].filter(Boolean).join(" ") : text;
  };
  // A copy taken off the page, by a newer copy or its grid going away, leaves the copies the page removes after printing.
  const gridDropPrintCopy = host => {
    const copy = host.querySelector(":scope > .cx-grid-paper");
    if (copy) { copy.remove(); PAGE.printCopies?.delete(copy); }
  };

  function gridPrintCopies() {
    if (!PAGE.printCopies) {
      PAGE.printCopies = new Set();
      global.addEventListener?.("afterprint", () => {
        for (const copy of PAGE.printCopies) copy.remove();
        PAGE.printCopies.clear();
        PAGE.printDatasets = null;
      });
    }
    return PAGE.printCopies;
  }

  // The lines of a print copy: its records and, before each group's first record, a heading { group: [text], level }. A mounted
  // grid writes its groups with their totals itself (printLines, the grouping part). Rows whose groups interleave (a document
  // that prints before it mounts keeps its supplied order) and groups of a date or number bucket print without headings.
  function gridPrintLines(view, rows, levels, fmt, labels) {
    const columns = levels.map(level => !level.bucket && view.columns.find(item => item.id === level.column)), lines = [], seen = new Set();
    if (!levels.length || !columns.every(Boolean)) return rows;
    let last = [];
    for (const row of rows) {
      let path = "";
      for (const [depth, column] of columns.entries()) {
        const cell = row?.cells?.[column.id], raw = cellValue(cell) ?? null;
        // Dates group by the instant they name, however each one writes its offset.
        const at = column.kind === "datetime" ? Date.parse(raw) : NaN;
        path += JSON.stringify([typeof raw, Number.isNaN(at) ? raw : at]);
        if (path === last[depth]) continue;
        if (seen.has(path)) return rows;
        seen.add(path); last = [...last.slice(0, depth), path];
        lines.push({ group: [raw === null ? labels.gridGroupMissing || "—" : cellText(cell, column, fmt)], level: depth });
      }
      lines.push(row);
    }
    return lines;
  }
  const gridPrintLevels = view => view.reporting?.grouping ? [view.reporting.grouping] : view.query?.groupBy ?? view.reporting?.groupBy ?? [];

  /** The print copy of lines under columns, in place of any copy the host has; a note says when only shown of total records
   *  print. It keeps the cap and rows its caller asked for. */
  function gridPrintTable(host, view, columns, { lines, shown, total }, fmt, labels, asked) {
    const copy = h("div", "cx-grid-paper"), table = h("table", "cx-grid-papertable"), caption = h("caption");
    const head = h("thead"), heading = h("tr"), body = h("tbody");
    setText(caption, view.label);
    for (const column of columns) {
      const th = h("th"); th.scope = "col"; setText(th, column.title);
      if (column.kind === "number") th.className = "cx-grid-papernum";
      heading.appendChild(th);
    }
    head.appendChild(heading);
    // Each row is a copy of one empty row, which is quicker than building its cells one by one.
    const blank = h("tr");
    for (const column of columns) {
      const cell = h(column.rowHeader ? "th" : "td");
      if (column.rowHeader) cell.scope = "row";
      if (column.kind === "number") cell.className = "cx-grid-papernum";
      blank.appendChild(cell);
    }
    for (const row of lines) {
      if (row?.group) {
        // The heading runs on over the empty cells after it, as on screen.
        const group = h("tr", "cx-grid-papergroup" + (row.total ? " cx-grid-papertotal" : "")); let name;
        group.style.setProperty("--cx-group-level", String(row.level || 0));
        for (const [index, column] of columns.entries()) {
          if (index && !row.group[index] && name) { name.colSpan++; continue; }
          const cell = h(index ? "td" : "th", index && column.kind === "number" ? "cx-grid-papernum" : "");
          name = index ? null : cell; setText(cell, row.group[index]); group.appendChild(cell);
        }
        body.appendChild(group); continue;
      }
      const tr = blank.cloneNode(true), cells = row?.cells || {};
      let cell = tr.firstChild;
      for (const column of columns) {
        const text = gridPrintText(cells[column.id], column, fmt);
        if (text) cell.textContent = text;
        cell = cell.nextSibling;
      }
      body.appendChild(tr);
    }
    table.append(caption, head, body); copy.appendChild(table);
    if (total > shown) {
      const note = h("p", "cx-grid-papernote");
      // The count reads as the toolbar's: "500 of 12,345 rows", or the view's own noun.
      setText(note, fill(view.noun ? labels.gridResultNoun : labels.gridResultCount,
        { count: numberText(shown, fmt.lang), total: numberText(total, fmt.lang), noun: view.noun || labels.gridRows }));
      copy.appendChild(note);
    }
    gridDropPrintCopy(host);
    copy.cxAsked = asked;
    host.appendChild(copy);
    gridPrintCopies().add(copy);
    return copy;
  }

  // The rows a reader sees when the grid opens: the document's own query (search, filters, sort and fixed pre-sort) over its
  // rows, ties in row identity order unless the rows keep their supplied order. It throws for a query the grid can't run,
  // so rows its filters would leave out never print; mounting the grid reports the error.
  // The view passed in has its column defaults applied.
  function gridPrintOrder(view, rows) {
    const query = view.query || {};
    if (view.rowOrder === "supplied" && !view.preSort?.length && !query.sort?.length && !query.filters?.length && !query.filterGroup &&
        !query.search && !query.tupleFilters?.length) return rows;
    const ordered = { ...view, rows }, columns = new Map(ordered.columns.map(column => [column.id, column]));
    return gridQueryRows(ordered, gridQuery(ordered, gridQueryStart(query)), columns, GRID_REPORTING.compare?.(ordered));
  }
  // What only a mounted grid does faithfully: calculated columns, alternate sort fields and comparators, plugins (the page's
  // or the grid's own), a default declared view, bucket filters, unit formats or a named time zone before their parts have
  // loaded, and a source the page configures in place of the document's rows. A grid already mounting prints plain values for
  // formats that haven't loaded, as it shows them on screen, rather than staying off the paper.
  const gridPrintNeedsMount = (view, settings, supplied, mounting) => view.columns.some(column => column && (column.calculation !== undefined ||
    column.orderData || column.sortComparator || !mounting && (column.format?.style || typeof column.format === "string") && !GRID_CELL_FORMATS.link)) || viewPlugins(settings || {}, "grid").length > 0 ||
    !!view.viewPresets?.some?.(preset => preset?.default) || !GRID_BUCKETS.key && JSON.stringify(view.query || {}).includes('"bucket"') ||
    !mounting && typeof view.timeZoneName === "string" && !GRID_CELL_FORMATS.clock || !supplied && !!settings?.source;

  /**
   * CanopyX.drawPrintCopy: draws a flat grid's print copy now. A mounted grid prints its current result; an unmounted one
   * prints options.rows, else the rows its document or its shared dataset holds, in any row format. Returns false, drawing
   * nothing, for a host that is not a flat grid, has no rows at hand or holds a document the grid would refuse.
   */
  function gridDrawPrintCopy(host, options, mounting) {
    if (!host || host.nodeType !== 1) throw new Error("CanopyX: drawPrintCopy needs a grid host element.");
    if (options !== undefined && (options === null || typeof options !== "object" || options.rows !== undefined && !Array.isArray(options.rows) ||
        options.maxRows !== undefined && !gridPrintRows(options.maxRows)))
      throw new Error("CanopyX: drawPrintCopy takes rows as an array and maxRows from 1 to 10000.");
    const mounted = GRID_PRINT_HOSTS.get(host);
    if (mounted && !mounted.destroyed && host.hasAttribute("data-canopyx-mounted")) return mounted.drawPrintCopy(options?.maxRows);
    if (host.hasAttribute("data-canopyx-mounted")) return false;
    const script = host.querySelector(":scope > script.cx-config");
    if (!script) return false;
    let view;
    try { view = readConfig(script); } catch (_) { return false; }
    // The print handler mounts a view this declines at once; mount takes the document read here instead of decoding it again.
    // Rows from row data go with it as row objects: decoding them again would take until after the page has printed.
    // An earlier copy goes too, unless the grid mounts next and keeps the cap or rows its host asked for.
    const decline = () => {
      if (!mounting || !host.querySelector(":scope > .cx-grid-paper")?.cxAsked) gridDropPrintCopy(host);
      if (rows && view.rowData !== undefined) {
        view = { ...view, rows };
        delete view.rowData;
      }
      if (mounting && view) (PAGE.printViews ||= new WeakMap()).set(script, { text: script.textContent, view });
      return false;
    };
    let rows = null;
    if (view?.type !== "grid" || !Array.isArray(view.columns)) return decline();
    if (gridPrintsItself(view)) {
      if (mounting && view.rowData !== undefined) try { rows = gridDocumentRows(gridColumnDefaults(view), host); } catch (_) { }
      return decline();
    }
    const settings = configured.get(view.id), max = options?.maxRows ?? view.printRows ?? GRID_PRINT_ROWS;
    let checked, shown, labels, ordered;
    try {
      checked = gridColumnDefaults(view);
      labels = labelsFor(view.labels, settings?.labels);
      const mounts = gridPrintNeedsMount(checked, settings, options?.rows !== undefined);
      // The grid's own check: a document it refuses to open (an invalid query, say) prints nothing here either.
      // Rows from the caller stand in for the document's own, which may have none.
      const given = options?.rows && validateGridRows(options.rows, checked.columns, undefined, repairGridCell);
      if (!mounts) checked = validateGridView(given && view.source?.kind === "inline" && view.rowData === undefined ? { ...view, rows: [] } : view);
      shown = checked.columns.filter(column => column && !column.hidden);
      rows = given ?? gridDocumentRows(checked, host);
      if (mounts || !rows || !shown.length || !gridPrintRows(max)) return decline();
      ordered = gridPrintOrder(checked, rows);
    } catch (_) { return decline(); }
    const zone = typeof view.timeZoneName === "string" ? view.timeZoneName : null;
    const fmt = gridFormatting({ lang: document.documentElement.lang || undefined, local: !zone && view.timeZone === "local", labels, zone });
    ordered = { rows: ordered.slice(0, max), total: ordered.length };
    gridPrintTable(host, view, shown, { lines: gridPrintLines(view, ordered.rows, gridPrintLevels(view), fmt, labels), shown: ordered.rows.length, total: ordered.total }, fmt, labels, options);
    return true;
  }

  Object.assign(DataGrid.prototype, {
    // The current result as far as the grid has it: an inline or shared dataset gives its whole ordered result; a hosted
    // source gives every row it has loaded, with their positions in the result, which may have gaps. A grid built while the page prints has no result yet and prints its document.
    printRows(max) {
      if (!this.acceptedQuery) {
        // A source the page configured replaces the document's rows, and what only a started grid does (plugins, alternate
        // sort fields) isn't ready yet: until the grid has a result there is nothing faithful to print.
        const view = gridColumnDefaults(this.view), rows = gridPrintNeedsMount(view, this.opts, false, true) ? null : gridDocumentRows(this.view, this.host);
        let ordered = null;
        try { ordered = rows && gridPrintOrder(view, rows); } catch (_) { }
        return ordered && { rows: ordered.slice(0, max), total: ordered.length };
      }
      const query = this.resultQuery(this.acceptedQuery), total = this.rowCount();
      // Live updates keep the order the reader sees until they choose Re-sort.
      const live = this.liveInline?.() && this.liveOrderFor?.(query), byId = live && this.liveRows();
      let ordered = live ? live.ids.map(id => byId.get(id)).filter(Boolean) : this.source.order?.(query) || this.source.datasetOrder?.(query);
      // Rows read from an address or decoded from row data are the view's rows once they have all arrived. Until then the rows
      // of row data are read again from the document.
      if (!Array.isArray(ordered) && !this.opts.source && this.view.source?.kind === "inline" && Array.isArray(this.view.rows) && this.view.rows.length) {
        const rows = this.view.rowData && this.view.rows.length < this.view.rowData.count && gridDocumentRows(this.view, this.host);
        // The page's own filters and comparators belong to the grid's view, so a copy with other rows takes them along.
        const view = rows ? { ...this.view, rows } : this.view, hooks = GRID_OPTION_GRIDS.get(this.view);
        if (rows && hooks) GRID_OPTION_GRIDS.set(view, hooks);
        const all = gridQueryRows(view, query, new Map(this.view.columns.map(column => [column.id, column])), GRID_REPORTING.compare?.(this.view));
        if (all.length >= total) ordered = all;
      }
      if (Array.isArray(ordered)) return { rows: ordered.slice(0, max), total: ordered.length };
      const positions = [...this.rowCache.keys()].sort((a, b) => a - b).slice(0, max);
      return { rows: positions.map(index => this.rowCache.get(index).h), positions, total: Math.max(total, positions.length) };
    },
    drawPrintCopy(maxRows) {
      if (this.destroyed || gridPrintsItself(this.view)) return false;
      const columns = this.columns.filter(column => !column.hidden && !column.rowActions);
      if (!columns.length) return false;
      const max = maxRows ?? this.view.printRows ?? GRID_PRINT_ROWS;
      // Groups print with their headings and totals, collapsed ones too.
      const grouped = this.acceptedQuery && this.printLines?.(columns, max);
      const result = grouped || this.printRows(max);
      if (!result) {
        if (!this.host.querySelector(":scope > .cx-grid-paper")?.cxAsked?.rows) gridDropPrintCopy(this.host);
        return false;
      }
      const { rows, total } = result;
      gridPrintTable(this.host, this.view, columns, grouped || { lines: gridPrintLines(this.view, rows, gridPrintLevels(this.view), this.fmt, this.labels), shown: rows.length, total },
        this.fmt, this.labels, { maxRows });
      return true;
    }
  });

  const PRINT_BASE = DataGrid.prototype.build;
  DataGrid.prototype.build = function () {
    PRINT_BASE.call(this);
    GRID_PRINT_HOSTS.set(this.host, this);
    const draw = maxRows => { try { this.drawPrintCopy(maxRows); } catch (error) { this.emit("error", { error }); } };
    // Within one printout a copy the host asked for keeps its cap, and rows the host gave stay as drawn.
    const redraw = this.redrawPrintCopy = () => {
      const asked = this.host.querySelector(":scope > .cx-grid-paper")?.cxAsked;
      if (!asked?.rows) draw(asked?.maxRows);
    };
    global.addEventListener("beforeprint", () => draw(), { signal: this.lifetime.signal });
    this.lifetime.signal.addEventListener("abort", () => gridDropPrintCopy(this.host), { once: true });
    // A grid built while the page prints missed beforeprint; cell formats that arrive while it prints draw the copy again.
    if (PAGE.printing) redraw();
  };
  // A deferred fragment still waiting when the page prints draws its copy instead of mounting (89-visible-mount.js).
  PAGE.printCopy = host => { try { return gridDrawPrintCopy(host, undefined, true); } catch (_) { return false; } };
