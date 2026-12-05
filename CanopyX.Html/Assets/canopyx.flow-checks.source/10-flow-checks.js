  // ---------- the flow-checks part: server checks, named host actions such as "Test sign-in" (docs/flow.md#server-checks) ----------
  // A check runs on its button, or on Next when the step requires it, through hooks.check(checkId, values, { signal, secret }),
  // where secret(id) reads a secret the check names. The host answers { status: pass | warning | fail, message, details,
  // fieldErrors }. Changing any field the check names marks its result stale. required "pass" blocks Next until the check
  // passes; required "run" needs it to have run on the current answers, and a warning to be acknowledged. Exceptions,
  // rejections and timeouts become a failed result with the host's message; Cancel stops a running check.
  const FLOW_PART_LABELS = {
    flowRunAgain: "Run again",
    flowRunCheckAgain: "Run “{check}” again",
    flowChecks: "Checks",
    flowCheckAcknowledge: "Continue despite the warning",
    flowCheckRunning: "Checking…",
    flowCheckNotRun: "Not run",
    flowCheckStale: "The answers changed since the check",
    flowCheckPassed: "Passed at {time}",
    flowCheckWarning: "Warning at {time}",
    flowCheckFailed: "Failed at {time}",
    flowCheckInvalid: "The check gave no usable answer.",
    flowCheckDetailLimit: "The check returned {count} details. The limit is {limit}.",
    flowCheckDetailRange: "Details {first}–{last} of {count}",
    flowCheckPreviousDetails: "Previous details",
    flowCheckNextDetails: "Next details",
    flowCheckNeeded: "Run “{check}” on these answers.",
    flowCheckNotPassed: "“{check}” did not pass.",
    flowCheckConfirmWarning: "Confirm the warning of “{check}”.",
    flowCheckDetailInfo: "Information",
    flowCheckDetailSuccess: "Success",
    flowCheckDetailWarning: "Warning",
    flowCheckDetailDanger: "Error"
  };
  Object.assign(FLOW_LABELS, FLOW_PART_LABELS);
  const FLOW_CHECK_MAX_DETAILS = 200, FLOW_CHECK_PAGE_SIZE = 25;
  const FLOW_CHECK_TONES = {
    info: "flowCheckDetailInfo", success: "flowCheckDetailSuccess", warning: "flowCheckDetailWarning", danger: "flowCheckDetailDanger"
  };
  const FLOW_CHECK_MARKS = { pass: "✓", warning: "!", fail: "×", running: "…" };

  const flowCheckPhase = state => state?.running ? "running" : !state?.result ? "none" : state.stale ? "stale" : state.result.status;

  function flowCheckText(value) {
    const text = String(value);
    if (text.length <= 1000) return text;
    let length = 0, characters = 0;
    for (const character of text) {
      if (characters++ === 1000) break;
      length += character.length;
    }
    return text.slice(0, length);
  }

  FLOW_HOST.checks = {
    /** A step's server checks: named host actions that test some of its answers. */
    read(raw, step, model) {
      if (step.type !== "form" || !Array.isArray(raw) || !raw.length || raw.length > 8) flowFail("step " + step.id + " has 1 to 8 checks, as a form step only");
      for (const entry of raw) {
        flowKeys(entry, ["id", "label", "description", "heading", "fields", "required"], "A check");
        const id = flowName(entry.id, "A check id");
        if (model.checks.has(id)) flowFail("the check id '" + id + "' is used twice");
        const fields = entry.fields === undefined ? [] : entry.fields;
        if (!Array.isArray(fields) || fields.length > 64 || fields.some(name => typeof name !== "string") || new Set(fields).size !== fields.length)
          flowFail("check " + id + " takes up to 64 distinct field ids");
        if (entry.required !== undefined && !["pass", "run"].includes(entry.required)) flowFail("check " + id + " requires pass or run");
        const check = Object.freeze({ id, step, label: flowString(entry.label, 200, "A check label", true), description: flowString(entry.description, 1000, "A check description"),
          heading: flowString(entry.heading, 200, "A check heading"), fields: Object.freeze(fields.slice()), required: entry.required ?? null });
        model.checks.set(id, check); step.checks.push(check);
      }
    },
    /** Checks name fields of the flow. */
    finish(model) {
      for (const check of model.checks.values()) for (const id of check.fields) if (!model.fields.has(id)) flowFail("check " + check.id + " names the unknown field '" + id + "'");
    },
    /** A step with checks shows their block below its fields. */
    built(view, step, section) {
      if (step.checks.length) { view.buildChecks(step, section); queueMicrotask(() => step.checks.forEach(check => view.paintCheck(check))); }
    },
    review: (view, section) => view.reviewChecks(section),
    /** The checks that ran on these answers join the proposal. */
    proposal(view, proposal) { const checks = view.checkSummary(); if (Object.keys(checks).length) proposal.checks = checks; }
  };

  Object.assign(FlowView.prototype, {
    checkApplies(check) {
      return this.stepVisible(check.step) && (!check.fields.length || check.fields.some(id => this.visible(this.model.fields.get(id))));
    },

    checkOfferedOnReview(check) {
      return this.model.consentChecks?.has(check.id) ? this.checkApplies(check) : this.stepVisible(check.step);
    },

    /** A field or its visibility controller changed: checks must test the effective answers again. */
    checksChanged(field) {
      if (!this.model.checks.size) return;
      this.visibility.clear();
      // Conditions form an acyclic graph, including the containing step and section. Memoize its traversal per change.
      const affected = new Map([[field.id, true]]);
      const changed = id => {
        if (!affected.has(id)) affected.set(id, [...this.model.fields.get(id).refs].some(changed));
        return affected.get(id);
      };
      this.invalidateChecks([...this.model.checks.values()].filter(check =>
        check.fields.some(changed) || [...flowRefs(check.step.when)].some(changed)).map(check => check.id));
    },

    /** The host changed a dependency outside this flow. Completed evidence stays visible but cannot be reused. */
    invalidateChecks(ids) {
      if (!this.model.checks.size) flowFail("this flow has no checks to invalidate");
      const names = ids === undefined ? [...this.model.checks.keys()] : ids;
      if (!Array.isArray(names) || names.length > 512 || names.some(id => typeof id !== "string" || !this.model.checks.has(id)))
        flowFail("invalidateChecks needs existing check ids, or no argument for every check");
      const affected = new Set(names);
      let invalidated = false;
      for (const id of affected) {
        const check = this.model.checks.get(id), state = this.checkState.get(id);
        if (!state) continue;
        state.controller?.abort();
        Object.assign(state, { stale: true, acknowledged: false, running: false, controller: null, ticket: {} });
        this.paintCheck(check); invalidated = true;
      }
      const cleared = this.clearCheckConsent?.(affected);
      if (invalidated || cleared) {
        this.answersChanged(); this.renderRail(); this.reviewStale = true;
        this.paintReview(null, true, cleared);
      }
    },

    /** Runs a check (api.runCheck): resolves with its result, or null when it was cancelled. */
    async runCheck(id) {
      const check = this.model.checks.get(id);
      if (!check) flowFail("there is no check '" + id + "'");
      const state = this.checkState.get(id) || {}, controller = new AbortController(), ticket = {};
      state.controller?.abort();
      Object.assign(state, { controller, ticket, running: true });
      this.checkState.set(id, state);
      const linked = this.model.consentChecks?.has(id);
      if ((check.required || linked) && this.checkApplies(check)) {
        this.retireSubmissions();
        if (this.destroyed || this.checkState.get(id) !== state || state.ticket !== ticket || controller.signal.aborted) return null;
      }
      this.paintCheck(check); this.paintReview(check);
      const secrets = new Map(check.fields.map(name => this.model.fields.get(name)).filter(field => field.type === "secret" && this.visible(field) && this.secrets.has(field.id)).map(field => [field.id, this.secrets.get(field.id)]));
      const records = FLOW_HOST.records?.secrets(this, check.fields);
      for (const [key, value] of records?.values ?? []) secrets.set(key, value);
      const recordSecrets = [...records?.values.keys() ?? []];
      const protectedValues = [...secrets.values()], protectsSecrets = protectedValues.length > 0;
      const revoke = () => { secrets.clear(); protectedValues.length = 0; };
      controller.signal.addEventListener("abort", revoke, { once: true });
      const run = async signal => {
        if (typeof this.hooks.check !== "function") throw new Error(this.labels.flowNoHostHook);
        try {
          return await this.hooks.check(id, this.getValues(), { signal,
            ...(records && Object.keys(records.recordRows).length ? {
              recordRows: records.recordRows, recordSecretStates: records.states, recordSecrets, baseline: this.model.baseline
            } : {}),
            secret: name => { const value = secrets.get(name) ?? null; secrets.delete(name); return value; } });
        } catch (error) {
          if (!protectsSecrets) throw error;
          const message = typeof error?.message === "string" && error.message ? error.message : String(error);
          throw new Error(protectedValues.some(secret => message.includes(secret)) ? this.labels.flowCheckInvalid : message);
        }
      };
      const answer = await this.timed("check", run, controller);
      controller.signal.removeEventListener("abort", revoke);
      secrets.clear();
      if (this.checkState.get(id) !== state || state.ticket !== ticket || this.destroyed) { revoke(); return null; }
      state.running = false;
      state.controller = null;
      if (answer.cancelled) { revoke(); this.paintCheck(check); this.paintReview(check, true); return null; }
      let result;
      try {
        result = answer.failed ? { status: "fail", message: answer.failed, details: [], fieldErrors: {}, cellErrors: [] } : this.checkResult(answer.value, protectedValues);
      } finally { revoke(); }
      const changed = !flowSameValue(state.result, result);
      if (linked && (changed || state.stale)) {
        this.checkRevision = (this.checkRevision ?? 0) + 1;
        state.revision = this.checkRevision;
      }
      // The previous result's messages leave the fields this one doesn't name again, each only while it still shows; a cell's
      // message is the one this check put up, with its row.
      const named = new Set([...Object.keys(result.fieldErrors), ...result.cellErrors.map(error => error.field)]);
      const previous = [...Object.entries(state.result?.fieldErrors || {}), ...(state.cellMessages || [])];
      for (const [field, message] of previous) if (!named.has(field) && this.hostErrors.get(field) === message) {
        this.hostErrors.delete(field); this.hostCells.delete(field);
        if (this.errors.get(field) === message) this.setError(this.model.fields.get(field), null);
      }
      Object.assign(state, { result, at: new Date().toISOString(), stale: false, acknowledged: false });
      this.hostMessages(result.fieldErrors, result.cellErrors);
      state.cellMessages = result.cellErrors.filter(error => !Object.hasOwn(result.fieldErrors, error.field)).map(error => [error.field, this.hostErrors.get(error.field)]);
      const cleared = linked && changed && this.clearCheckConsent?.(new Set([id]));
      if (cleared) this.retireSubmissions();
      this.paintCheck(check); this.renderRail(); this.reviewStale = true; this.paintReview(check, true, cleared);
      const detail = flowCopy({ check: id, result: { status: result.status, message: result.message, details: result.details, at: state.at } });
      this.emit("flowCheck", detail, "onCheck");
      return detail.result;
    },

    /** Reads a check answer; anything malformed is a failure with the generic message. */
    checkResult(value, secrets) {
      const failure = message => ({ status: "fail", message, details: [], fieldErrors: {}, cellErrors: [] });
      const safe = item => !flowScalar(item) || !secrets.some(secret => String(item).includes(secret));
      const text = item => typeof item === "string" && /\S/.test(item) ? flowCheckText(item) : null;
      if (!flowIs(value) || !["pass", "warning", "fail"].includes(value.status)) return failure(this.labels.flowCheckInvalid);
      // A cell's message and address are checked whole, before the message is cut to length.
      if (Array.isArray(value.cellErrors) && value.cellErrors.slice(0, 1000).some(item => flowIs(item)
        && (!safe(item.message) || !safe(item.column) || flowIs(item.row) && !safe(item.row.key)))) return failure(this.labels.flowCheckInvalid);
      const result = { status: value.status, message: text(value.message), details: [], fieldErrors: {}, cellErrors: FLOW_HOST.records?.cellErrors(this, value.cellErrors, text) ?? [] };
      if (!safe(value.message)) return failure(this.labels.flowCheckInvalid);
      if (Array.isArray(value.details) && value.details.length > FLOW_CHECK_MAX_DETAILS)
        return failure(fill(this.labels.flowCheckDetailLimit, { count: value.details.length, limit: FLOW_CHECK_MAX_DETAILS }));
      if (Array.isArray(value.details)) for (const row of value.details) {
        if (!flowIs(row) || !text(row.label) || !flowScalar(row.value)) continue;
        if (!safe(row.label) || !safe(row.value) || flowScalar(row.was) && !safe(row.was)) return failure(this.labels.flowCheckInvalid);
        const detail = { label: text(row.label), value: flowCheckText(row.value) };
        if (typeof row.tone === "string" && Object.hasOwn(FLOW_CHECK_TONES, row.tone)) detail.tone = row.tone;
        if (flowScalar(row.was)) detail.was = flowCheckText(row.was);
        result.details.push(detail);
      }
      if (flowIs(value.fieldErrors)) for (const [id, message] of Object.entries(value.fieldErrors)) if (this.model.fields.has(id) && text(message)) {
        if (!safe(message)) return failure(this.labels.flowCheckInvalid);
        result.fieldErrors[id] = text(message);
      }
      return result;
    },

    /** The messages of a step's required checks; with run, the ones that have not run on these answers run first. */
    async checkGate(step, run) {
      const problems = [];
      for (const check of step.checks) {
        if (!check.required || !this.checkApplies(check)) continue;
        let state = this.checkState.get(check.id);
        if (run && (!state?.result || state.stale) && !state?.running) { await this.runCheck(check.id); state = this.checkState.get(check.id); }
        const result = state?.result, labels = this.labels;
        if (!result || state.stale || state.running) problems.push(fill(labels.flowCheckNeeded, { check: check.label }));
        else if (result.status === "fail" || check.required === "pass" && result.status === "warning") problems.push(fill(labels.flowCheckNotPassed, { check: check.label }));
        else if (result.status === "warning" && !state.acknowledged) problems.push(fill(labels.flowCheckConfirmWarning, { check: check.label }));
      }
      return problems;
    },

    /** The checks of visible steps with a current result, for the proposal and the review page. */
    checkSummary() {
      const checks = {};
      for (const check of this.model.checks.values()) {
        const state = this.checkState.get(check.id);
        if (this.checkOfferedOnReview(check) && state?.result && !state.stale && !state.running) {
          checks[check.id] = { status: state.result.status, at: state.at };
          if (state.revision !== undefined) checks[check.id].revision = state.revision;
        }
      }
      return checks;
    }
  });
