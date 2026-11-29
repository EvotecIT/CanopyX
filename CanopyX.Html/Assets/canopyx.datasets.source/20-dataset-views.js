  function datasetAttach(slot, grid) {
    if (grid.destroyed) throw new DOMException("Grid was destroyed.", "AbortError");
    const entry = datasetRequire(slot), view = grid.view;
    if (entry.kind !== view.source.kind) throw new Error("CanopyX: grid " + view.id + " and dataset " + entry.id + " differ in kind.");
    const kinds = new Map(entry.columns.map(column => [column.id, column.kind]));
    if (kinds.size) for (const column of view.columns) {
      if (!kinds.has(column.id)) throw new Error("CanopyX: column " + column.id + " of grid " + view.id + " is not in dataset " + entry.id + ".");
      if (kinds.get(column.id) !== column.kind) throw new Error("CanopyX: column " + column.id + " of grid " + view.id + " has another kind than in dataset " + entry.id + ".");
    }
    return entry;
  }

  const datasetRevision = entry => "dataset-" + entry.generation;

  function datasetSource(slot, grid) {
    const entry = datasetAttach(slot, grid), view = grid.view;
    let base = null, revision, loading;
    const accept = () => {
      view.rows = entry.rows;
      base = inlineGridSource(view);
      revision = datasetRevision(entry);
      grid.summaryCandidate = null;
    };
    grid.lifetime.signal.addEventListener("abort", () => {
      base = null; view.rows = [];
      grid.liveRowsOf = grid.liveRowMap = grid.liveOrder = null;
    }, { once: true });
    const ready = () => loading ||= datasetLoad(slot, entry).then(() => {
      if (grid.destroyed) throw new DOMException("Grid was destroyed.", "AbortError");
      if (!base) accept();
    }).catch(error => { loading = null; throw error; });
    // An answer that was in flight across a replacement must use the new rows and revision.
    const answer = async run => {
      await ready();
      for (;;) {
        if (grid.destroyed) throw new DOMException("Grid was destroyed.", "AbortError");
        const rows = base, page = await run(rows);
        if (rows === base) return { ...page, revision };
      }
    };
    const source = {
      query: (query, options) => answer(rows => rows.query(query, options)),
      datasetOrder: query => base?.order(query),
      position: (query, row) => base?.position(query, row) ?? -1,
      row: row => entry.index ? entry.index.get(row) ?? null : base?.row(row) ?? null,
      async datasetChanged(delta) {
        if (grid.destroyed) return;
        if (!base) { if (grid.lastFailedQuery) await grid.retry(); return; }
        if (revision === datasetRevision(entry)) return;
        if (delta && grid.acceptedQuery && !grid.pendingQuery && view.rowIdentity !== "ordinal") {
          try { return await datasetLiveView(grid, entry, delta, accept); }
          finally { if (!grid.destroyed && revision !== datasetRevision(entry)) accept(); }
        }
        accept();
        grid.liveRowsOf = grid.liveRowMap = grid.liveOrder = null;
        if (!grid.acceptedQuery && !grid.pendingQuery) return;
        const query = grid.queryForChange(true), queued = query.search !== grid.acceptedQuery?.search;
        await grid.setQuery({ ...query, offset: grid.paged && !queued ? grid.pageOffset : 0, revision: undefined });
      }
    };
    if (grid.source.facet) source.facet = (request, options) => answer(rows => rows.facet(request, options));
    return source;
  }

  async function datasetLiveView(grid, entry, delta, accept) {
    grid.startLive();
    const { result, changed } = delta, projected = grid.liveProjected();
    const order = projected ? null : grid.liveOrderOf();
    accept();
    grid.liveRowMap = entry.index; grid.liveRowsOf = entry.rows;
    grid.liveOrder = order ? grid.liveUpdateOrder(order, entry.index, delta) : null;
    grid.liveOrderSource = grid.source;
    await grid.liveUpdateView(result, changed, projected, datasetRevision(entry));
    grid.liveFinish({ ...result, orderChanged: !!grid.liveOrder?.dirty }, "api");
  }

  function datasetNotify(slot, delta) {
    return Promise.all([...slot.grids].map(async grid => {
      try { await grid.source.datasetChanged?.(delta); }
      catch (error) { if (!grid.destroyed && error?.name !== "AbortError") grid.emit("error", { error }); }
    }));
  }
