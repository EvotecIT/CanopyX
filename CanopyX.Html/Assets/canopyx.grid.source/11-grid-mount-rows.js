  // Raw pages from the built-in source can keep the host's immutable rows. Source responses from anywhere else still
  // cross the normal validation and detachment boundary, including after live updates replace the initial rows.
  const mountedGridRows = new WeakSet(), mountedGridPages = new WeakMap();
  function inlineGridPage(view, query, rows) {
    const page = { protocol: PROTOCOL, type: "gridPage", view: view.id, revision: gridInlineRevision(view), offset: query.offset,
      total: view.rows.length, matched: rows.length, items: rows.slice(query.offset, query.offset + query.limit) };
    if (mountedGridRows.has(view.rows)) mountedGridPages.set(page, view);
    return page;
  }

  function validateMountRows(view, rows, shared) {
    if (shared || view.source.kind !== "inline" || view.rowData !== undefined || view.rows?.length ||
        view.editing !== undefined || view.calculatedColumnsEditable || view.columns.some(column => column.editable || column.calculation !== undefined))
      throw new Error("CanopyX: mount rows need an empty inline grid without editing or calculated columns.");
    validateGridRows(rows, view.columns);
    for (const row of rows) if (!Object.isFrozen(row) || !Object.isFrozen(row.cells))
      throw new Error("CanopyX: mount rows and their cells must be frozen.");
    return rows;
  }
