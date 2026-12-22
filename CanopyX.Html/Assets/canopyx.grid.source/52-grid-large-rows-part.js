  // ---------- large rows: the part that answers queries over many rows in slices (docs/large-data.md) ----------
  // Where it cannot be loaded, or has not come within a second, the query runs in one pass (11-grid-inline.js) and gives the same rows in the same order.
  const GRID_LARGE_IMPL = {}, GRID_LARGE = definePart(DataGrid, "large-rows", "large rows", () => ({ GRID_LARGE_IMPL, GRID_CALCULATIONS,
    gridIntegerId, gridIdOrder, gridSortScalar, gridKeyCompare, gridCompare, gridRowTest, gridOrderRows, gridYield }));
  let gridLargeLoad = null;
  function gridLargeRows() {
    if (gridLargeLoad) return gridLargeLoad;
    const load = loadPart(GRID_LARGE).then(() => GRID_LARGE_IMPL.passes, () => null);
    // The second passes once: queries after it go on at once without the part, until it arrives.
    load.then(() => { gridLargeLoad = load; });
    return gridLargeLoad = Promise.race([load, new Promise(resolve => setTimeout(resolve, 1000, null))]);
  }
