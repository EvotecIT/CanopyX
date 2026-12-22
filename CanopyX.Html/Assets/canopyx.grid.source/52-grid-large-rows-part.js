  // ---------- large rows: the part that answers queries over many rows in slices (docs/large-data.md) ----------
  // Where it cannot be loaded, the query runs in one pass (11-grid-inline.js) and gives the same rows in the same order.
  const GRID_LARGE_IMPL = {}, GRID_LARGE = definePart(DataGrid, "large-rows", "large rows", () => ({ GRID_LARGE_IMPL, GRID_CALCULATIONS,
    gridIntegerId, gridIdOrder, gridSortScalar, gridKeyCompare, gridCompare, gridRowTest, gridOrderRows, gridYield }));
  let gridLargeLoad = null;
  function gridLargeRows() { return gridLargeLoad ||= loadPart(GRID_LARGE).then(() => GRID_LARGE_IMPL.passes, () => null); }
