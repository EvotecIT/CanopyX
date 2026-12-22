  // ---------- row data: compact rows in chunks (docs/data-protocol.md, "Row data") ----------
  // The chunks come from rowData.chunks (an array), from the host's application/x-canopyx-rows scripts (a count), or from
  // sidecar files under rowData.base (a count, for bundles). A chunk's rows are expanded and validated in slices of a few
  // milliseconds that yield to the page between them, so input and paint keep their turn also on a slow CPU, and join the
  // grid together once the chunk is valid; a gzip chunk is base64 text inflated with DecompressionStream.
  const ROW_SCRIPTS = ':scope>script[type="application/x-canopyx-rows"]', ROW_SLICE = 256, ROW_SLICE_MS = 8;

  // outer is the grid's source (52-grid-row-data.js): reset() makes its next query, a retry, start a new decoding.
  function rowDataSource(grid, outer) {
    const view = grid.view, data = view.rowData, rows = view.rows, ids = new Set();
    checkRowData(data, new Set(view.columns.map(column => column.id)), true);
    const columns = data.columns, chunks = data.chunks, sidecar = data.base !== undefined;
    const scripts = !sidecar && !Array.isArray(chunks) ? grid.host.querySelectorAll(ROW_SCRIPTS) : null;
    const total = Array.isArray(chunks) ? chunks.length : chunks;
    if (scripts && scripts.length !== total) throw new Error("CanopyX: the grid has " + scripts.length + " row data scripts, not " + total + ".");
    const files = [];
    rows.length = 0;
    const read = index => Array.isArray(chunks) ? chunks[index] : sidecar ? files[index] ||= loadSidecar(data.base, view.id, "rows/" + index) : scripts[index].textContent;
    const expand = compactExpander(columns);
    let previous = null, finished = false, supplied = view.rowOrder === "supplied", ordered = supplied || data.ordered === true, legacyOrder = false, advance, progress;
    const retirePrefix = () => {
      // Wire positions are invalid even if a replacement request later times out. Retire them before that request.
      grid.pages.clear(); grid.rowCache.clear(); grid.placeholders.clear(); grid.focused = null;
      if (grid.snapshot && !grid.pendingQuery) grid.setQuery(grid.queryForChange(true), { pageLength: grid.pageLength, allRows: grid.pageAll }).catch(() => {});
      grid.version++; grid.scheduleRender();
    };
    const waitForChunk = () => progress = new Promise(resolve => advance = resolve);
    waitForChunk();
    const done = (async () => {
      const active = () => { if (grid.destroyed) throw new DOMException("Grid was destroyed.", "AbortError"); };
      for (let index = 0; index < total; index++) {
        active();
        let chunk = await read(index);
        active();
        if (sidecar && index + 1 < total) read(index + 1).catch(() => {});
        if (typeof chunk === "string") {
          if (data.encoding) { chunk = await inflateRows(chunk); active(); }
          chunk = JSON.parse(chunk);
        }
        if (!Array.isArray(chunk)) throw new Error("CanopyX: a row data chunk is not an array of rows.");
        // A chunk's rows join only once all of them are valid, so a bad row fails the query that waits for its chunk.
        let started = performance.now();
        const accepted = [];
        for (let from = 0; from < chunk.length && rows.length + accepted.length <= data.count; from += ROW_SLICE) {
          const decoded = validateGridRows(chunk.slice(from, from + ROW_SLICE).map(expand), view.columns, ids, repairGridCell);
          // Identity order puts canonical integer ids first, as numbers. Rows written by an older writer in plain code-unit
          // order are still read: from the first row out of order on, queries wait for every chunk, like unordered rows, and
          // the windows answered before it are drawn again in identity order when decoding finishes.
          if (ordered && !supplied) for (const row of decoded) {
            if (previous !== null && gridIdOrder(previous, row.id) >= 0) {
              if (!(previous < row.id)) throw new Error("CanopyX: row data is not in its declared identity order.");
              ordered = false; legacyOrder = true;
              // setQuery retires page loads; an existing pending query has already done so and must keep its own promise.
              retirePrefix();
              break;
            }
            previous = row.id;
          }
          for (const row of decoded) accepted.push(row);
          if (performance.now() - started > ROW_SLICE_MS) {
            await gridYield(); active();
            started = performance.now();
          }
        }
        for (const row of accepted) rows.push(row);
        chunk = null;
        if (rows.length > data.count) break;
        files[index] = null;
        advance(); waitForChunk();
        await gridYield();
      }
      active();
      if (rows.length !== data.count) throw new Error("CanopyX: row data holds " + rows.length + " rows, not " + data.count + ".");
      // The grid's copies of chunks given in the document are released once all rows are decoded.
      finished = true; ids.clear(); expand.release();
      // A pending query may have expired while the final sidecar loaded. Retry the accepted query with the complete source,
      // dropping error pages too, while preserving a newer user query if one is still pending.
      if (legacyOrder) retirePrefix();
      if (Array.isArray(chunks)) chunks.fill(null);
      scripts?.forEach(script => script.replaceChildren());
      // The first ordered window may already be visible with only a prefix decoded. Refresh once with the complete rows.
      grid.version++; grid.scheduleRender();
    })();
    done.catch(() => outer.reset());
    // Whatever was worked out from the rows decoded so far (bounds of formatting bars and scales) is worked out again.
    done.then(() => { if (!grid.destroyed) { grid.version++; grid.scheduleRender?.(); } }, () => { });
    let complete = null;
    // Saved values invalidate the completed result cache while an active decoder keeps its remaining chunks.
    outer.invalidate = () => { complete = null; };
    const all = async () => { await done; return complete ||= inlineGridSource(view); };
    // Value lists of the column filters and a reporting grid's facets count the complete rows.
    outer.decoded = done;
    if (!Object.hasOwn(grid, "columnFacetItems")) grid.columnFacetItems = async function (...args) { await outer.decoded; return Object.getPrototypeOf(this).columnFacetItems.apply(this, args); };
    if (view.reporting?.facetColumns?.length) outer.facet = async (request, options) => (await all()).facet(request, options);
    return {
      async query(query, options) {
        // Without search, filters or sort the order is the identity order or the supplied one, which ordered rows already have: the first windows
        // need only the chunks that hold them. A reporting grid that totals, groups or pivots reads the complete rows, so it waits for all.
        const reporting = view.reporting, whole = !!reporting && (!!reporting.grouping || !!reporting.aggregates?.length || !!reporting.pivot || !!reporting.pivotable || !!query.groupBy?.length);
        if (ordered && !whole && !view.footers?.length && !view.columns.some(column => column.calculation !== undefined) && !query.search && !query.filters.length && !query.filterGroup && !query.tupleFilters?.length && !query.sort.length) {
          const end = Math.min(data.count, query.offset + query.limit);
          while (rows.length < end && !finished) await Promise.race([progress, done]);
          if (options.signal.aborted) throw new DOMException("Grid cancelled.", "AbortError");
          if (!finished && ordered) return { protocol: PROTOCOL, type: "gridPage", view: view.id, revision: gridInlineRevision(view), offset: query.offset,
            total: data.count, matched: data.count, items: rows.slice(query.offset, end) };
        }
        return (await all()).query(query, options);
      }
    };
  }
