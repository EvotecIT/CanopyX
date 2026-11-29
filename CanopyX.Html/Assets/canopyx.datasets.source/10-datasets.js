  const DATASET_KEYS = ["protocol", "type", "id", "kind", "columns", "rows", "rowData", "url", "refreshSeconds", "source", "load", "owned"];
  const DATASET_SLICE = 256, DATASET_SLICE_MS = 8, DATASET_TIMEOUT_MS = 30000;

  /** Checks a dataset document, or a definition from the page's script, which may also carry a hosted dataset's source. */
  function datasetEntry(raw, element) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(key => !DATASET_KEYS.includes(key)) ||
        raw.protocol !== undefined && raw.protocol !== PROTOCOL || raw.type !== undefined && raw.type !== "dataset")
      throw new Error("CanopyX: invalid dataset.");
    requireIdentifier(raw.id, "dataset ID");
    const kind = raw.kind ?? "inline", columns = raw.columns ?? [], ids = new Set();
    if (!["inline", "host"].includes(kind) || !Array.isArray(columns) || kind === "inline" && !columns.length ||
        columns.some(column => !column || typeof column !== "object" || ids.has(column.id) || !["text", "number", "datetime"].includes(column.kind) || !ids.add(column.id)))
      throw new Error("CanopyX: dataset " + raw.id + " needs unique columns with a text, number or datetime kind.");
    columns.forEach(column => requireIdentifier(column.id, "dataset column ID"));
    // A page's dataset element may name a hosted dataset; the page's script gives it its source with defineDataset.
    const carried = ["rows", "rowData", "url", "load"].filter(key => raw[key] !== undefined);
    if (kind === "inline" ? carried.length !== 1 || raw.source !== undefined : carried.length || (element ? raw.source !== undefined : typeof raw.source?.query !== "function"))
      throw new Error("CanopyX: dataset " + raw.id + " needs one of rows, rowData, url or load when inline, or a host source when hosted.");
    if (raw.url !== undefined && !gridRowsAddress(raw.url) || raw.refreshSeconds !== undefined &&
        (raw.url === undefined || !Number.isInteger(raw.refreshSeconds) || raw.refreshSeconds < 5 || raw.refreshSeconds > 86400))
      throw new Error("CanopyX: invalid dataset address or refresh.");
    if (raw.rows !== undefined && !Array.isArray(raw.rows)) throw new Error("CanopyX: dataset rows must be an array.");
    if (raw.load !== undefined && (element || typeof raw.load !== "function") || raw.owned !== undefined &&
        (element || typeof raw.owned !== "boolean" || raw.rows === undefined && raw.load === undefined))
      throw new Error("CanopyX: dataset load must be a function, and owned a Boolean for rows or load.");
    const typed = columns.map(column => ({ id: column.id, kind: column.kind }));
    return { id: raw.id, kind, columns: typed, definition: raw, element, rows: null, index: null,
      generation: 0, change: 0, reading: 0, lifetime: new AbortController(), read: datasetReader(raw, typed) };
  }

  const datasetElement = id => [...document.querySelectorAll("div.cx-dataset[data-cx-dataset]")].find(item => item.dataset.cxDataset === id);

  /** A slot is specific to a definition's lifetime, even when the same id is reused. */
  function datasetRequire(slot) {
    if (slot.removed) throw datasetRemoved(slot.id);
    if (slot.entry) return slot.entry;
    const element = datasetElement(slot.id);
    const config = element?.querySelector(":scope>script.cx-config"), defined = slot.definition;
    let entry;
    if (config) {
      entry = datasetEntry(JSON.parse(config.textContent), element);
      if (entry.id !== slot.id) throw new Error("CanopyX: the dataset element " + slot.id + " holds dataset " + entry.id + ".");
      if (defined && (entry.kind !== "host" || defined.kind !== "host")) throw new Error("CanopyX: dataset " + slot.id + " is defined twice.");
      if (defined && !entry.columns.length) entry.columns = datasetEntry(defined, null).columns;
    } else if (defined) entry = datasetEntry(defined, null);
    else throw new Error("CanopyX: no dataset " + slot.id + " on the page.");
    // Hosted markup may be inspected before the page supplies the query source.
    if (defined || entry.kind !== "host") slot.entry = entry;
    return entry;
  }

  const datasetRemoved = id => new DOMException("CanopyX: dataset " + id + " was removed.", "AbortError");
  function datasetReader({ load, url, owned }, columns) {
    if (load) return async signal => {
      const rows = await load();
      signal.throwIfAborted();
      return validateGridRows(owned ? rows : structuredClone(rows), columns);
    };
    if (url) return async signal => {
      await loadPart(GRID_URL_ROWS);
      signal.throwIfAborted();
      return GRID_URL_IMPL.read(url, columns, DATASET_TIMEOUT_MS, signal);
    };
    return null;
  }

  /** Decodes compact rows completely, validated against the dataset's columns, in slices that yield to the page. */
  async function datasetDecode(data, columns, read, signal) {
    GRID_DATA_IMPL.checkRowData(data, new Set(columns.map(column => column.id)), false);
    const rows = [], ids = new Set(), expand = GRID_DATA_IMPL.compactExpander(data.columns), total = Array.isArray(data.chunks) ? data.chunks.length : data.chunks;
    for (let index = 0; index < total && rows.length <= data.count; index++) {
      signal.throwIfAborted();
      let chunk = await read(index);
      if (typeof chunk === "string") chunk = JSON.parse(data.encoding ? await GRID_DATA_IMPL.inflateRows(chunk) : chunk);
      if (!Array.isArray(chunk)) throw new Error("CanopyX: a row data chunk is not an array of rows.");
      let started = performance.now();
      for (let from = 0; from < chunk.length; from += DATASET_SLICE) {
        for (const row of validateGridRows(chunk.slice(from, from + DATASET_SLICE).map(expand), columns, ids, repairGridCell)) rows.push(row);
        if (performance.now() - started > DATASET_SLICE_MS) { await gridYield(); signal.throwIfAborted(); started = performance.now(); }
      }
    }
    expand.release();
    if (rows.length !== data.count) throw new Error("CanopyX: row data holds " + rows.length + " rows, not " + data.count + ".");
    return rows;
  }

  async function datasetInitialRows(entry, signal) {
    const raw = entry.definition;
    if (raw.rows) return validateGridRows(raw.rows, entry.columns, undefined, repairGridCell);
    if (!raw.rowData) return entry.read(signal);
    await loadPart(GRID_DATA);
    const scripts = entry.element ? [...entry.element.querySelectorAll(':scope>script[type="application/x-canopyx-rows"]')] : [], chunks = raw.rowData.chunks;
    if (!Array.isArray(chunks) && scripts.length !== chunks) throw new Error("CanopyX: dataset " + entry.id + " has " + scripts.length + " row data scripts, not " + chunks + ".");
    return datasetDecode(raw.rowData, entry.columns, index => Array.isArray(chunks) ? chunks[index] : scripts[index].textContent, signal);
  }

  /** Both the registry and the entry may hold the definition. Consume the row payload as soon as it is replaced. */
  function datasetReleasePayload(entry) {
    if (entry.definition.rows || entry.definition.rowData) {
      delete entry.definition.rows; delete entry.definition.rowData;
      entry.element?.querySelectorAll(':scope>script.cx-config, :scope>script[type="application/x-canopyx-rows"]').forEach(script => script.replaceChildren());
    }
  }

  function datasetLoad(slot, entry) {
    if (entry.kind === "host" || entry.rows) return Promise.resolve();
    if (entry.loading) return entry.loading;
    const controller = entry.initial = new AbortController(), signal = controller.signal;
    const stop = () => controller.abort(entry.lifetime.signal.reason);
    entry.lifetime.signal.addEventListener("abort", stop, { once: true });
    const rows = Promise.resolve().then(() => { signal.throwIfAborted(); return datasetInitialRows(entry, signal); });
    return entry.loading = datasetWait(rows, signal).then(rows => {
      if (!signal.aborted) {
        entry.rows = rows; entry.generation++;
        datasetReleasePayload(entry);
        datasetTimer(slot, entry);
      }
    }, error => { if (!entry.rows) throw error; }).finally(() => {
      entry.lifetime.signal.removeEventListener("abort", stop);
      entry.initial = entry.loading = null;
    });
  }

  function datasetWait(read, signal) {
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      read.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    });
  }
