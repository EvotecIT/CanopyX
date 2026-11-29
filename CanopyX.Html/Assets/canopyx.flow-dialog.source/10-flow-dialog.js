  // ---------- the flow-dialog part: dialog and drawer flows (layout.container, docs/flow.md#dialogs-and-drawers) ----------
  // A short task opens from a launch button in the host as a modal <dialog>: centred (dialog) or along the inline end (drawer),
  // full screen on phones. The native dialog keeps focus inside. Closing restores focus to the control that opened it. Escape, Cancel
  // and the close button ask before discarding changed answers: the host hears canopyx:flowLeaving first (cancelable), then
  // the flow asks in place, never with window.confirm.
  const FLOW_PART_LABELS = {
    flowClose: "Close",
    flowDiscardQuestion: "Discard your answers?"
  };
  Object.assign(FLOW_LABELS, FLOW_PART_LABELS);
  const flowRelease = FlowView.prototype.destroy;
  const shadowFlowDialogs = PAGE.shadowFlowDialogs ||= new Set();
  const flowFocusNodeType = Object.getOwnPropertyDescriptor(Node.prototype, "nodeType").get;
  const flowFocusParent = Object.getOwnPropertyDescriptor(Node.prototype, "parentNode").get;
  const flowFocusSlot = Object.getOwnPropertyDescriptor(Element.prototype, "assignedSlot").get;
  const flowMatches = (node, selector) => flowFocusNodeType.call(node) === 1 && Element.prototype.matches.call(node, selector);
  FLOW_HOST.dialog = {
    /** The container a flow opens in (inline, a dialog or a drawer) and the launch button's text. */
    document(doc, model) {
      const raw = doc.layout;
      if (!raw) return;
      model.container = raw.container ?? "inline";
      if (!["inline", "dialog", "drawer"].includes(model.container)) flowFail("the flow layout has an unknown container");
      if (raw.launch !== undefined && model.container === "inline") flowFail("only a dialog or drawer flow has a launch button");
      model.launch = flowString(raw.launch, 80, "The launch label");
    }
  };

  Object.assign(FlowView.prototype, {
    /** Destroying a dialog or drawer flow removes its launch button and dialog too. */
    destroy() {
      shadowFlowDialogs.delete(this.dialog);
      flowRelease.call(this); this.shell?.remove();
    },
    buildContainer() {
      const labels = this.labels, shell = this.shell = h("div", "cx-flow-launcher"), launch = this.launcher = h("button", "cx-flow-btn cx-flow-launch cx-" + this.model.launchTone);
      launch.type = "button"; setText(launch, this.model.launch || this.model.title);
      launch.setAttribute("aria-haspopup", "dialog");
      const dialog = this.dialog = h("dialog", "cx-flow-dialog" + (this.model.container === "drawer" ? " cx-flow-drawer" : ""));
      dialog.setAttribute("aria-labelledby", this.id + "-title");
      const close = h("button", "cx-flow-icon-btn cx-flow-close");
      close.type = "button"; setText(close, "×"); close.setAttribute("aria-label", labels.flowClose);
      this.head.classList.add("cx-flow-head-close"); this.head.appendChild(close);
      const confirm = this.discardBar = h("div", "cx-flow-discard"), question = h("p"), discard = h("button", "cx-flow-btn"), keep = h("button", "cx-flow-btn cx-primary");
      confirm.setAttribute("role", "alertdialog"); confirm.setAttribute("aria-labelledby", this.id + "-discard"); confirm.hidden = true;
      question.id = this.id + "-discard"; setText(question, labels.flowDiscardQuestion);
      discard.type = keep.type = "button"; setText(discard, labels.flowDiscard); setText(keep, labels.flowKeepEditing);
      confirm.append(question, keep, discard);
      this.root.insertBefore(confirm, this.layout);
      dialog.appendChild(this.root);
      // A host that opens the flow itself (api.open) has its own control for it.
      if (!this.model.hideLaunch) shell.append(launch);
      shell.append(dialog);
      this.host.appendChild(shell);
      const signal = this.lifetime.signal;
      launch.addEventListener("click", () => this.open(), { signal });
      close.addEventListener("click", () => this.close(), { signal });
      dialog.addEventListener("close", () => {
        if (dialog.open) return;
        shadowFlowDialogs.delete(dialog);
        this.opener = this.openerDialog = null;
      }, { signal });
      dialog.addEventListener("cancel", event => {
        if (event.target !== dialog) return;
        event.preventDefault();
        this.close();
        // A veto can leave focus on the page. Keep further Escape presses on the dialog's key handler.
        if (dialog.open && dialog.ownerDocument.activeElement === dialog.ownerDocument.body)
          (this.stage.querySelector(".cx-flow-step-title") || this.root).focus({ preventScroll: true });
      }, { signal });
      // Escape asks through the same close, handled as a key: a browser closes a dialog without the cancel event when Escape is
      // pressed again before the reader does anything else, and a drawer around the flow must not take the key. A popover or
      // another dialog open inside the flow handles its own.
      dialog.addEventListener("keydown", event => {
        if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
        const path = event.composedPath();
        if (path.find(node => node.localName === "dialog" && node.open) !== dialog) return;
        const control = path[0];
        if (flowMatches(control, ":is(select:open,input:open)")) {
          // A native picker can pass Escape on to the dialog. Blur closes the picker while keeping its control focused.
          event.preventDefault(); event.stopPropagation();
          control.blur(); control.focus({ preventScroll: true });
          return;
        }
        const inner = path.slice(0, path.indexOf(dialog));
        const ownedPopup = ":popover-open,dialog[open]";
        if (inner.some(node => flowMatches(node, ownedPopup) || flowFocusNodeType.call(node) === 11 && node.querySelector(ownedPopup)) ||
          dialog.querySelector(ownedPopup)) return;
        event.preventDefault(); event.stopPropagation(); this.close();
      }, { signal });
      keep.addEventListener("click", () => { confirm.hidden = true; this.stage.querySelector(".cx-flow-step-title")?.focus(); }, { signal });
      discard.addEventListener("click", () => this.close(true), { signal });
    },

    /** Cancel, quiet beside Back, in a dialog or drawer. */
    cancelButton() {
      if (!this.dialog) return null;
      const cancel = h("button", "cx-flow-btn cx-flow-quiet"); cancel.type = "button"; setText(cancel, this.labels.flowCancel);
      cancel.addEventListener("click", () => this.close());
      return cancel;
    },

    /** Opens a dialog or drawer flow (api.open); false for an inline flow. */
    open(options) {
      if (!this.dialog || this.dialog.open) return !!this.dialog;
      this.discardBar.hidden = true;
      const root = this.host.getRootNode();
      let opener = root.activeElement || this.host.ownerDocument.activeElement;
      while (opener?.shadowRoot?.activeElement) opener = opener.shadowRoot.activeElement;
      let parent = options?.returnFocus || opener;
      while (parent && !(parent.localName === "dialog" && parent.open)) {
        // A form can expose named controls in place of its DOM properties.
        const type = flowFocusNodeType.call(parent);
        parent = (type === 1 && flowFocusSlot.call(parent)) || flowFocusParent.call(parent) || (type === 11 && parent.host);
      }
      this.opener = options?.returnFocus || (this.model.hideLaunch ? opener : this.launcher);
      this.openerDialog = parent;
      // showModal can focus a control before returning, so record the dialog for the overlay's focus listener first.
      if (this.dialog.getRootNode().host) shadowFlowDialogs.add(this.dialog);
      try { this.dialog.showModal(); }
      catch (error) { shadowFlowDialogs.delete(this.dialog); throw error; }
      // The grid parts measure their host: a picker shown for the first time measures now that the dialog has a size.
      this.measure(); this.render();
      (this.stage.querySelector(".cx-flow-step-title") || this.root).focus({ preventScroll: true });
      return true;
    },

    /** Closes a dialog or drawer flow (api.close). Changed answers are kept only by an explicit choice: unless force, the host
     *  may veto through canopyx:flowLeaving and the reader is asked first. A closed flow that had saved starts afresh. */
    close(force) {
      if (!this.dialog?.open) return false;
      if (!force && this.phase === "form" && this.isDirty()) {
        if (!this.emit("flowLeaving", { reason: "close" }, "onLeaving", true)) return false;
        if (this.dialog.querySelector("dialog[open]")) return false;
        this.discardBar.hidden = false;
        this.discardBar.querySelector(".cx-primary").focus();
        return false;
      }
      this.discardBar.hidden = true;
      this.concealFields();
      const opener = this.opener, parent = this.openerDialog;
      this.opener = this.openerDialog = null;
      shadowFlowDialogs.delete(this.dialog);
      this.dialog.close();
      if (force || this.phase !== "form") { this.panel = null; this.reset(); }
      if (!this.dialog.open) {
        if (opener?.isConnected && Element.prototype.checkVisibility.call(opener, { visibilityProperty: true }) && !flowMatches(opener, ":disabled"))
          HTMLElement.prototype.focus.call(opener);
        else if (parent?.isConnected && parent.open) parent.focus();
      }
      return true;
    }
  });
