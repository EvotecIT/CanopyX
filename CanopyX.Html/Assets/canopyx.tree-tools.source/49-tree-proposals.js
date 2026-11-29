  // Dispatch an immutable proposal under the tree’s accepted navigation and cancellation lifetime.
  TreeGrid.prototype.dispatchTreeProposal = async function (kind, proposal, nodes, revision, options, eligible) {
    const handler = this.opts["on" + kind[0].toUpperCase() + kind.slice(1)];
    if (!handler || this.destroyed || this.interactionClosing || this.initializing || this.restoring || revision !== this.interactionRevision ||
        options && options.signal && options.signal.aborted) return false;
    const versions = nodes.map(w => ({ w, count: w.countRevision || 0, path: this.pathOf(w) }));
    const afterCancellation = this.interactionRevision + (this.pendingInteraction ? 1 : 0);
    this.cancelInteraction();
    if (this.destroyed || this.interactionClosing || this.interactionRevision !== afterCancellation) return false;
    const controller = new AbortController(), operation = { controller, proposal, kind };
    this.pendingInteraction = operation;
    this.interactionRevision++;
    this.interactionPins = new Set(nodes); this.cacheDirty = true;
    // Data replacement cancels this owner explicitly after committing its synchronous transaction.
    const navigation = navigationScope(this, [controller.signal, options && options.signal]);
    const live = () => !navigation.cancelled() && this.pendingInteraction === operation && versions.every(({ w, count, path }) => {
      const current = this.pathOf(w);
      return !w._invalidated && this.keyMap.get(w.key) === w && (w.countRevision || 0) === count &&
        current.length === path.length && current.every((id, index) => id === path[index]);
    });
    const reason = options && options.reason || "api";
    let timer, timedOut = false;
    try {
      const event = new CustomEvent("canopyx:before" + kind, { bubbles: true, cancelable: true, detail: proposal });
      if (!this.host.dispatchEvent(event) || !live() || !eligible() || !live()) return false;
      timer = setTimeout(() => {
        timedOut = true;
        if (this.pendingInteraction === operation) this.cancelInteraction();
        else controller.abort();
      }, this.interactions.timeout);
      const context = Object.freeze({ signal: navigation.signal, reason,
        query: this.queryAware ? this.getQuery() : null, revision: this.datasetRevision == null ? null : this.datasetRevision });
      const accepted = await navigation.wait(handler(proposal, context));
      if (timedOut) throw new Error("CanopyX: interaction timed out after " + this.interactions.timeout + " milliseconds.");
      if (!live()) return false;
      if (typeof accepted !== "boolean") throw new Error("CanopyX: a host interaction hook must return a boolean acceptance result.");
      this.emit(kind, { proposal, accepted, reason });
      return accepted;
    } catch (error) {
      if (timedOut) throw new Error("CanopyX: interaction timed out after " + this.interactions.timeout + " milliseconds.");
      if (navigation.cancelled()) return false;
      throw error;
    } finally {
      clearTimeout(timer);
      if (this.pendingInteraction === operation) {
        this.pendingInteraction = null; this.interactionPins.clear(); this.cacheDirty = true;
        this.scheduleRender();
      }
      navigation.dispose(); controller.abort();
    }
  };
