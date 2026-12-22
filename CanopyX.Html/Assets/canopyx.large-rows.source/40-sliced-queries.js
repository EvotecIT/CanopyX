  // ---------- large rows: queries in slices ----------
  // Searching, filtering and sorting run in slices of about 10 ms that yield to the page, so typing and scrolling stay
  // responsive meanwhile, and a newer query stops an older one between slices. Few rows are ordered by comparing.
  const SLICE_MS = 10, SLICE_FEW = 5000;
  async function sliceRows(view, query, columns, compare = gridCompare, signal) {
    GRID_CALCULATIONS.apply?.(view);
    // The rows as they were when the query started: an update during a pause changes the rows, not this pass over them.
    const test = gridRowTest(view, query, columns), source = view.rows.slice(), rows = [];
    const stop = () => { if (signal.aborted) throw new DOMException("Grid cancelled.", "AbortError"); };
    let started = performance.now();
    const each = async (count, block, step) => {
      for (let from = 0; from < count; from += block) {
        if (performance.now() - started > SLICE_MS) { await gridYield(); stop(); started = performance.now(); }
        if (step(from, Math.min(count, from + block)) === false) return;
      }
    };
    await each(source.length, 512, (from, to) => { for (let index = from; index < to; index++) if (test(source[index])) rows.push(source[index]); });
    if (compare === gridCompare && rows.length > SLICE_FEW) {
      const ordered = await orderLargeRows(view, rows, query, columns, each);
      if (ordered) return ordered;
    }
    return gridOrderRows(view, rows, query, columns, compare);
  }
  // A caller's share of a sliced pass: callers that ask for the same query wait for one pass, which stops when all of them
  // have cancelled.
  function awaitPass(pass, signal) {
    pass.waiting++;
    return new Promise((resolve, reject) => {
      let left = false;
      const leave = () => { if (left) return false; left = true; pass.waiting--; signal.removeEventListener("abort", abort); return true; };
      const abort = () => { if (leave()) { if (!pass.waiting) pass.stop(); reject(new DOMException("Grid cancelled.", "AbortError")); } };
      signal.addEventListener("abort", abort, { once: true });
      pass.promise.then(rows => { if (leave()) resolve(rows); }, error => { if (leave()) reject(error); });
    });
  }

  /** Returns run(query, shape, signal), which resolves to the query's rows; it holds the passes in progress by query shape. */
  function largePasses(view, columns, compare) {
    const passes = new Map();
    return (query, shape, signal) => {
      let pass = passes.get(shape);
      if (!pass) {
        const controller = new AbortController(), current = pass = { waiting: 0 };
        const forget = () => { if (passes.get(shape) === current) passes.delete(shape); };
        current.stop = () => { forget(); controller.abort(); };
        current.promise = sliceRows(view, query, columns, compare, controller.signal);
        current.promise.then(forget, forget);
        passes.set(shape, current);
      }
      return awaitPass(pass, signal);
    };
  }
