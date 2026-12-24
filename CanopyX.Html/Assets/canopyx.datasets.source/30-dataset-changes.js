  function datasetRun(entry, task) {
    const next = (entry.chain || Promise.resolve()).catch(() => {}).then(() => {
      entry.lifetime.signal.throwIfAborted();
      return task();
    });
    entry.chain = next;
    const clear = () => { if (entry.chain === next) entry.chain = null; };
    next.then(clear, clear);
    return next;
  }

  function datasetTimer(slot, entry) {
    if (entry.definition.refreshSeconds && !entry.timer)
      entry.timer = setInterval(() => datasetRead(slot, entry, true).catch(() => {}), entry.definition.refreshSeconds * 1000);
  }

  function datasetReplace(slot, entry, rows) {
    entry.rows = rows; entry.index = null; entry.generation++;
    datasetReleasePayload(entry);
    entry.initial?.abort();
    datasetTimer(slot, entry);
    return datasetNotify(slot).then(() => undefined);
  }

  // Reads can overlap, but only the newest answer can replace committed rows. A setRows or a transaction commit supersedes it.
  async function datasetRead(slot, entry, timed) {
    if (timed && (document.hidden || !slot.grids.size || entry.reading)) return;
    const change = ++entry.change, signal = entry.lifetime.signal;
    entry.reading++;
    try {
      const rows = await datasetWait(entry.read(signal), signal);
      if (change === entry.change) await datasetRun(entry, () => {
        if (change === entry.change) return datasetReplace(slot, entry, rows);
      });
    } finally { entry.reading--; }
  }

  function datasetInline(slot) {
    const entry = datasetRequire(slot);
    if (entry.kind === "host") throw new Error("CanopyX: a hosted dataset's rows change at its source; call refresh().");
    return entry;
  }

  Object.assign(GRID_DATASETS_IMPL, {
    source: datasetSource, attach: datasetAttach,
    ready(slot) { return datasetLoad(slot, datasetRequire(slot)); },
    setRows(slot, rows) {
      const entry = datasetInline(slot), owned = validateGridRows(structuredClone(rows), entry.columns);
      entry.change++;
      return datasetRun(entry, () => { entry.change++; return datasetReplace(slot, entry, owned); });
    },
    async refresh(slot) {
      const entry = datasetRequire(slot);
      if (entry.kind === "host") { await Promise.all([...slot.grids].map(grid => grid.host.canopyx?.reload())); return; }
      if (!entry.read) throw new Error("CanopyX: dataset " + slot.id + " carries its rows; replace them with setRows.");
      if (!entry.rows) {
        await datasetLoad(slot, entry);
        return datasetNotify(slot).then(() => undefined);
      }
      return datasetRead(slot, entry, false);
    },
    applyTransaction(slot, input) {
      const entry = datasetInline(slot);
      return datasetRun(entry, async () => {
        await loadPart(GRID_LIVE);
        entry.lifetime.signal.throwIfAborted();
        if (input && Object.keys(input).some(key => !["add", "update", "remove", "order"].includes(key)))
          throw new Error("CanopyX: a dataset transaction is { add, update, remove, order }.");
        const live = GRID_LIVE_IMPL, change = live.transaction(entry, input, true);
        await datasetLoad(slot, entry);
        entry.lifetime.signal.throwIfAborted();
        const before = entry.index || live.indexRows(entry.rows);
        const queue = live.enqueue(new Map(), change), delta = live.rowChanges(before, queue);
        validateGridRows([...delta.patch.values()].filter(Boolean), entry.columns);
        // Active readers can still be serving the prior revision while a query settles.
        const index = entry.index ? new Map(before) : before;
        live.commitRows(index, delta.patch);
        const ordered = live.reordered(index, queue.order);
        if (delta.patch.size || ordered) {
          delta.moved = !!ordered;
          entry.index = ordered || index; entry.rows = [...entry.index.values()]; entry.generation++; entry.change++;
          await datasetNotify(slot, delta);
        }
        return Object.freeze({ ...Object.fromEntries(Object.entries(delta.result).map(([key, ids]) => [key, Object.freeze(ids)])), revision: datasetRevision(entry) });
      });
    },
    remove(slot) {
      if (slot.removed) throw datasetRemoved(slot.id);
      if (slot.grids.size) throw new Error("CanopyX: dataset " + slot.id + " still has mounted views; destroy them before removing it.");
      const entry = slot.entry, element = entry?.element || datasetElement(slot.id);
      if (!entry && !slot.definition && !element) throw new Error("CanopyX: no dataset " + slot.id + " on the page.");
      slot.removed = true;
      DATASETS.delete(slot.id);
      element?.remove();
      slot.entry = slot.definition = null;
      if (entry) {
        clearInterval(entry.timer);
        datasetReleasePayload(entry);
        entry.lifetime.abort(datasetRemoved(slot.id));
        entry.definition = entry.element = entry.rows = entry.index = entry.read = null;
      }
    }
  });
