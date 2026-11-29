  // ---------- changes: action state belongs to a list and an action target ----------
  const changeActionKey = (action, item) => JSON.stringify([action, item]);

  Object.assign(ChangeListView.prototype, {
    actionState(action, item) {
      return this.actionStates.size ? this.actionStates.get(changeActionKey(action.id, item?.id ?? null)) : undefined;
    },
    ensureActionState(action, item) {
      const key = changeActionKey(action.id, item?.id ?? null);
      let state = this.actionStates.get(key);
      if (!state) {
        state = { key, action, item, host: null, running: false, waiting: false, panel: null };
        this.actionStates.set(key, state);
      }
      return state;
    },
    forgetIdleAction(state) {
      if (this.actionStates.get(state.key) === state && !state.host && !state.running && !state.panel) this.actionStates.delete(state.key);
    },
    updateActionStates(next) {
      if (this.doc.id !== next.id) {
        for (const state of this.actionStates.values()) this.retireActionState(state);
        return;
      }
      if (!this.actionStates.size) return;
      const items = new Map(next.items.map(item => [item.id, item]));
      for (const state of this.actionStates.values()) {
        const item = state.item ? items.get(state.item.id) : null;
        const action = (state.item ? next.actions : next.toolbar).find(action => action.id === state.action.id);
        const previous = state.action;
        if (item === undefined || !action || !this.actionOffer(action, item, next) ||
            action.reason !== previous.reason || action.copy !== previous.copy || action.link !== previous.link || action.reveal !== previous.reveal) {
          this.retireActionState(state);
        } else {
          state.action = action; state.item = item;
        }
      }
    },
    retireActionState(state) {
      this.actionStates.delete(state.key);
      this.clearActionAnnouncement(this.live, state);
      this.clearActionAnnouncement(this.actionAlert, state);
    },
    setActionState(actionId, itemId, hostState) {
      if (hostState !== null && hostState !== "busy" && hostState !== "disabled") {
        throw new TypeError("CanopyX: an action state is busy, disabled or null.");
      }
      const item = itemId === null ? null : this.doc.items.find(item => item.id === itemId);
      const action = (itemId === null ? this.doc.toolbar : this.doc.actions).find(action => action.id === actionId);
      if (item === undefined || !action || !this.actionOffer(action, item)) return false;
      const state = hostState ? this.ensureActionState(action, item) : this.actionState(action, item);
      if (!state || state.host === hostState) return true;
      state.host = hostState;
      this.refreshAction(state);
      if (!state.waiting) {
        if (hostState === "busy") this.announceActionBusy(state);
        else this.clearActionAnnouncement(this.live, state);
      }
      this.forgetIdleAction(state);
      return true;
    },
    actionBlocked(action, state) {
      return action.disabled || !!(state?.running || state?.host);
    },
    paintActionControl(control, state) {
      const busy = state?.waiting || state?.host === "busy", disabled = busy || control._action.disabled || state?.host === "disabled";
      this.paintActionAvailability(control, busy, disabled);
      if (control._href) {
        // A link's context menu and modified clicks also need to respect the disabled state.
        if (disabled) {
          control.setAttribute("role", "link"); control.tabIndex = 0; control.removeAttribute("href");
        } else {
          control.href = control._href; control.removeAttribute("role"); control.removeAttribute("tabindex");
        }
      }
      if (control._action.reason) control.setAttribute("aria-expanded", String(state?.panel?.mode === "ask"));
    },
    paintActionAvailability(control, busy, disabled) {
      if (busy) {
        control.setAttribute("aria-busy", "true");
        if (!control._busyCue) {
          const cue = control._busyCue = h("span", "cx-chg-busy-cue");
          cue.setAttribute("aria-hidden", "true"); control.appendChild(cue);
        }
      } else {
        control.removeAttribute("aria-busy");
        control._busyCue?.remove(); control._busyCue = null;
      }
      if (disabled) control.setAttribute("aria-disabled", "true"); else control.removeAttribute("aria-disabled");
    },
    findActionControl(actionId, itemId) {
      const scope = itemId === null ? this.bar : this.findChangeItem(itemId)?.querySelector(":scope > .cx-chg-row");
      return scope && [...scope.querySelectorAll("[data-cx-action]")].find(control => control._action?.id === actionId);
    },
    actionIsVisible(state) {
      return this.root.isConnected && !!this.findActionControl(state.action.id, state.item?.id ?? null)?.getClientRects().length;
    },
    announceActionBusy(state) {
      if (this.actionIsVisible(state)) this.announceAction(this.live, state, fill(this.labels.changeActionBusy, { action: state.action.label }));
    },
    announceAction(region, state, message) {
      clearTimeout(region._actionAnnouncement);
      region._actionState = state;
      if (state && region.textContent === message) {
        // Give assistive technology an empty update before publishing identical text again.
        setText(region, "");
        region._actionAnnouncement = setTimeout(() => {
          if (!this.destroyed && this.actionIsVisible(state)) setText(region, message);
        }, 50);
      } else setText(region, message);
    },
    clearActionAnnouncement(region, state) {
      if (region._actionState === state) this.announceAction(region, null, "");
    },
    refreshAction(state) {
      const control = this.findActionControl(state.action.id, state.item?.id ?? null);
      if (control) this.paintActionControl(control, state);
      const panel = this.findActionPanel(state.panel);
      if (panel && state.panel.mode === "ask") this.paintReasonPanel(panel, state);
    },
    captureActionFocus(active) {
      if (!this.root.contains(active)) return null;
      if (active._action) return { action: active._action.id, item: active._item?.id ?? null };
      const panel = active.closest(".cx-chg-panel");
      if (!panel || !active.dataset.cxPanelControl) return null;
      const field = active.nodeName === "TEXTAREA" ? active : null;
      return { panel: panel._state.panel, control: active.dataset.cxPanelControl,
        selection: field && [field.selectionStart, field.selectionEnd, field.selectionDirection] };
    },
    restoreActionFocus(focus) {
      if (!focus) return false;
      const control = focus.panel
        ? this.findActionPanel(focus.panel)?.querySelector('[data-cx-panel-control="' + focus.control + '"]')
        : this.findActionControl(focus.action, focus.item);
      if (!control) return false;
      control.focus({ preventScroll: true });
      if (focus.selection) control.setSelectionRange(...focus.selection);
      return true;
    }
  });
