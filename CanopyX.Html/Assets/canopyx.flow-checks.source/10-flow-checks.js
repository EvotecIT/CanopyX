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
    flowCheckNeeded: "Run “{check}” on these answers.",
    flowCheckNotPassed: "“{check}” did not pass.",
    flowCheckConfirmWarning: "Confirm the warning of “{check}”.",
    flowCheckDetailInfo: "Information",
    flowCheckDetailSuccess: "Success",
    flowCheckDetailWarning: "Warning",
    flowCheckDetailDanger: "Error"
  };
  Object.assign(FLOW_LABELS, FLOW_PART_LABELS);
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
        flowKeys(entry, ["id", "label", "description", "fields", "required"], "A check");
        const id = flowName(entry.id, "A check id");
        if (model.checks.has(id)) flowFail("the check id '" + id + "' is used twice");
        if (!Array.isArray(entry.fields) || !entry.fields.length || entry.fields.length > 64 || entry.fields.some(name => typeof name !== "string")) flowFail("check " + id + " needs 1 to 64 field ids");
        if (entry.required !== undefined && !["pass", "run"].includes(entry.required)) flowFail("check " + id + " requires pass or run");
        const check = Object.freeze({ id, step, label: flowString(entry.label, 200, "A check label", true), description: flowString(entry.description, 1000, "A check description"),
          fields: Object.freeze([...new Set(entry.fields)]), required: entry.required ?? null });
        model.checks.set(id, check); step.checks.push(check);
      }
    },
    /** Checks name fields of the flow. */
    finish(model) {
      for (const check of model.checks.values()) for (const id of check.fields) if (!model.fields.has(id)) flowFail("check " + check.id + " names the unknown field '" + id + "'");
    },
    /** A step with checks shows their block below its fields. */
    built(view, step, section) {
      if (step.checks.length) { section.appendChild(view.checkBlock(step)); queueMicrotask(() => step.checks.forEach(check => view.paintCheck(check))); }
    },
    review: (view, section) => view.reviewChecks(section),
    /** The checks that ran on these answers join the proposal. */
    proposal(view, proposal) { const checks = view.checkSummary(); if (Object.keys(checks).length) proposal.checks = checks; }
  };

  Object.assign(FlowView.prototype, {
    /** The block of a step's checks, built with the step and painted from the check state. */
    checkBlock(step) {
      const block = h("div", "cx-flow-checks"), title = h("h4", "cx-flow-section-title");
      title.id = this.id + "-c-" + step.id; setText(title, this.labels.flowChecks);
      block.setAttribute("role", "group"); block.setAttribute("aria-labelledby", title.id);
      block.appendChild(title);
      for (const check of step.checks) {
        const item = h("div", "cx-flow-check-item"), head = h("div", "cx-flow-check-head"), run = h("button", "cx-flow-btn"), cancel = h("button", "cx-flow-btn cx-flow-quiet");
        const status = h("span", "cx-flow-check-status"), mark = h("span", "cx-flow-check-mark"), text = h("span"), message = h("p", "cx-flow-check-message"), details = h("dl", "cx-flow-check-details");
        const ack = h("label", "cx-flow-switch cx-flow-check-ack"), box = h("input"), ackText = h("span");
        item.dataset.cxCheck = check.id;
        run.type = cancel.type = "button"; setText(run, check.label); setText(cancel, this.labels.flowCancel); cancel.hidden = true;
        status.setAttribute("role", "status"); mark.setAttribute("aria-hidden", "true"); status.append(mark, text);
        status.id = this.id + "-cs-" + check.id; run.setAttribute("aria-describedby", status.id);
        run.addEventListener("click", () => this.runCheck(check.id).catch(error => this.report(error, "check")));
        cancel.addEventListener("click", () => this.checkState.get(check.id)?.controller?.abort());
        box.type = "checkbox"; setText(ackText, this.labels.flowCheckAcknowledge); ack.append(box, ackText); ack.hidden = true;
        box.addEventListener("change", () => {
          const state = this.checkState.get(check.id);
          if (state && state.acknowledged !== box.checked) {
            state.acknowledged = box.checked;
            this.retireSubmissions();
          }
          this.paintCheck(check); this.renderRail();
        });
        head.append(run, status, cancel);
        item.appendChild(head);
        if (check.description) { const description = h("p", "cx-flow-help"); setText(description, check.description); item.appendChild(description); }
        item.append(message, details, ack);
        item._cx = { run, cancel, mark, text, message, details, ack, box };
        block.appendChild(item);
      }
      return block;
    },

    paintCheck(check) {
      const section = this.sections.get(check.step.id), item = section?.querySelector('[data-cx-check="' + check.id + '"]');
      if (!item) return;
      const parts = item._cx, state = this.checkState.get(check.id), labels = this.labels, result = state?.result;
      const phase = flowCheckPhase(state);
      item.dataset.cxState = phase;
      setText(parts.run, result ? labels.flowRunAgain : check.label);
      parts.run.setAttribute("aria-label", result ? labels.flowRunAgain + ", " + fill(labels.flowRunCheckAgain, { check: check.label }) : check.label);
      parts.run.classList.toggle("cx-primary", phase === "fail");
      setText(parts.mark, FLOW_CHECK_MARKS[phase] || "");
      setText(parts.text, this.checkStatus(state));
      parts.run.disabled = !!state?.running; parts.cancel.hidden = !state?.running;
      parts.message.hidden = !result?.message || phase === "running"; setText(parts.message, result?.message || "");
      this.paintCheckDetails(parts.details, phase === "running" ? [] : result?.details || []);
      parts.ack.hidden = !(check.required === "run" && phase === "warning");
      parts.box.checked = !!state?.acknowledged;
    },
    checkStatus(state) {
      const phase = flowCheckPhase(state), labels = this.labels;
      if (phase === "running") return labels.flowCheckRunning;
      if (phase === "none") return labels.flowCheckNotRun;
      if (phase === "stale") return labels.flowCheckStale;
      return fill(phase === "pass" ? labels.flowCheckPassed : phase === "warning" ? labels.flowCheckWarning : labels.flowCheckFailed,
        { time: this.checkTime(state.at) });
    },
    paintCheckDetails(list, rows) {
      list.replaceChildren(...rows.map(row => {
        const line = h("div"), term = h("dt"), value = h("dd", "cx-flow-answer-value"), now = h("span", "cx-flow-now");
        setText(term, row.label); setText(now, row.value); value.appendChild(now);
        if (row.was !== undefined) this.showPrevious(line, value, row.was);
        if (row.tone) {
          const tone = h("span", "cx-flow-tone-" + row.tone);
          setText(tone, this.labels[FLOW_CHECK_TONES[row.tone]]);
          value.appendChild(tone);
        }
        line.append(term, value);
        return line;
      }));
      list.hidden = !rows.length;
    },
    checkTime(at) {
      try { return new Intl.DateTimeFormat(this.lang || undefined, { timeStyle: "short" }).format(new Date(at)); } catch (error) { return at; }
    },

    /** A field or its visibility controller changed: checks must test the effective answers again. */
    checksChanged(field) {
      if (!this.model.checks.size) return;
      // Conditions form an acyclic graph, including the containing step and section. Memoize its traversal per change.
      const affected = new Map([[field.id, true]]);
      const changed = id => {
        if (!affected.has(id)) affected.set(id, [...this.model.fields.get(id).refs].some(changed));
        return affected.get(id);
      };
      this.invalidateChecks([...this.model.checks.values()].filter(check => check.fields.some(changed)).map(check => check.id));
    },

    /** The host changed a dependency outside this flow. Completed evidence stays visible but cannot be reused. */
    invalidateChecks(ids) {
      if (!this.model.checks.size) flowFail("this flow has no checks to invalidate");
      const names = ids === undefined ? [...this.model.checks.keys()] : ids;
      if (!Array.isArray(names) || names.length > 512 || names.some(id => typeof id !== "string" || !this.model.checks.has(id)))
        flowFail("invalidateChecks needs existing check ids, or no argument for every check");
      let invalidated = false;
      for (const id of new Set(names)) {
        const check = this.model.checks.get(id), state = this.checkState.get(id);
        if (!state) continue;
        state.controller?.abort();
        Object.assign(state, { stale: true, acknowledged: false, running: false, controller: null, ticket: {} });
        this.paintCheck(check); invalidated = true;
      }
      if (invalidated) { this.answersChanged(); this.renderRail(); this.reviewStale = true; this.paintReview(null, true); }
    },

    /** Runs a check (api.runCheck): resolves with its result, or null when it was cancelled. */
    async runCheck(id) {
      const check = this.model.checks.get(id);
      if (!check) flowFail("there is no check '" + id + "'");
      const state = this.checkState.get(id) || {}, controller = new AbortController(), ticket = {};
      state.controller?.abort();
      Object.assign(state, { controller, ticket, running: true });
      this.checkState.set(id, state);
      if (check.required && this.stepVisible(check.step) && check.fields.some(name => this.visible(this.model.fields.get(name)))) {
        this.retireSubmissions();
        if (this.destroyed || this.checkState.get(id) !== state || state.ticket !== ticket || controller.signal.aborted) return null;
      }
      this.paintCheck(check); this.paintReview(check);
      const secrets = new Map(check.fields.map(name => this.model.fields.get(name)).filter(field => field.type === "secret" && this.visible(field) && this.secrets.has(field.id)).map(field => [field.id, this.secrets.get(field.id)]));
      const revoke = () => secrets.clear();
      controller.signal.addEventListener("abort", revoke, { once: true });
      const run = typeof this.hooks.check === "function" ? signal => this.hooks.check(id, this.getValues(), { signal,
        secret: name => { const value = secrets.get(name) ?? null; secrets.delete(name); return value; } }) : () => { throw new Error(this.labels.flowNoHostHook); };
      const answer = await this.timed("check", run, controller);
      revoke(); controller.signal.removeEventListener("abort", revoke);
      if (this.checkState.get(id) !== state || state.ticket !== ticket || this.destroyed) return null;
      state.running = false;
      if (answer.cancelled) { this.paintCheck(check); this.paintReview(check); return null; }
      const result = answer.failed ? { status: "fail", message: answer.failed, details: [], fieldErrors: {} } : this.checkResult(answer.value);
      for (const [field, message] of Object.entries(state.result?.fieldErrors || {})) if (!Object.hasOwn(result.fieldErrors, field) && this.hostErrors.get(field) === message) {
        this.hostErrors.delete(field);
        if (this.errors.get(field) === message) this.setError(this.model.fields.get(field), null);
      }
      Object.assign(state, { result, at: new Date().toISOString(), stale: false, acknowledged: false });
      for (const [field, message] of Object.entries(result.fieldErrors)) { this.hostErrors.set(field, message); this.setError(this.model.fields.get(field), message); }
      this.paintCheck(check); this.renderRail(); this.reviewStale = true; this.paintReview(check, true);
      const detail = flowCopy({ check: id, result: { status: result.status, message: result.message, details: result.details, at: state.at } });
      this.emit("flowCheck", detail, "onCheck");
      return detail.result;
    },

    /** Reads a check answer; anything malformed is a failure with the generic message. */
    checkResult(value) {
      const text = item => typeof item === "string" && /\S/.test(item) ? flowCheckText(item) : null;
      if (!flowIs(value) || !["pass", "warning", "fail"].includes(value.status)) return { status: "fail", message: this.labels.flowCheckInvalid, details: [], fieldErrors: {} };
      const result = { status: value.status, message: text(value.message), details: [], fieldErrors: {} };
      if (Array.isArray(value.details)) for (const row of value.details.slice(0, 20)) {
        if (!flowIs(row) || !text(row.label) || !flowScalar(row.value)) continue;
        const detail = { label: text(row.label), value: flowCheckText(row.value) };
        if (typeof row.tone === "string" && Object.hasOwn(FLOW_CHECK_TONES, row.tone)) detail.tone = row.tone;
        if (flowScalar(row.was)) detail.was = flowCheckText(row.was);
        result.details.push(detail);
      }
      if (flowIs(value.fieldErrors)) for (const [id, message] of Object.entries(value.fieldErrors)) if (this.model.fields.has(id) && text(message)) result.fieldErrors[id] = text(message);
      return result;
    },

    /** The messages of a step's required checks; with run, the ones that have not run on these answers run first. */
    async checkGate(step, run) {
      const problems = [];
      for (const check of step.checks) {
        if (!check.required || !check.fields.some(id => this.visible(this.model.fields.get(id)))) continue;
        let state = this.checkState.get(check.id);
        if (run && (!state?.result || state.stale) && !state?.running) { await this.runCheck(check.id); state = this.checkState.get(check.id); }
        const result = state?.result, labels = this.labels;
        if (!result || state.stale || state.running) problems.push(fill(labels.flowCheckNeeded, { check: check.label }));
        else if (result.status === "fail" || check.required === "pass" && result.status === "warning") problems.push(fill(labels.flowCheckNotPassed, { check: check.label }));
        else if (result.status === "warning" && !state.acknowledged) problems.push(fill(labels.flowCheckConfirmWarning, { check: check.label }));
      }
      return problems;
    },

    /** On the review page, its check rows follow a run (from Run again or api.runCheck); once a run ends, the page checks
     *  itself again. */
    paintReview(check, ended) {
      if (this.step.type !== "review" || this.phase !== "form") return;
      this.reviewCheckRows?.();
      if (check && this.stepVisible(check.step)) this.announce(check.label + " · " + this.checkStatus(this.checkState.get(check.id)));
      if (ended) this.reviewRecheck?.();
    },

    /** The review page's checks, each with its last result. A check is no answer: Run again runs it here, on the answers the
     *  page shows, and the page checks itself again. A repaint keeps focus on the button it was on. */
    reviewChecks(section) {
      const labels = this.labels, checks = [...this.model.checks.values()].filter(check => this.stepVisible(check.step));
      this.reviewCheckRows = null;
      if (!checks.length) return;
      const group = h("section", "cx-flow-review-group cx-flow-review-checks"), heading = h("h4", "cx-flow-review-title"), list = h("dl", "cx-flow-answers");
      heading.id = this.id + "-rc"; setText(heading, labels.flowChecks); group.setAttribute("aria-labelledby", heading.id);
      const paint = this.reviewCheckRows = () => {
        const focused = list.contains(document.activeElement) ? document.activeElement.dataset.cxCheck : null;
        list.replaceChildren(...checks.map(check => {
          const state = this.checkState.get(check.id), result = state?.result, row = h("div", "cx-flow-answer"), term = h("dt"), value = h("dd", "cx-flow-answer-value"), action = h("dd", "cx-flow-answer-action");
          const phase = flowCheckPhase(state);
          setText(term, check.label);
          const status = h("span");
          const current = result && phase === result.status;
          setText(status, this.checkStatus(state) + (current && result.message ? " · " + result.message : ""));
          value.appendChild(status);
          if (current && result.details.length) {
            const details = h("dl", "cx-flow-check-details");
            this.paintCheckDetails(details, result.details);
            value.appendChild(details);
          }
          row.dataset.cxState = phase;
          const again = h("button", "cx-flow-link cx-flow-check-again");
          again.type = "button"; again.dataset.cxCheck = check.id; setText(again, labels.flowRunAgain);
          again.setAttribute("aria-label", labels.flowRunAgain + ", " + fill(labels.flowRunCheckAgain, { check: check.label }));
          if (phase === "running") again.setAttribute("aria-disabled", "true");
          // Not while it runs, and not while the answers are being submitted.
          again.addEventListener("click", () => { if (again.getAttribute("aria-disabled") !== "true" && !this.busy) this.runCheck(check.id).catch(error => this.report(error, "check")); });
          action.appendChild(again);
          row.append(term, value, action);
          return row;
        }));
        if (focused) list.querySelector('[data-cx-check="' + CSS.escape(focused) + '"]')?.focus();
      };
      paint();
      group.append(heading, list); section.appendChild(group);
    },

    /** The checks of visible steps with a current result, for the proposal and the review page. */
    checkSummary() {
      const checks = {};
      for (const check of this.model.checks.values()) {
        const state = this.checkState.get(check.id);
        if (this.stepVisible(check.step) && state?.result && !state.stale && !state.running) checks[check.id] = { status: state.result.status, at: state.at };
      }
      return checks;
    }
  });
