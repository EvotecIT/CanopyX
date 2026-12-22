  // ---------- the rules of compact row data, for the data part and the print copy (docs/data-protocol.md, "Row data") ----------
  /** Checks a rowData descriptor against the declared column ids; sidecar files are for a grid's own rows only. */
  function checkRowData(data, declared, sidecarAllowed) {
    const columns = data?.columns, chunks = data?.chunks, sidecar = data?.base !== undefined;
    if (!data || data.version !== 1 || !Array.isArray(columns) || !columns.length || new Set(columns).size !== columns.length || columns.some(id => !declared.has(id)) ||
        ![undefined, "gzip"].includes(data.encoding) || ![undefined, true, false].includes(data.ordered) ||
        sidecar && (!sidecarAllowed || typeof data.base !== "string") ||
        !(Array.isArray(chunks) ? !sidecar : Number.isInteger(chunks) && chunks >= 0))
      throw new Error("CanopyX: invalid grid rowData.");
  }

  // Repeated short texts (a domain, a department, a state) share one string instead of one copy per row. A column shares
  // while it has few distinct texts and stops at the limit, so columns of unique values (names, ids) cost no lookups.
  // A compact row is [id, cell, ...] in the order of rowData.columns, or [{ id, tone?, className? }, cell, ...]; trailing
  // empty cells may be left out, and null is an empty cell as in the object form. release() drops the shared texts' index.
  // Rows read for one printout share no texts.
  function compactExpander(columns, once) {
    const shared = once ? [] : columns.map(() => new Map()), share = (value, c) => {
      const seen = shared[c];
      if (!seen || typeof value !== "string" || value.length > 64) return value;
      const known = seen.get(value);
      if (known !== undefined) return known;
      if (seen.size < 1024) seen.set(value, value); else shared[c] = null;
      return value;
    };
    const expand = row => {
      if (!Array.isArray(row) || row.length > columns.length + 1) throw new Error("CanopyX: invalid compact grid row.");
      const key = row[0], cells = {};
      for (let c = 1; c < row.length; c++) {
        if (row[c] === undefined) throw new Error("CanopyX: compact grid cells cannot be undefined; use null for an empty cell.");
        // A column named __proto__ is an own property, as JSON.parse makes it in the object form.
        if (row[c] != null) columns[c - 1] === "__proto__" ? Object.defineProperty(cells, "__proto__", { value: row[c], enumerable: true, writable: true, configurable: true }) : cells[columns[c - 1]] = share(row[c], c - 1);
      }
      if (key === null || typeof key !== "object") return { id: key, cells };
      const record = { id: key.id, cells };
      if (key.tone !== undefined) record.tone = key.tone;
      if (key.className !== undefined) record.className = key.className;
      return record;
    };
    expand.release = () => shared.fill(null);
    return expand;
  }
