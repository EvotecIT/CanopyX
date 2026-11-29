  // ---------- changes: reason fields and action notices ----------
  Object.assign(ChangeListView.prototype, {
    openActionPanel(state, mode, detail) {
      state.panel = { id: this.idBase + "-action-" + this.uid(), mode, detail, text: "", error: null, invalid: false };
    },
    findActionPanel(panel) {
      return panel && [...this.root.querySelectorAll(".cx-chg-panel")].find(box => box.id === panel.id);
    },
    focusActionPanel(state) { this.findActionPanel(state.panel)?.querySelector("textarea, button")?.focus(); },
    appendActionPanels(container, actions, item) {
      if (!this.actionStates.size) return;
      for (const action of actions) {
        const state = this.actionState(action, item);
        if (state?.panel) container.appendChild(this.actionPanel(state));
      }
    },
    replaceActionPanel(state, previous) {
      const old = this.findActionPanel(previous);
      const control = this.findActionControl(state.action.id, state.item?.id ?? null);
      if (old) {
        if (state.panel) old.replaceWith(this.actionPanel(state)); else old.remove();
      } else if (control && state.panel) {
        const container = state.item ? control.closest(".cx-chg-item") : this.barPanel;
        const actions = state.item ? this.doc.actions : this.doc.toolbar, index = actions.indexOf(state.action);
        const next = [...container.children].find(child => child.classList.contains("cx-chg-detail") ||
          child._state && actions.indexOf(child._state.action) > index);
        container.insertBefore(this.actionPanel(state), next ?? null);
      }
      if (control) this.paintActionControl(control, state);
    },
    panelButton(text, name) {
      const button = h("button", "cx-btn cx-chg-action cx-chg-textaction");
      button.type = "button"; button.dataset.size = "sm"; button.dataset.cxPanelControl = name; setText(button, text);
      return button;
    },
    actionPanel(state) {
      const panel = state.panel, labels = this.labels, box = h("div", "cx-chg-panel"), buttons = h("div", "cx-chg-askbtns");
      box.id = panel.id; box._state = state; box.setAttribute("role", "group"); box.setAttribute("aria-label", state.action.label);
      const cancel = this.panelButton(labels.changeCancel, "cancel");
      const current = () => this.root.contains(box) && state.panel === panel;
      const close = () => {
        if (!current() || state.running) return;
        state.panel = null;
        this.replaceActionPanel(state, panel);
        this.clearActionAnnouncement(this.actionAlert, state);
        this.forgetIdleAction(state);
        this.findActionControl(state.action.id, state.item?.id ?? null)?.focus();
      };
      cancel.addEventListener("click", close);
      box.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        event.preventDefault(); event.stopPropagation(); close();
      });
      if (panel.mode !== "ask") {
        const text = h("p", panel.mode === "note" ? "cx-chg-note" : "cx-chg-askerror");
        if (panel.mode === "note") {
          setText(text, fill(labels.changeUnclaimed, { action: state.action.label }));
          const copy = this.panelButton("", "copy"); copy.append(changeIcon("copy"), document.createTextNode(labels.changeCopyRequest));
          copy.addEventListener("click", () => { if (current()) this.copyText(JSON.stringify(panel.detail, null, 2)); });
          buttons.appendChild(copy);
        } else setText(text, panel.error);
        buttons.appendChild(cancel); box.append(text, buttons);
        return box;
      }

      const id = panel.id + "-reason", field = h("textarea", "cx-textarea cx-chg-reasonbox"), label = h("label", "cx-chg-asklabel"), hint = h("div", "cx-chg-hint");
      field.id = id; field.rows = 2; field.maxLength = 1000; field.value = panel.text; field.dataset.cxPanelControl = "reason";
      label.htmlFor = id; setText(label, labels.changeReason); hint.id = id + "-hint"; setText(hint, fill(labels.changeReasonHint, { action: state.action.label }));
      const error = h("div", "cx-chg-askerror"); error.id = id + "-error";
      const confirm = this.panelButton(state.action.label, "confirm"); confirm.dataset.variant = "primary"; confirm.classList.add("cx-chg-primary");
      const submit = () => {
        if (!current() || this.actionBlocked(state.action, state)) return;
        panel.text = field.value;
        const reason = panel.text.trim();
        if (!reason) {
          panel.error = labels.changeReasonRequired; panel.invalid = true;
          this.paintReasonPanel(box, state); field.focus();
          return;
        }
        this.sendAction(state, reason);
      };
      confirm.addEventListener("click", submit);
      field.addEventListener("input", () => { if (current()) panel.text = field.value; });
      field.addEventListener("keydown", event => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); submit(); }
      });
      buttons.append(confirm, cancel); box.append(label, field, hint, error, buttons);
      this.paintReasonPanel(box, state);
      return box;
    },
    paintReasonPanel(box, state) {
      const field = box.querySelector("textarea"), error = box.querySelector(".cx-chg-askerror"), panel = state.panel;
      field.readOnly = state.waiting;
      field.setAttribute("aria-describedby", field.id + "-hint" + (panel.error ? " " + error.id : ""));
      if (panel.invalid) {
        field.setAttribute("aria-invalid", "true"); error.setAttribute("role", "alert");
      } else {
        field.removeAttribute("aria-invalid"); error.removeAttribute("role");
      }
      setText(error, panel.error || "");
      this.paintActionAvailability(box.querySelector('[data-cx-panel-control="confirm"]'), state.waiting || state.host === "busy", this.actionBlocked(state.action, state));
      this.paintActionAvailability(box.querySelector('[data-cx-panel-control="cancel"]'), false, state.waiting);
    }
  });
