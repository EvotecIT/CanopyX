  // ---------- large rows: the part that answers queries over many rows in slices (docs/large-data.md) ----------
  // Where it cannot be loaded, or has not come within a second, the query runs in one pass (11-grid-inline.js) and gives the same rows in the same order.
  const GRID_LARGE_IMPL = {}, GRID_LARGE = definePart(DataGrid, "large-rows", "large rows", () => ({ GRID_LARGE_IMPL, GRID_CALCULATIONS,
    gridIntegerId, gridIdOrder, gridSortScalar, gridKeyCompare, gridCompare, gridRowTest, gridOrderRows, gridYield }));
  let gridLargeLoad = null, gridLargeMissed = false;
  function gridLargeRows() {
    if (GRID_LARGE_IMPL.passes) return Promise.resolve(GRID_LARGE_IMPL.passes);
    // A failed load is asked for again by the next query.
    const load = gridLargeLoad ||= loadPart(GRID_LARGE).then(() => GRID_LARGE_IMPL.passes, () => gridLargeLoad = null);
    // Only the first load is waited for. Once it was missed, queries go on without the part until it is there.
    if (gridLargeMissed) return Promise.resolve(null);
    return Promise.race([load, new Promise(resolve => setTimeout(resolve, 1000, null))]).then(passes => { gridLargeMissed ||= !passes; return passes; });
  }
