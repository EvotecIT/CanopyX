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
    const subset = entry.columns.length > view.columns.length ? new Set(view.columns.map(column => column.id)) : null;
    let base = null, index = null, revision, loading;
    const accept = () => {
      view.rows = entry.rows; index = entry.index;
      base = inlineGridSource(view);
      revision = datasetRevision(entry);
      grid.summaryCandidate = null;
    };
    grid.lifetime.signal.addEventListener("abort", () => {
      base = index = null; view.rows = [];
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
      async query(query, options) {
        const page = await answer(rows => rows.query(query, options));
        // A query still validates and detaches its returned window. A subset view should only receive the cells it declares.
        return subset ? { ...page, items: page.items.map(row => ({ ...row,
          cells: Object.fromEntries(Object.entries(row.cells).filter(([id]) => subset.has(id))) })) } : page;
      },
      datasetOrder: query => base?.order(query),
      position(query, row) {
        const order = grid.liveOrderFor?.(query);
        return order ? order.at.get(row) ?? -1 : base?.position(query, row) ?? -1;
      },
      row: row => index ? index.get(row) ?? null : base?.row(row) ?? null,
      async datasetChanged(delta) {
        if (grid.destroyed) return;
        if (!base) { if (grid.lastFailedQuery) await grid.retry(); return; }
        if (revision === datasetRevision(entry)) return;
        const live = delta && view.rowIdentity !== "ordinal";
        // Upgrading a runtime can leave mounted grids on different prototypes. Install live on the reader's own runtime.
        if (live && !grid.startLive) {
          await grid.loadLive().catch(error => { if (!grid.destroyed) grid.emit("error", { error }); });
        }
        // Let an accepted paging change or the first query finish before replacing its source.
        while (!grid.destroyed && grid.pendingQuery) await grid.waitForQuery();
        if (grid.destroyed) return;
        if (live && grid.startLive && grid.acceptedQuery) {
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
    const projected = grid.liveProjected();
    const order = projected ? null : grid.liveOrderOf();
    accept();
    grid.liveRowMap = entry.index; grid.liveRowsOf = entry.rows;
    grid.liveOrder = order ? grid.liveUpdateOrder(order, entry.index, delta) : null;
    grid.liveOrderSource = grid.source;
    await grid.liveUpdateView(delta, projected, datasetRevision(entry));
    grid.liveFinish({ ...delta.result, orderChanged: !!grid.liveOrder?.dirty, refreshed: delta.moved && grid.view.rowOrder === "supplied" }, "api");
  }

  function datasetNotify(slot, delta) {
    return Promise.all([...slot.grids].map(async grid => {
      try { await grid.source.datasetChanged?.(delta); }
      catch (error) { if (!grid.destroyed && error?.name !== "AbortError") grid.emit("error", { error }); }
    }));
  }
