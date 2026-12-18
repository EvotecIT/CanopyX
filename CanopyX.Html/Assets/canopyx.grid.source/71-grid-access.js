  // ---------- read-only host hooks, clipboard and record details ----------
  // Parts that extend the record drawer register a hook once: every drawer a grid opens runs the hooks in order before its
  // first paint, so each can follow the dialog's cx-drawer-paint events (editing 10, formatting 20, search highlighting 30).
  DataGrid.drawerHooks = [];
  DataGrid.activeDrawers = new Map();
  DataGrid.applyDrawerHooks = (grid, dialog) => {
    const applied = dialog._cxDrawerHooks ||= new Set();
    for (const entry of DataGrid.drawerHooks) if (!applied.has(entry)) {
      applied.add(entry);
      try { entry.hook.call(grid, dialog); } catch (error) { grid.emit("error", { error }); }
    }
  };
  DataGrid.refreshDrawerHooks = (grid, dialog) => {
    if (dialog._cxHooksFrame) return;
    // A newly installed part starts its per-grid state in the following microtasks. Paint after that state is ready.
    dialog._cxHooksFrame = requestAnimationFrame(() => {
      dialog._cxHooksFrame = 0;
      if (grid.destroyed || !dialog.isConnected) return;
      DataGrid.applyDrawerHooks(grid, dialog);
      if (dialog._cxRecord) dialog.dispatchEvent(new CustomEvent("cx-drawer-paint", { detail: { id: dialog._cxRecord.id, index: dialog._cxIndex ?? null } }));
    });
  };
  DataGrid.drawerHook = (order, hook) => {
    DataGrid.drawerHooks.push({ order, hook }); DataGrid.drawerHooks.sort((a, b) => a.order - b.order);
    for (const [dialog, grid] of DataGrid.activeDrawers) DataGrid.refreshDrawerHooks(grid, dialog);
  };
  Object.assign(DataGrid.prototype, {
    // The record drawer (filter editor part) focuses its title through this, with the ring after a key press only.
    focusRing: focusDrawerTitle,
    scrollToRow(index) {
      if (this.destroyed || !this.acceptedQuery || this.pendingQuery || !Number.isInteger(index) ||
          index < (this.cursor ? this.pageOffset : 0) || index >= this.rowCount())
        throw new Error("CanopyX: invalid accepted row position.");
      return this.focusResult(index, false);
    },
    async runGridHook(run, signal, timeout = this.requestTimeoutMs) {
      const controller = new AbortController(); let rejectHook;
      const cancelled = new Promise((resolve, reject) => { rejectHook = reject; });
      const abort = () => { controller.abort(); rejectHook(new DOMException("Grid cancelled.", "AbortError")); };
      this.lifetime.signal.addEventListener("abort", abort, { once: true });
      signal?.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(() => { controller.abort(); const timedOut = new Error("CanopyX: operation timed out."); timedOut.name = "TimeoutError"; rejectHook(timedOut); }, timeout);
      try {
        if (this.destroyed || signal?.aborted) abort();
        return await Promise.race([Promise.resolve().then(() => {
          gridOperationActive(this, controller.signal);
          return run(controller.signal);
        }), cancelled]);
      } finally {
        clearTimeout(timer); controller.abort(); this.lifetime.signal.removeEventListener("abort", abort);
        signal?.removeEventListener("abort", abort);
      }
    },

    openDetails(id) {
      requireIdentifier(id, "detail row ID");
      if (this.destroyed || !this.acceptedQuery || this.pendingQuery)
        throw new Error("CanopyX: details require an accepted query.");
      const row = [...this.rowCache.values()].find(item => item.key === id);
      if (!row) throw new Error("CanopyX: details require a loaded record.");
      if(typeof this.opts.onDetails!=="function"){
        const epoch=this.queryEpoch,returnFocus=document.activeElement;
        // A record panel (sections, tabs, structured values) loads its part with the drawer.
        return Promise.all([loadGridFilterEditor(),this.recordNeeded(row.h)&&loadRecordPanel()]).then(()=>{if(!this.destroyed&&!this.pendingQuery&&epoch===this.queryEpoch)this.openGridDrawer(row.h,row._ri,returnFocus);});
      }
      if (this.detailController) this.detailController.abort();
      const controller = this.detailController = new AbortController(), dataSignal = this.dataLifetime.signal;
      const abort = () => controller.abort(); dataSignal.addEventListener("abort", abort, { once: true });
      const record = gridFreeze(JSON.parse(JSON.stringify(row.h))), query = this.acceptedQuery, returnFocus = document.activeElement;
      return this.runGridHook(signal => this.opts.onDetails({ row: record, query, signal, returnFocus }), controller.signal)
        .finally(() => { dataSignal.removeEventListener("abort", abort); if (this.detailController === controller) this.detailController = null; });
    }
  });
