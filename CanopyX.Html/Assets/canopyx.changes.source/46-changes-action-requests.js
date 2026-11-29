  // ---------- changes: action dispatch and settlement ----------
  function actionRefusal(result, fallback) {
    if (result?.ok !== false) return null;
    return typeof result.message === "string" && result.message.trim() ? result.message : fallback;
  }

  Object.assign(ChangeListView.prototype, {
    actionError(error) {
      if (!this.destroyed) this.host.dispatchEvent(new CustomEvent("canopyx:error", { detail: { error, hook: "onAction" }, bubbles: true }));
    },
    callAction(detail, event) {
      if (typeof this.options.onAction === "function") return this.options.onAction(detail, event);
    },
    notifyAction(detail) {
      const event = new CustomEvent("canopyx:changeAction", { detail, bubbles: true });
      this.host.dispatchEvent(event);
      try { Promise.resolve(this.callAction(detail, event)).catch(error => this.actionError(error)); }
      catch (error) { this.actionError(error); }
    },
    requestAction(state, detail) {
      const event = new CustomEvent("canopyx:changeAction", { detail, bubbles: true, cancelable: true });
      let dispatching = true, settlement;
      Object.defineProperty(detail, "waitUntil", { value: promise => {
        const next = Promise.resolve(promise);
        if (!dispatching || settlement) { next.catch(() => {}); return; }
        settlement = next;
      } });
      this.host.dispatchEvent(event);
      dispatching = false;
      if (settlement) event.preventDefault();
      const eventClaim = event.defaultPrevented;
      let claimed = eventClaim;
      try {
        if (this.actionStates.get(state.key) === state && this.root.isConnected && typeof this.options.onAction === "function") {
          const result = this.callAction(detail, event);
          claimed = true;
          if (eventClaim) Promise.resolve(result).catch(() => {});
          else if (typeof result?.then === "function") settlement = Promise.resolve(result);
        }
      } catch (error) { this.actionError(error); }
      return { claimed, settlement };
    },
    async act(control, event) {
      const action = control._action, item = control._item;
      const existing = this.actionState(action, item);
      if (this.actionBlocked(action, existing)) { event.preventDefault(); return; }
      if (action.copy !== null) {
        const key = action.copy, copied = await this.copyText(item && key === "path" ? item.path : item && key === "previousPath" ? item.previousPath : (item ? item.values : this.doc.values)[key]);
        if (!this.destroyed) this.notifyAction(this.detailOf(action, item, { copied }));
        return;
      }
      if (action.link !== null) { this.notifyAction(this.detailOf(action, item, { href: control._href })); return; }
      if (action.reveal !== "none") { this.reveal(item.id, action.reveal); this.notifyAction(this.detailOf(action, item, { reveal: action.reveal })); return; }
      const state = existing || this.ensureActionState(action, item);
      if (!action.reason) { this.sendAction(state, null); return; }
      if (state.panel?.mode === "ask") { this.focusActionPanel(state); return; }
      const before = new CustomEvent("canopyx:beforeChangeAction", { detail: this.detailOf(action, item, {}), bubbles: true, cancelable: true });
      state.running = true;
      this.host.dispatchEvent(before);
      state.running = false;
      if (this.actionStates.get(state.key) !== state) return;
      const panel = state.panel;
      if (before.defaultPrevented || !this.root.isConnected) {
        state.panel = null; this.replaceActionPanel(state, panel);
        this.clearActionAnnouncement(this.actionAlert, state);
        this.forgetIdleAction(state);
        return;
      }
      this.openActionPanel(state, "ask");
      this.replaceActionPanel(state, panel); this.focusActionPanel(state);
    },
    sendAction(state, reason) {
      if (this.actionStates.get(state.key) !== state || this.actionBlocked(state.action, state)) return;
      const detail = this.detailOf(state.action, state.item, reason === null ? {} : { reason });
      state.running = true;
      this.clearActionAnnouncement(this.actionAlert, state);
      const { claimed, settlement } = this.requestAction(state, detail);
      if (settlement) {
        settlement.then(value => this.finishAction(state, detail, true, value), error => {
          const message = typeof error === "string" ? error : error?.message;
          this.finishAction(state, detail, true, { ok: false, message });
        });
        if (this.actionStates.get(state.key) === state) {
          state.waiting = true;
          if (state.panel && state.panel.mode !== "ask") {
            const panel = state.panel, returnFocus = this.findActionPanel(panel)?.contains(document.activeElement);
            state.panel = null; this.replaceActionPanel(state, panel);
            if (returnFocus) this.findActionControl(state.action.id, state.item?.id ?? null)?.focus();
          } else {
            if (state.panel) { state.panel.error = null; state.panel.invalid = false; }
            this.refreshAction(state);
          }
          this.announceActionBusy(state);
        }
      } else this.finishAction(state, detail, claimed);
    },
    finishAction(state, detail, claimed, result) {
      if (this.actionStates.get(state.key) !== state) return;
      const panel = state.panel, origin = this.findActionPanel(panel), active = document.activeElement;
      const visible = this.actionIsVisible(state), wasWaiting = state.waiting;
      const returnFocus = origin?.contains(active) || active === document.body && (!!origin || !wasWaiting);
      state.running = false; state.waiting = false;
      if (state.host !== "busy") this.clearActionAnnouncement(this.live, state);
      const refusal = actionRefusal(result, fill(this.labels.changeActionFailed, { action: state.action.label }));
      if (!this.root.isConnected) {
        state.panel = null;
      } else if (!claimed) {
        this.openActionPanel(state, "note", detail);
      } else if (refusal) {
        if (state.panel?.mode !== "ask") this.openActionPanel(state, "error");
        state.panel.error = refusal;
      } else {
        state.panel = null;
      }
      // A new or removed panel changes layout. A refusal shown in the existing form only updates its contents.
      if (panel !== state.panel) this.replaceActionPanel(state, panel);
      else this.refreshAction(state);
      if (visible && refusal) this.announceAction(this.actionAlert, state, refusal);
      if (visible && !claimed) this.focusActionPanel(state);
      if (visible && claimed && !refusal && returnFocus) {
        this.findActionControl(state.action.id, state.item?.id ?? null)?.focus();
      }
      this.forgetIdleAction(state);
    }
  });
