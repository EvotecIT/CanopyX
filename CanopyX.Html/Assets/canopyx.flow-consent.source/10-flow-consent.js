  // ---------- the flow-consent part: the review page's typed confirmation and acknowledgement (docs/flow.md) ----------
  // A destructive flow asks the reader to type a text (or the answer of a field, such as the domain being removed) and to
  // tick an acknowledgement while its condition holds, before its submit button works. A consent can depend on check results,
  // in which case only the revisions of those results travel in the proposal.
  const FLOW_PART_LABELS = {
    flowConfirmMismatch: "Type {text} exactly to continue.",
    flowAcknowledgeNeeded: "Confirm this before you submit.",
    flowCheckConsentCleared: "Check evidence changed. Review the result and give your consent again.",
    flowCheckConsentNeeded: "Run “{check}” before giving consent."
  };
  Object.assign(FLOW_LABELS, FLOW_PART_LABELS);
  const FLOW_CONSENT_KINDS = ["confirm", "acknowledge"];
  const { begin: flowBegin, submit: flowSubmit } = FlowView.prototype;
  FLOW_HOST.consent = {
    /** The typed confirmation and the acknowledgement sit right above the submit button. */
    confirm: (view, section, step) => view.reviewConsent(section, step),
    read(raw, step) {
      if (raw.confirm !== undefined) {
        flowKeys(raw.confirm, ["label", "text", "field", "dependsOnChecks"], "The confirmation");
        if ((raw.confirm.text === undefined) === (raw.confirm.field === undefined)) flowFail("a confirmation names the text to type or the field that holds it");
        step.confirm = { label: flowString(raw.confirm.label, 200, "The confirmation label", true), text: flowString(raw.confirm.text, 200, "The confirmation text"), field: raw.confirm.field, checks: raw.confirm.dependsOnChecks };
      }
      if (raw.acknowledge !== undefined) {
        flowKeys(raw.acknowledge, ["label", "when", "dependsOnChecks"], "The acknowledgement");
        step.acknowledge = { label: flowString(raw.acknowledge.label, 400, "The acknowledgement label", true), raw: raw.acknowledge.when, checks: raw.acknowledge.dependsOnChecks };
      }
    },
    /** The acknowledgement's condition reads fields of the flow; the confirmation's field is a text or choice field. */
    finish(model) {
      const review = model.steps.at(-1);
      if (review.type !== "review") return;
      model.consentChecks = new Set();
      for (const kind of FLOW_CONSENT_KINDS) {
        const consent = review[kind];
        if (!consent) continue;
        const checks = consent.checks === undefined ? [] : consent.checks;
        if (!Array.isArray(checks) || checks.length > 64 || checks.some(id => !model.checks.has(id)) || new Set(checks).size !== checks.length)
          flowFail("the " + kind + " depends on up to 64 distinct check ids of the flow");
        consent.checks = Object.freeze(checks.slice());
        for (const id of checks) model.consentChecks.add(id);
      }
      if (review.acknowledge?.raw !== undefined) review.acknowledge.when = flowCondition(review.acknowledge.raw, model, { groups: 0, filters: 0 });
      if (review.confirm?.field !== undefined) {
        const field = model.fields.get(review.confirm.field);
        if (!field) flowFail("the confirmation names the unknown field '" + review.confirm.field + "'");
        if (!["text", "select", "choice", "lookup"].includes(field.type)) flowFail("the confirmation reads a text or choice field");
      }
    },
    proposal(view, proposal) {
      const step = view.reviewStep();
      if (!step || !view.stepVisible(step)) return;
      const consent = {};
      for (const kind of FLOW_CONSENT_KINDS) if (view.checkConsentApplies(step, kind)) consent[kind] = { ...view.checkConsentReceipts[kind] };
      if (Object.keys(consent).length) proposal.consent = consent;
    }
  };

  Object.assign(FlowView.prototype, {
    /** A fresh start (and reset) clears the typed confirmation and the acknowledgement. */
    begin(values) {
      this.confirmText = ""; this.acknowledged = false; this.checkConsentReceipts = {};
      flowBegin.call(this, values);
    },
    /** The typed confirmation and the acknowledgement come first: they take focus and say what is missing. */
    async submit() { return !this.busy && this.phase === "form" && this.consentProblem() ? null : flowSubmit.call(this); },
    checkConsentApplies(step, kind) {
      return step[kind]?.checks.length && (kind === "confirm" || flowTest(step.acknowledge.when, id => this.read(id)));
    },

    checkConsent(step, kind) {
      if (!this.checkConsentApplies(step, kind)) return {};
      const receipt = {};
      for (const id of step[kind].checks) {
        const check = this.model.checks.get(id);
        if (!this.checkApplies(check)) continue;
        const state = this.checkState.get(id);
        if (!state?.revision || state.stale || state.running) return { missing: check };
        // Keep a separate slot for the receipt, since a check id can itself be "missing".
        receipt[id] = state.revision;
      }
      return { receipt };
    },

    clearCheckConsent(ids) {
      const step = this.reviewStep();
      if (!step) return false;
      let cleared = false;
      for (const kind of FLOW_CONSENT_KINDS) {
        const receipt = this.checkConsentReceipts?.[kind] || {};
        if (!step[kind]?.checks.some(id => ids.has(id) && (Object.hasOwn(receipt, id) || this.checkApplies(this.model.checks.get(id))))) continue;
        if (kind === "confirm" ? !this.confirmText : !this.acknowledged) continue;
        delete this.checkConsentReceipts[kind];
        if (kind === "confirm") this.confirmText = ""; else this.acknowledged = false;
        const input = this.stage.querySelector("#" + CSS.escape(this.id + (kind === "confirm" ? "-confirm" : "-ack")));
        if (input) { if (kind === "confirm") input.value = ""; else input.checked = false; }
        cleared = true;
      }
      if (cleared) this.announce(this.labels.flowCheckConsentCleared);
      return cleared;
    },

    /** The typed confirmation and the acknowledgement; both are kept while the reader goes back and forth. */
    reviewConsent(section, step) {
      const labels = this.labels, refresh = [];
      if (step.confirm) {
        const box = h("div", "cx-flow-confirm"), label = h("label", "cx-flow-label"), input = h("input", "cx-flow-input"), message = h("p", "cx-flow-error"), target = this.confirmTarget(step);
        input.id = this.id + "-confirm"; label.htmlFor = input.id; setText(label, fill(step.confirm.label, { text: target }));
        input.type = "text"; input.autocomplete = "off"; input.spellcheck = false; input.value = this.confirmText;
        message.id = input.id + "-error"; message.hidden = true;
        input.addEventListener("input", () => {
          this.confirmText = input.value;
          if (this.checkConsentApplies(step, "confirm")) {
            this.checkConsentReceipts.confirm = this.checkConsent(step, "confirm").receipt;
            this.retireSubmissions();
          }
          if (!message.hidden && !this.confirmProblem(step)) { message.hidden = true; input.removeAttribute("aria-invalid"); input.removeAttribute("aria-describedby"); }
        });
        refresh.push(() => setText(label, fill(step.confirm.label, { text: this.confirmTarget(step) })));
        box.append(label, input, message);
        section.appendChild(box);
      }
      if (step.acknowledge) {
        const label = h("label", "cx-flow-switch cx-flow-acknowledge"), box = h("input"), text = h("span"), message = h("p", "cx-flow-error");
        box.type = "checkbox"; box.checked = this.acknowledged; box.id = this.id + "-ack"; setText(text, step.acknowledge.label);
        message.id = box.id + "-error"; message.hidden = true;
        box.addEventListener("change", () => {
          this.acknowledged = box.checked;
          if (this.checkConsentApplies(step, "acknowledge")) {
            const { receipt, missing } = this.checkConsent(step, "acknowledge");
            this.checkConsentReceipts.acknowledge = box.checked ? receipt : undefined;
            if (box.checked && missing) {
              this.acknowledged = box.checked = false;
              this.showConsentProblem(box, fill(labels.flowCheckConsentNeeded, { check: missing.label }));
            }
            this.retireSubmissions();
          }
          if (box.checked) { message.hidden = true; box.removeAttribute("aria-invalid"); box.removeAttribute("aria-describedby"); }
        });
        label.append(box, text);
        refresh.push(() => {
          if (flowTest(step.acknowledge.when, id => this.read(id))) {
            if (label.parentNode !== section) {
              box.checked = this.acknowledged;
              section.append(label, message);
            }
          } else if (label.parentNode === section) {
            if (document.activeElement === box) section._cxHeading?.focus({ preventScroll: true });
            label.remove(); message.remove(); message.hidden = true;
            box.removeAttribute("aria-invalid");
            box.removeAttribute("aria-describedby");
          }
        });
      }
      this.syncReviewConsent = () => refresh.forEach(update => update());
      this.syncReviewConsent();
    },
    confirmTarget(step) { return step.confirm.text ?? String(this.read(step.confirm.field) ?? ""); },
    confirmed(step) { const target = this.confirmTarget(step); return !!target && this.confirmText.trim() === target; },

    checkConsentProblem(step, kind) {
      const { missing, receipt } = this.checkConsent(step, kind);
      if (missing) return fill(this.labels.flowCheckConsentNeeded, { check: missing.label });
      if (receipt && !flowSameValue(receipt, this.checkConsentReceipts[kind])) return this.labels.flowCheckConsentCleared;
      return null;
    },
    confirmProblem(step) {
      if (!step.confirm) return null;
      if (!this.confirmed(step)) return fill(this.labels.flowConfirmMismatch, { text: this.confirmTarget(step) });
      return this.checkConsentProblem(step, "confirm");
    },
    acknowledgeProblem(step) {
      if (!step.acknowledge || !flowTest(step.acknowledge.when, id => this.read(id))) return null;
      const { missing } = this.checkConsent(step, "acknowledge");
      if (missing) return fill(this.labels.flowCheckConsentNeeded, { check: missing.label });
      return this.acknowledged ? this.checkConsentProblem(step, "acknowledge") : this.labels.flowAcknowledgeNeeded;
    },
    showConsentProblem(input, problem) {
      if (!input) return;
      const message = this.stage.querySelector("#" + CSS.escape(input.id + "-error"));
      setText(message, problem); message.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", message.id);
      input.focus();
    },

    /** Before submitting: the confirmation is typed and the acknowledgement given; otherwise they say so and take focus. */
    consentProblem(show = true) {
      const step = this.reviewStep();
      if (!step || !this.stepVisible(step)) return false;
      const confirm = this.confirmProblem(step), acknowledge = this.acknowledgeProblem(step);
      if (!confirm && !acknowledge) return false;
      if (!show) return true;
      if (this.step !== step) this.go(step, "forward").catch(error => this.report(error, "goTo"));
      else this.showConsentProblem(this.stage.querySelector("#" + CSS.escape(this.id + (confirm ? "-confirm" : "-ack"))), confirm || acknowledge);
      return true;
    }
  });
