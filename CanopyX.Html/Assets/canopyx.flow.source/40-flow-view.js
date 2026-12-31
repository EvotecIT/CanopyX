  // ---------- flow: the view, its answers and visibility ----------
  // Answers live in one map by field id, hidden ones included, so going back never loses them; visible() decides what counts.
  // Secret values live only in their inputs and in a closure map the submit accessor reads once (docs/flow.md#secrets).
  PAGE.flowSequence ??= 0;
  const flowCopy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  function flowSameValue(left, right) {
    if (left === right || left == null && right == null) return true;
    if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length && left.every((item, index) => flowSameValue(item, right[index]));
    if (!flowIs(left) || !flowIs(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && flowSameValue(left[key], right[key]));
  }
  const FLOW_HOOKS = ["validateStep", "validateFlow", "submit"], FLOW_CALLBACKS = ["onReady", "onStepChange", "onValueChange", "onSubmit", "onSubmitted", "onReload"];

  class FlowView {
    constructor(host, options, editors) {
      const hooks = options.hooks ?? {};
      // The hooks and options of host-connected flows are checked by the flow-host part (hostState).
      if (!flowIs(hooks) || FLOW_HOOKS.some(name => hooks[name] != null && typeof hooks[name] !== "function") || hooks.validators != null && !flowIs(hooks.validators) ||
          FLOW_CALLBACKS.some(name => options[name] != null && typeof options[name] !== "function") || options.editors != null && !flowIs(options.editors) ||
          options.values != null && !flowIs(options.values) ||
          options.timeout != null && !(Number.isInteger(options.timeout) && options.timeout >= 100 && options.timeout <= 600000)) flowFail("invalid flow options");
      this.host = host; this.options = options; this.timeout = options.timeout ?? 30000;
      this.model = flowRead(options.flow);
      // An endpoint (CanopyX.AspNetCore's MapCanopyFlow) answers the hooks the host leaves out (the flow-endpoint part).
      this.hooks = this.model.endpoint ? flowHost("endpoint").hooks(this.model, hooks, options.headers || {}) : hooks;
      this.labels = flowLabels(this.model.labels, options.labels);
      this.editors = Object.assign({}, editors, options.editors);
      this.id = "cx-flow-" + ++PAGE.flowSequence;
      this.lang = host.closest("[lang]")?.lang || document.documentElement.lang || "";
      this.lifetime = new AbortController();
      this.fields = new Map(); this.sections = new Map(); this.visibility = new Map();
      this.secrets = new Map(); this.cleared = new Set(); this.errors = new Map(); this.hostErrors = new Map(); this.hostCells = new Map(); this.hostTokens = new Map(); this.hostStepErrors = new Map(); this.stepErrors = new Map(); this.completed = new Set(); this.untouched = new Set();
      this.banner = null; this.phase = "form"; this.returnToReview = false; this.generation = 0; this.answerRevision = 0;
      this.hostState?.();
      try { this.begin(options.values); this.build(); }
      catch (error) { this.destroy(); throw error; }
    }

    /** Releases a complete or partially constructed view. */
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.retireProposal(); this.retireOperation(); this.lifetime.abort(); this.resize?.disconnect();
      for (const fv of this.fields.values()) fv.destroy();
      this.releaseHostWork?.();
      this.progressTextSafe = undefined; this.secrets.clear(); this.recordSecretRows?.clear(); this.root?.remove(); this.host.removeAttribute("data-cx-ready");
    }

    /** The starting answers: initial values in edit mode, else defaults, then the host's values. */
    begin(values) {
      const model = this.model;
      this.values = new Map();
      this.recordSecretRows = new Map();
      this.progressTextSafe = undefined;
      for (const field of model.fields.values()) {
        if (field.type === "secret") continue;
        const initial = model.initial && field.type !== "file" ? Object.hasOwn(model.initial, field.id) ? model.initial[field.id] : null : field.start;
        this.values.set(field.id, flowCopy(initial));
        const original = model.recordOriginals?.get(field.id);
        if (original) this.recordSecretRows.set(field.id, model.initial ? original : FLOW_HOST.records.rowState(field.columns, initial ?? [], false));
      }
      for (const [id, value] of Object.entries(values || {})) this.assign(id, value);
      this.startRecordSecretRows = new Map(this.recordSecretRows);
      this.startValues = new Map([...this.values].map(([id, value]) => [id, flowCopy(value)]));
      this.secrets.clear(); this.cleared.clear(); this.errors.clear(); this.hostErrors.clear(); this.hostCells.clear(); this.hostTokens.clear(); this.hostStepErrors.clear(); this.stepErrors.clear(); this.showAll = undefined; this.reviewStale = true; this.completed.clear(); this.untouched.clear(); this.visibility.clear();
      this.banner = null; this.returnToReview = false;
      this.step = this.hub || this.visibleSteps()[0];
      this.held = new Map();
      if (model.initial) for (const field of model.fields.values()) {
        const initial = this.initialOf(field);
        if (initial == null || field.type === "secret") continue;
        const problem = this.valueProblem(field, initial);
        if (problem) this.held.set(field.id, problem);
      }
      // Edit steps whose fields pass their own checks or keep their saved values count as complete. An edit flow without any
      // saved value, stored secret or revision edits settings nobody saved yet, so its steps start open as in create mode.
      if (this.hasSaved()) for (const step of this.visibleSteps()) if (step.asks && this.stepFields(step).every(field => !this.problemNow(field))) {
        this.completed.add(step.id);
        // Nothing was saved on it, so it lets the reader pass but doesn't say it was done.
        if (!this.stepFields(step).some(field => model.stored.has(field.id) || !flowEmpty(this.initialOf(field)))) this.untouched.add(step.id);
      }
      this.unsaved = new Set(this.untouched);
    }

    hasSaved() {
      const { initial, stored, baseline } = this.model;
      return !!initial && (stored.size > 0 || baseline !== null || Object.values(initial).some(value => !flowEmpty(value)));
    }

    /** Whether a field takes a value: one that fits it, or its held stored value unchanged. */
    takes(field, value) { return flowFits(field, value) || field.held && flowSameValue(value, this.initialOf(field)); }

    assign(id, value, recordRows) {
      const field = this.model.fields.get(id);
      if (!field || field.type === "secret" || !this.takes(field, value)) flowFail("no field '" + id + "' takes that value");
      const changed = !flowSameValue(this.values.get(id), value) ||
        recordRows !== undefined && !flowSameValue(recordRows, this.recordSecretRows.get(id));
      if (changed || this.fields.get(id)?.pending) {
        this.answersChanged(); this.forgetHost(field);
        if (changed && this.recordSecretRows.has(id)) this.recordSecretRows.set(id, recordRows ?? FLOW_HOST.records.rowState(field.columns, value ?? [], false));
      }
      this.values.set(id, flowCopy(value));
      return changed;
    }

    keeps(field) { return field.type === "secret" && this.model.stored.has(field.id) && field.keepWhenBlank !== false; }
    /** Whether the reader may clear a stored secret instead of keeping it. */
    clears(field) { return field.clearable === true && this.keeps(field); }

    /** Clears a stored secret, or keeps it again; the submission says "clear" and the host removes it. */
    clearSecret(field, cleared) {
      if (!this.clears(field) || this.cleared.has(field.id) === cleared) return;
      // A cleared secret has no value left to check, so a message about the value typed before goes with it.
      if (cleared) { this.cleared.add(field.id); this.secrets.delete(field.id); this.setError(field, null); } else this.cleared.delete(field.id);
      this.answersChanged(); this.forgetHost(field);
      this.emit("flowValueChanged", { field: field.id, source: "edit", state: this.secretState(field) }, "onValueChange");
      this.refreshVisibility();
    }

    /** What a submission would say about a secret: set, clear, keep, or null for none. */
    secretState(field) {
      return this.secrets.has(field.id) ? "set" : this.cleared.has(field.id) ? "clear" : this.keeps(field) ? "keep" : null;
    }
    heldProblem(field, value) {
      const problem = this.held.get(field.id);
      return problem && flowSameValue(value, this.initialOf(field)) ? problem : null;
    }

    // ---------- visibility ----------
    read(id) { const field = this.model.fields.get(id); return field && this.visible(field) ? this.values.get(id) ?? null : null; }
    stepVisible(step) { return flowTest(step.when, id => this.read(id)); }
    visible(field) {
      if (this.visibility.has(field.id)) return this.visibility.get(field.id);
      const shown = this.stepVisible(field.step) && (!field.section || flowTest(field.section.when, id => this.read(id))) && flowTest(field.when, id => this.read(id));
      this.visibility.set(field.id, shown);
      return shown;
    }
    visibleSteps() { return this.model.steps.filter(step => this.stepVisible(step)); }
    stepFields(step) { return step.blocks.flatMap(block => block.fields).filter(field => this.visible(field)); }
    reviewStep() { const last = this.model.steps[this.model.steps.length - 1]; return last.type === "review" ? last : null; }

    /** The visible answers, never secrets. */
    getValues() {
      const values = {};
      for (const field of this.model.fields.values()) if (field.type !== "secret" && this.visible(field)) values[field.id] = flowCopy(this.values.get(field.id) ?? null);
      return values;
    }

    // ---------- answers changing ----------
    /** Advances answer ownership and releases proposals that no longer describe the form. */
    answersChanged() { this.answerRevision++; this.retireProposal(); this.retireOperation(); }

    /** Owns busy state and asynchronous waits for one navigation or submission operation. */
    beginOperation(submitting = false) {
      let cancel;
      const cancelled = new Promise(resolve => cancel = resolve);
      const abort = new AbortController();
      const generation = this.generation, revision = this.answerRevision, ticket = { submitting, cancel: () => { abort.abort(); cancel(); }, signal: abort.signal };
      ticket.current = () => !this.destroyed && generation === this.generation && revision === this.answerRevision && this.operation === ticket;
      ticket.wait = work => Promise.race([work, cancelled]);
      this.operation = ticket; this.busy = true;
      return ticket;
    }

    /** Retires only the active operation, closing its accessor and releasing its waits and busy state. */
    retireOperation(render = true) {
      const ticket = this.operation;
      if (!ticket) return;
      this.operation = null; ticket.close?.(); this.busy = false; ticket.cancel();
      if (render && !this.destroyed && this.phase === "form" && this.actions) this.renderActions();
    }

    /** Reads a field's input after the reader changed it, updates visibility and tells the host. */
    changed(field, source) {
      const fv = this.fields.get(field.id);
      if (!fv || this.destroyed || field.readOnly || fv.holds || source === "blur" && fv.justUnlocked) return;
      fv.justUnlocked = false;
      const result = fv.read();
      if (fv.pending !== (result.error || null)) this.answersChanged();
      fv.pending = result.error || null;
      if (result.error) this.completed.delete(field.step.id);
      if (field.type === "secret") {
        const before = this.secrets.get(field.id) ?? null;
        if (result.value) this.secrets.set(field.id, result.value); else this.secrets.delete(field.id);
        // A host's message about a field stands until the reader changes that field.
        if (before !== (result.value || null)) { this.answersChanged(); this.forgetHost(field); this.emit("flowValueChanged", { field: field.id, source: "edit", state: this.secretState(field) }, "onValueChange"); }
      } else if (!result.error) {
        const previous = this.values.get(field.id) ?? null;
        const state = fv.instance.getRecordState?.();
        const recordChanged = state !== undefined && !flowSameValue(state, this.recordSecretRows.get(field.id));
        if (!flowSameValue(previous, result.value) || recordChanged) {
          if (recordChanged) this.recordSecretRows.set(field.id, state);
          this.answersChanged();
          this.values.set(field.id, result.value);
          this.forgetHost(field);
          this.emit("flowValueChanged", { field: field.id, value: flowCopy(result.value), previous: flowCopy(previous), source: "edit" }, "onValueChange");
        }
      }
      // Leaving the field checks it once (the caller); while typing, a field already showing a problem is checked again.
      if (source !== "blur" && this.errors.has(field.id)) this.checkField(field);
      this.refreshVisibility();
    }

    /** A host's messages about a field and its step stand until the reader changes an answer there. */
    forgetHost(field) {
      this.completed.delete(field.step.id);
      // Visibility dependencies can expose required answers in other, already completed steps, including through chains.
      const affected = new Set([field.id]);
      let changed;
      do {
        changed = false;
        for (const other of this.model.fields.values()) if (!affected.has(other.id) && [...other.refs].some(id => affected.has(id))) {
          affected.add(other.id); this.completed.delete(other.step.id); changed = true;
        }
      } while (changed);
      if (this.hostStepErrors.delete(field.step.id)) { const summary = this.sections.get(field.step.id)?._cxSummary; if (summary) summary.hidden = true; }
      this.hostErrors.delete(field.id); this.reviewStale = true;
    }

    /** Shows and hides fields, sections and steps after an answer changed. */
    refreshVisibility() {
      this.visibility.clear();
      for (const fv of this.fields.values()) {
        const hidden = !this.visible(fv.field), focused = hidden && fv.ownsFocus(fv.element.getRootNode().activeElement);
        if (hidden && !fv.element.hidden) fv.instance?.conceal?.();
        fv.element.hidden = hidden;
        if (focused) this.stage.firstChild?._cxHeading?.focus({ preventScroll: true });
      }
      for (const [stepId, section] of this.sections) for (const block of section._cxBlocks || []) block.element.hidden = !block.fields.some(field => this.visible(field));
      // Host sections and host options follow (the flow-options part).
      this.prepareVisible?.();
      // The rail (and an automatic orientation) follows the steps an answer shows or hides.
      if (!this.root) return;
      if (this.visibleSteps().map(step => step.id).join() !== this.railKey) { this.railTooWide = false; this.render(); }
      else this.renderRail();
    }

    /** Sets answers as a host change: the inputs show them and the host hears flowValueChanged with source "api". */
    setValues(partial, records) {
      if (!flowIs(partial)) flowFail("setValues takes an object of field values");
      for (const [id, value] of Object.entries(partial)) {
        const previous = this.values.get(id) ?? null;
        const changed = this.assign(id, value, records?.get(id));
        this.fields.get(id)?.mount(flowCopy(value));
        this.errors.delete(id); this.hostErrors.delete(id); this.fields.get(id)?.message(null);
        if (changed) this.emit("flowValueChanged", { field: id, value: flowCopy(value), previous: flowCopy(previous), source: "api" }, "onValueChange");
      }
      this.refreshVisibility();
      this.refreshReview();
    }

    /** Rebuilds an open review page once after host calls; a call made while its checks run is part of them. */
    refreshReview() {
      if (this.step.type !== "review" || this.phase !== "form") return;
      this.syncReviewConsent?.();
      this.reviewCheckRows?.();
      if (this.reviewChecking || this.reviewQueued) return;
      this.reviewQueued = true;
      queueMicrotask(() => { this.reviewQueued = false; if (this.destroyed || this.step.type !== "review") return; this.reviewStale = true; this.render(); this.stage.querySelector(".cx-flow-step-title")?.focus({ preventScroll: true }); });
    }

    recordRowsChanged(field) { return !flowSameValue(this.recordSecretRows.get(field), this.startRecordSecretRows.get(field)); }
    isDirty() { return this.secrets.size > 0 || this.cleared.size > 0 || [...this.recordSecretRows.keys()].some(id => this.recordRowsChanged(id)) || [...this.values].some(([id, value]) => !flowSameValue(value, this.startValues.get(id))); }
    getStep() { return this.step.id; }
    getState() { return { step: this.step.id, values: Object.fromEntries([...this.values].map(([id, value]) => [id, flowCopy(value)])), completed: this.finishedSteps() }; }
    // Steps the reader passed or that hold saved answers, without those only the start lets them pass.
    finishedSteps() { return [...this.completed].filter(id => !this.untouched.has(id)); }
    setState(state) {
      if (!flowIs(state) || state.values != null && !flowIs(state.values) || state.completed != null && !Array.isArray(state.completed)) flowFail("setState takes a flow state");
      for (const [id, value] of Object.entries(state.values || {})) {
        this.assign(id, value); this.fields.get(id)?.mount(flowCopy(value));
        this.errors.delete(id); this.hostErrors.delete(id); this.fields.get(id)?.message(null);
      }
      this.completed = new Set((state.completed || []).filter(id => this.model.steps.some(step => step.id === id)));
      this.untouched = new Set(this.model.steps.filter(step => this.unsaved.has(step.id) && !this.completed.has(step.id) && this.stepFields(step).every(field => !this.problemNow(field))).map(step => step.id));
      for (const id of this.untouched) this.completed.add(id);
      this.refreshVisibility();
      const target = this.hub && state.step === this.hub.id ? this.hub : this.model.steps.find(step => step.id === state.step);
      return this.go(target && this.stepVisible(target) ? target : this.hub || this.visibleSteps()[0], "jump", true);
    }
    reset() {
      this.generation++; this.answersChanged(); this.busy = false;
      this.checks?.clear(); this.reviewTicket = null; this.reviewChecking = false;
      for (const fv of this.fields.values()) fv.destroy();
      this.fields.clear(); this.sections.clear();
      this.releaseHostWork?.();
      this.begin(this.options.values);
      this.phase = "form";
      this.render();
      return true;
    }

    // ---------- events and hooks ----------
    /** Dispatches canopyx:<name> on the host and calls the matching callback; false when a cancelable event was cancelled. */
    emit(name, detail, callback, cancelable = false, safe) {
      const event = new CustomEvent("canopyx:" + name, { detail, bubbles: true, cancelable });
      let go = this.host.dispatchEvent(event);
      // A callback of a cancelable event vetoes it by returning false, as preventDefault does on the event.
      if (callback && typeof this.options[callback] === "function") try { if (this.options[callback](detail) === false && cancelable) go = false; } catch (error) { this.report(error, callback, safe); }
      return go;
    }
    report(error, hook, safe) {
      if (safe) {
        const text = error?.message ? String(error.message) : String(error);
        error = new Error(safe(text) ? text : this.labels.flowNotSubmitted);
      }
      this.host.dispatchEvent(new CustomEvent("canopyx:error", { detail: { error, hook }, bubbles: true }));
      return error;
    }
    /** Runs a host hook in isolation: an exception or rejection becomes a message in place and an error event. */
    async hook(name, run, safe) {
      try { return { value: await run() }; }
      catch (error) {
        const reported = this.report(error, name, safe);
        return { failed: reported?.message || String(reported) };
      }
    }
  }
