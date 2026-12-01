  const DATASETS = PAGE.datasets ||= new Map();
  const GRID_DATASETS_IMPL = {}, GRID_DATASETS = definePart(DataGrid, "datasets", "shared datasets",
    () => ({ DATASETS, GRID_DATASETS_IMPL, PROTOCOL, requireIdentifier, validateGridRows, repairGridCell, inlineGridSource, gridRowsAddress, mountedGridPages,
      gridYield, loadPart, GRID_DATA, GRID_DATA_IMPL, GRID_URL_ROWS, GRID_URL_IMPL, GRID_LIVE, GRID_LIVE_IMPL }));
  const gridDatasets = () => loadPart(GRID_DATASETS);
  function gridDatasetSlot(id) {
    return DATASETS.get(id) || DATASETS.set(id, { id, grids: new Set() }).get(id);
  }
  function gridDatasetSource(grid) {
    const slot = gridDatasetSlot(grid.view.source.dataset);
    // Register after construction succeeds, even if the lazy part or first query is still pending.
    Promise.resolve().then(() => {
      if (grid.host.canopyx?.view !== grid.view) return;
      slot.grids.add(grid);
      grid.lifetime.signal.addEventListener("abort", () => slot.grids.delete(grid), { once: true });
    });
    if (grid.view.source.kind === "host") {
      const source = slot.definition?.source;
      if (typeof source?.query !== "function") throw new Error("CanopyX: hosted dataset " + slot.id + " has no source; give it one with CanopyX.defineDataset before the grid mounts.");
      gridDatasets().then(() => { if (!grid.destroyed) GRID_DATASETS_IMPL.attach(slot, grid); }).catch(error => grid.emit("error", { error }));
      return source;
    }
    let loading;
    const read = name => (...args) => (loading ||= gridDatasets().then(() => Object.assign(source, GRID_DATASETS_IMPL.source(slot, grid)))
      .catch(error => { loading = null; throw error; })).then(() => source[name](...args));
    const source = { query: read("query") };
    if (grid.view.reporting?.facetColumns?.length) source.facet = read("facet");
    return source;
  }
  function gridDataset(id) {
    requireIdentifier(id, "dataset ID");
    const slot = gridDatasetSlot(id), run = name => (...args) => gridDatasets().then(() => GRID_DATASETS_IMPL[name](slot, ...args));
    const apply = run("applyTransaction");
    return slot.handle ||= Object.freeze({ id, ready: run("ready"), setRows: run("setRows"), refresh: run("refresh"),
      applyTransaction: async input => apply(structuredClone(input)), remove: run("remove"),
      getRows: () => slot.entry?.rows ?? null, views: () => [...slot.grids].map(grid => grid.host.canopyx) });
  }
  function gridDefineDataset(definition) {
    const handle = gridDataset(definition?.id), slot = DATASETS.get(handle.id);
    if (slot.definition || slot.entry) throw new Error("CanopyX: dataset " + handle.id + " is already defined.");
    if (definition.kind === "host" && typeof definition.source?.query !== "function") throw new Error("CanopyX: a hosted dataset needs a source with a query function.");
    slot.definition = Array.isArray(definition.rows) && definition.owned !== true
      ? { ...definition, rows: structuredClone(definition.rows) } : { ...definition };
    return handle;
  }
