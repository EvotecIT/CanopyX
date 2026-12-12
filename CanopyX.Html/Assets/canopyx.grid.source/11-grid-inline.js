  // ---------- inline full-dataset queries ----------
  function gridOrder(left, right) { return left === right ? 0 : left < right ? -1 : 1; }
  function gridInlineRevision(view) { return GRID_CALCULATIONS.revision?.(view) || "inline"; }
  // Row identities order by UTF-16 code unit, except canonical integers ("0", "42": no sign, no leading zero), which order as
  // numbers and before every other identity, so numeric keys keep their natural order (2 before 10) without padding.
  function gridIntegerId(id) {
    if (id.length > 1 && id.charCodeAt(0) === 48) return false;
    for (let index = 0; index < id.length; index++) { const code = id.charCodeAt(index); if (code < 48 || code > 57) return false; }
    return id.length > 0;
  }
  function gridIdOrder(left, right) {
    if (left === right) return 0;
    const a = gridIntegerId(left), b = gridIntegerId(right);
    if (a !== b) return a ? -1 : 1;
    return a && left.length !== right.length ? left.length - right.length : left < right ? -1 : 1;
  }

  /** Breaks a tie between rows of view.rows: by identity, or for rowOrder "supplied" by leaving them as they came. */
  function gridRowTie(view) { return view.rowOrder === "supplied" ? () => 0 : (a, b) => gridIdOrder(a.id, b.id); }

  // A cell's sort field (text or a number) orders it; its value stays what filters, value lists and search read.
  function gridSortScalar(cell, column) { return !column.valueOrder?.length && isCellObject(cell) && cell.sort != null ? cell.sort : gridScalar(cell, column); }

  function gridCompare(left, right, column, direction) {
    return gridKeyCompare(gridSortScalar(left.cells[column.id], column), gridSortScalar(right.cells[column.id], column), column, direction);
  }

  function gridKeyCompare(a, b, column, direction) {
    // Empty strings are values. Missing/null cells sort last in either direction.
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    if (column.valueOrder?.length) {
      const at = value => { const index = typeof value === "string" ? column.valueOrder.indexOf(value) : -1; return index < 0 ? column.valueOrder.length : index; };
      const rank = at(a) - at(b), result = rank || gridOrder(typeof a, typeof b) || gridOrder(a, b);
      return direction === "desc" ? -result : result;
    }
    const x = column.kind === "text" && typeof a !== "number" ? String(a) : a, y = column.kind === "text" && typeof b !== "number" ? String(b) : b;
    // Keys of different types (a numeric sort key beside text) order by type, numbers first, so the order is consistent.
    const rank = gridOrder(typeof x, typeof y);
    if (rank) return rank;
    const result = gridOrder(x, y);
    return direction === "desc" ? -result : result;
  }

  function gridMatches(row, predicate, column, now) {
    if (!Object.hasOwn(GRID_FILTER_LABELS, predicate.operator)) throw new Error("CanopyX: no plugin provides filter operator '" + predicate.operator + "'.");
    if (predicate.bucket) return cellMatches(GRID_BUCKETS.key(predicate.bucket, gridScalar(row.cells[column.id], column)), predicate, { ...column, kind: "number" });
    return cellMatches(row.cells[column.id], predicate, column, now);
  }

  /** Whether a row passes a query's search and filters. */
  function gridRowTest(view, query, columns, matches = gridMatches) {
    const terms = gridSearchTerms(query.search, query.searchMode),
      searchColumns = view.searchColumns ? view.searchColumns.map(id => columns.get(id)) : view.columns;
    const now = Date.parse(query.referenceTime ?? view.referenceTime);
    const match = (row, predicate, column) => matches(row, predicate, column, Number.isNaN(now) ? undefined : now);
    return row => gridMatchesSearch(row, terms, searchColumns) &&
      query.filters.every(predicate => match(row, predicate, columns.get(predicate.column))) && gridMatchesGroup(row, query.filterGroup, columns, match) && gridMatchesTuples(row, query.tupleFilters, columns);
  }

  // rows are in the order of view.rows, and sorting is stable, so a tie that compares as equal keeps that order.
  function gridOrderRows(view, rows, query, columns, compare) {
    const tie = gridRowTie(view);
    if (compare !== gridCompare || !query.sort.length) return compare ? rows.sort((a, b) => {
      for (const sort of query.sort) {
        const compared = compare(a, b, columns.get(sort.column), sort.direction);
        if (compared) return compared;
      }
      return tie(a, b);
    }) : rows;
    // The built-in order reads each row's keys once, not in every comparison: a date key parses its text.
    const sorts = query.sort.map(sort => [columns.get(sort.column), sort.direction]),
      keys = sorts.map(([column]) => rows.map(row => gridSortScalar(row.cells[column.id], column)));
    return rows.map((row, index) => index).sort((a, b) => {
      for (let s = 0; s < sorts.length; s++) {
        const compared = gridKeyCompare(keys[s][a], keys[s][b], sorts[s][0], sorts[s][1]);
        if (compared) return compared;
      }
      return tie(rows[a], rows[b]);
    }).map(index => rows[index]);
  }

  function gridQueryRows(view, query, columns, compare = gridCompare, matches = gridMatches, extended = false) {
    GRID_CALCULATIONS.apply?.(view);
    if (!extended && GRID_OPTIONS.queryRows && GRID_OPTION_GRIDS.has(view)) return GRID_OPTIONS.queryRows(view, query, columns, compare);
    return gridOrderRows(view, view.rows.filter(gridRowTest(view, query, columns, matches)), query, columns, compare);
  }

  // A large inline row set searches and filters in slices that yield to the page, so typing and scrolling stay responsive
  // while it runs, and a newer query stops an older one between slices. Smaller sets, regex searches (they keep one 50 ms
  // budget) and grids whose options hook the query stay synchronous.
  const GRID_SLICED_ROWS = 20000, GRID_SLICE_MS = 10;
  // Without scheduler.yield, a pause is a message to the page itself: browsers throttle zero-delay timers in background
  // pages, and some ports run them only when nothing else is waiting, while messages keep their turn.
  const gridPauses = [];
  let gridPauseChannel = null;
  function gridYield() {
    if (globalThis.scheduler?.yield) return scheduler.yield();
    if (!gridPauseChannel) {
      gridPauseChannel = new MessageChannel();
      gridPauseChannel.port1.onmessage = () => gridPauses.shift()?.();
    }
    return new Promise(resolve => { gridPauses.push(resolve); gridPauseChannel.port2.postMessage(0); });
  }
  function gridSlicedQuery(view, query) {
    return view.rows.length > GRID_SLICED_ROWS && query.searchMode !== "regex" && !(GRID_OPTIONS.queryRows && GRID_OPTION_GRIDS.has(view)) &&
      !!(query.search || query.filters.length || query.filterGroup || query.tupleFilters?.length);
  }
  async function gridQueryRowsInSlices(view, query, columns, compare = gridCompare, signal) {
    GRID_CALCULATIONS.apply?.(view);
    // The rows as they were when the query started: an update during a pause changes the rows, not this pass over them.
    const test = gridRowTest(view, query, columns), source = view.rows.slice(), rows = [];
    let started = performance.now();
    for (let index = 0; index < source.length; index++) {
      if ((index & 511) === 0 && performance.now() - started > GRID_SLICE_MS) {
        await gridYield();
        if (signal.aborted) throw new DOMException("Grid cancelled.", "AbortError");
        started = performance.now();
      }
      if (test(source[index])) rows.push(source[index]);
    }
    return gridOrderRows(view, rows, query, columns, compare);
  }
  // A caller's share of a sliced pass: callers that ask for the same query wait for one pass, which stops when all of them
  // have cancelled.
  function gridAwaitPass(pass, signal) {
    pass.waiting++;
    return new Promise((resolve, reject) => {
      let left = false;
      const leave = () => { if (left) return false; left = true; pass.waiting--; signal.removeEventListener("abort", abort); return true; };
      const abort = () => { if (leave()) { if (!pass.waiting) pass.stop(); reject(new DOMException("Grid cancelled.", "AbortError")); } };
      signal.addEventListener("abort", abort, { once: true });
      pass.promise.then(rows => { if (leave()) resolve(rows); }, error => { if (leave()) reject(error); });
    });
  }

  function inlineGridSource(view) {
    const columns = new Map(view.columns.map(column => [column.id, column]));
    const compare = GRID_REPORTING.compare?.(view);
    // passes holds the sliced passes in progress by query shape; the last finished result is kept for its page requests.
    let lastShape = null, ordered = null;
    const passes = new Map();
    const page = (query, rows) => inlineGridPage(view, query, rows);
    return {
      query(query, options) {
        if (options.signal.aborted) throw new DOMException("Grid cancelled.", "AbortError");
        const shape = gridResultShape(query);
        if (shape === lastShape) return page(query, ordered);
        let pass = passes.get(shape);
        if (!pass) {
          if (!gridSlicedQuery(view, query)) {
            ordered = gridQueryRows(view, query, columns, compare);
            lastShape = shape;
            return page(query, ordered);
          }
          const controller = new AbortController(), current = pass = { waiting: 0 };
          const forget = () => { if (passes.get(shape) === current) passes.delete(shape); };
          current.stop = () => { forget(); controller.abort(); };
          current.promise = gridQueryRowsInSlices(view, query, columns, compare, controller.signal);
          current.promise.then(rows => { forget(); ordered = rows; lastShape = shape; }, forget);
          passes.set(shape, current);
        }
        return gridAwaitPass(pass, options.signal).then(rows => page(query, rows));
      },
      // A record's position in a query's result (-1 outside it) and a record by id, for record deep links and related records.
      position(query, id) {
        if (gridResultShape(query) !== lastShape) { ordered = gridQueryRows(view, query, columns, compare); lastShape = gridResultShape(query); }
        return ordered.findIndex(row => row.id === id);
      },
      order(query) { return gridResultShape(query) === lastShape ? ordered : null; },
      row(id) { return view.rows.find(row => row.id === id) || null; }
    };
  }
