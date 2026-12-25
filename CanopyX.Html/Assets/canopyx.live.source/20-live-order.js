  // ---------- live data: an inline grid's rows and the order its result shows ----------
  // The part keeps the rows by id and the result's order for the accepted query (its shape, the ids in order and their
  // positions). A change merges new rows into that order where the sort puts them and drops rows that stop matching, so
  // membership and counts are always exact. With the stable order (the default) a row whose sort keys change stays where it
  // is and the order is marked changed until the reader re-sorts; without it the row moves to its sorted place at once.
  // Without a sort the source decides: when it sends its rows in another order, the result of a grid that keeps the supplied
  // order follows at once, since nobody chose the old one.
  // Pages of the accepted query are served from this order, so scrolling never mixes it with a freshly sorted one.
  const liveCopy = value => JSON.parse(JSON.stringify(value));
  const liveHasJsonProjection = value => typeof value?.toJSON === "function";
  // Rows the grid takes copy the same way. History points never change, and a host often hands every row the same point
  // objects (one per period), so a point object the rows share stays one frozen point in the copy: 50,000 rows over 30
  // periods keep 30 points rather than 1.5 million. Equal points the host created separately stay separate.
  function liveRowsCopy(rows, shared = new Map()) {
    const copy = liveCopy(rows);
    // A custom serializer can emit different data or reorder the input. Keep its output as written.
    if (liveHasJsonProjection(rows)) return copy;
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index], cells = row?.cells, copied = copy[index]?.cells;
      if (!cells || !copied || liveHasJsonProjection(row) || liveHasJsonProjection(cells)) continue;
      for (const id of Object.keys(cells)) {
        const cell = cells[id], series = cell?.series, target = copied[id]?.series;
        if (!Array.isArray(series) || !Array.isArray(target) || series.length !== target.length ||
            liveHasJsonProjection(cell) || liveHasJsonProjection(series)) continue;
        for (let at = 0; at < series.length; at++) {
          const point = series[at], copiedPoint = target[at];
          if (!point || typeof point !== "object" || !copiedPoint || typeof copiedPoint !== "object" || liveHasJsonProjection(point)) continue;
          const one = shared.get(point);
          if (!one) shared.set(point, copiedPoint);
          else {
            if (!Object.isFrozen(one)) Object.freeze(one);
            target[at] = one;
          }
        }
      }
    }
    return copy;
  }

  function liveColumns(view) { return new Map(view.columns.map(column => [column.id, column])); }

  /** Orders two rows as the query does: its sort keys (with the view's text ordering policies), then the ids or the supplied order. */
  function liveComparer(grid, query) {
    const { view } = grid, columns = liveColumns(view), base = GRID_REPORTING.compare?.(view) || gridCompare;
    const compare = GRID_OPTIONS.hooked && GRID_OPTION_GRIDS.has(view) && GRID_OPTIONS.hooked(view, query.sort, columns) ?
      GRID_OPTIONS.compare(view, query, columns, base) : base;
    const sorts = query.sort.map(sort => [columns.get(sort.column), sort.direction]);
    const at = view.rowOrder === "supplied" ? new Map(view.rows.map((row, index) => [row.id, index])) : null;
    return (a, b) => {
      for (const [column, direction] of sorts) { const result = compare(a, b, column, direction); if (result) return result; }
      return at ? at.get(a.id) - at.get(b.id) : gridIdOrder(a.id, b.id);
    };
  }

  /** Whether one row matches the query's search and filters. */
  function liveMatcher(grid, query) {
    const { view } = grid;
    return gridRowTest(view, query, liveColumns(view), GRID_OPTIONS.matcher?.(view));
  }

  function liveRowIndex(rows) {
    const index = new Map();
    for (const row of rows) index.set(row.id, row);
    return index;
  }

  function liveIndexOrder(order) { order.at = new Map(); order.ids.forEach((id, index) => order.at.set(id, index)); return order; }

  Object.assign(DataGrid.prototype, {
    /** The inline rows by id, rebuilt when another feature replaced the rows array. */
    liveRows() {
      if (this.liveRowsOf !== this.view.rows) {
        this.liveRowMap = liveRowIndex(this.view.rows);
        this.liveRowsOf = this.view.rows;
      }
      return this.liveRowMap;
    },
    /** The order of the accepted query's result, computed from the rows when the query's shape changed. */
    liveOrderOf() {
      const query = this.resultQuery(this.acceptedQuery), shape = gridResultShape(query);
      if (this.liveOrder?.shape !== shape || this.liveOrderSource !== this.source) {
        // Groups can follow an aggregate or a date's buckets, which only their own order knows.
        const rows = query.groupBy?.length && GRID_OPTIONS.groupRows?.(this.view, query) || this.source.datasetOrder?.(query) || gridQueryRows(this.view, query, liveColumns(this.view), GRID_REPORTING.compare?.(this.view) || gridCompare);
        this.liveOrder = liveIndexOrder({ shape, ids: rows.map(row => row.id), dirty: false }); this.liveOrderSource = this.source;
      }
      return this.liveOrder;
    },
    liveOrderFor(query) {
      const order = this.liveOrder;
      return order && this.liveOrderSource === this.source && gridResultShape(query) === order.shape &&
        (query.revision === undefined || query.revision === this.snapshot?.revision) ? order : null;
    },
    liveApplyRows(queue, ordered) {
      const rows = this.liveRows(), order = ordered ? this.liveOrderOf() : null;
      const delta = liveRowChanges(rows, queue, row => GRID_CALCULATIONS.apply?.(this.view, [row]));
      liveCommitRows(rows, delta.patch);
      const next = this.view.rowOrder === "supplied" ? liveReordered(rows, queue.order) : null;
      delta.moved = !!next;
      if (!delta.patch.size && !next) return delta;
      if (next) this.liveRowMap = next;
      // The order of rows that tie can be their place among the new rows, so those are in place first.
      this.view.rows = this.liveRowsOf = [...this.liveRowMap.values()];
      this.liveOrder = order ? this.liveUpdateOrder(order, this.liveRowMap, delta) : null;
      return delta;
    },
    /** Keeps surviving records in place or reorders them according to the view's live options. */
    liveUpdateOrder(order, rows, { result, changed, moved }) {
      const query = this.resultQuery(this.acceptedQuery), stable = this.liveOpts.stableOrder;
      const matches = liveMatcher(this, query), compare = liveComparer(this, query);
      const leave = new Set(result.removed.filter(id => order.at.has(id))), enter = [], kept = [];
      for (const id of changed.keys()) {
        const after = rows.get(id), was = order.at.has(id), now = matches(after);
        if (was && !now) leave.add(id);
        else if (!was && now) enter.push(after);
        else if (was && now) { if (stable) kept.push(id); else { leave.add(id); enter.push(after); } }
      }
      // A kept row is out of order when it no longer sorts between its neighbours (rows leaving the result do not count).
      let dirty = order.dirty;
      const neighbour = (index, step) => { for (let at = index + step; at >= 0 && at < order.ids.length; at += step) if (!leave.has(order.ids[at])) return rows.get(order.ids[at]); return null; };
      for (const id of kept) {
        if (dirty) break;
        const index = order.at.get(id), row = rows.get(id), previous = neighbour(index, -1), next = neighbour(index, 1);
        dirty = !!(previous && compare(previous, row) > 0 || next && compare(row, next) > 0);
      }
      let ids = leave.size ? order.ids.filter(id => !leave.has(id)) : order.ids;
      if (enter.length) {
        enter.sort(compare);
        const merged = [];
        let i = 0, j = 0;
        while (i < ids.length && j < enter.length) merged.push(compare(rows.get(ids[i]), enter[j]) <= 0 ? ids[i++] : enter[j++].id);
        while (i < ids.length) merged.push(ids[i++]);
        while (j < enter.length) merged.push(enter[j++].id);
        ids = merged;
      }
      if (moved && this.view.rowOrder === "supplied" && (!stable || !query.sort.length)) {
        if (query.sort.length) ids = ids.map(id => rows.get(id)).sort(compare).map(row => row.id);
        else { const shown = new Set(ids); ids = [...rows.keys()].filter(id => shown.has(id)); dirty = false; }
      } else if (moved) {
        // A kept sort shows another order after a re-sort only where rows that tie changed places.
        dirty = ids.some((id, index) => index > 0 && compare(rows.get(ids[index - 1]), rows.get(id)) > 0);
      }
      const next = { ...order, ids, dirty: stable && dirty };
      return ids === order.ids ? next : liveIndexOrder(next);
    }
  });

  /** Prepares a keyed change without altering the rows. The owner can validate the complete patch before committing it. */
  function liveRowChanges(rows, queue, prepare) {
    const result = { added: [], updated: [], removed: [], missing: [] }, changed = new Map(), patch = new Map();
    for (const change of queue.values()) {
      const before = rows.get(change.id);
      if (change.kind === "remove") {
        if (before) { result.removed.push(change.id); patch.set(change.id, null); }
        else result.missing.push(change.id);
        continue;
      }
      if (change.kind === "update" && !before) { result.missing.push(change.id); continue; }
      const after = change.kind === "add" ? change.row : liveMerged(before, change.row);
      prepare?.(after);
      if (before && liveSameRow(before, after)) continue;
      patch.set(change.id, after);
      (before ? result.updated : result.added).push(change.id);
      changed.set(change.id, liveChangedColumns(before, after));
    }
    return { result, changed, patch };
  }

  function liveCommitRows(rows, patch) {
    for (const [id, row] of patch) if (row) rows.set(id, row); else rows.delete(id);
  }

  /** The rows by id with those the order names first, or null when they already follow it. */
  function liveReordered(rows, order) {
    if (!order) return null;
    const next = new Map();
    for (const id of order) if (rows.has(id)) next.set(id, rows.get(id));
    for (const [id, row] of rows) if (!next.has(id)) next.set(id, row);
    const before = rows.keys();
    for (const id of next.keys()) if (before.next().value !== id) return next;
    return null;
  }

  Object.assign(GRID_LIVE_IMPL, { transaction: liveTransaction, enqueue: liveEnqueue, indexRows: liveRowIndex, rowChanges: liveRowChanges, commitRows: liveCommitRows, reordered: liveReordered });

  /** A row with an update merged in: cells by column (null clears one), and tone, className, fields and detail replaced. */
  function liveMerged(before, change) {
    const after = { ...before, cells: { ...before.cells } };
    // A clearing null stays explicit in the row object hosts receive, including required nullable typed cells.
    Object.assign(after.cells, change.cells || {});
    for (const name of ["tone", "className", "fields", "detail"]) if (change[name] !== undefined) { if (change[name] === null) delete after[name]; else after[name] = change[name]; }
    return after;
  }

  // Pages of the accepted query come from the kept order, so they agree with what the grid shows.
  const LIVE_REQUEST = DataGrid.prototype.requestPage;
  DataGrid.prototype.requestPage = function (query, signal) {
    // Another feature that replaced the inline source (a saved edit) changed rows the order was made from.
    if (this.liveOrder && this.liveOrderSource !== this.source) this.liveOrder = null;
    const order = this.liveOrderFor(query);
    if (!order || !this.liveInline()) return LIVE_REQUEST.call(this, query, signal);
    const rows = this.liveRows(), items = order.ids.slice(query.offset, query.offset + query.limit).map(id => rows.get(id));
    return Promise.resolve({ protocol: PROTOCOL, type: "gridPage", view: this.view.id, revision: this.snapshot.revision,
      offset: query.offset, total: rows.size, matched: order.ids.length, items });
  };
