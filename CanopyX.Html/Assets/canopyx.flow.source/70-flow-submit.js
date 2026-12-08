  // ---------- flow: the proposal and the host's answer (docs/flow.md#the-proposal-and-the-hosts-answer) ----------
  // CanopyX never writes. Submit validates everything and raises canopyx:flowSubmit with one flowSubmission: the visible
  // answers, the state of each secret, the changes and a JSON patch. The host answers saved, accepted, error or conflict
  // through respondWith, the onSubmit callback's result or hooks.submit. The draft API builds the same detail with a
  // bounded lifetime. In either case only visible secrets travel, one read each.
  const flowPointer = path => "/" + path.split(".").map(part => part.replace(/~/g, "~0").replace(/\//g, "~1")).join("/");

  function flowSubmitDetail(proposal, secrets, signal, respondWith) {
    const detail = Object.assign(proposal, { respondWith, secret: id => {
      const value = secrets.get(id) ?? null;
      secrets.delete(id);
      return value;
    } });
    return Object.freeze(Object.defineProperty(detail, "signal", { value: signal }));
  }

  Object.assign(FlowView.prototype, {
    submissionSecrets(scope = null) {
      const inScope = id => !scope || scope.has(this.model.fields.get(id).step.id);
      const fields = [...this.secrets].filter(([id]) => this.visible(this.model.fields.get(id)) && inScope(id));
      return new Map([...fields, ...FLOW_HOST.records?.secrets(this, [...this.recordSecretRows.keys()].filter(inScope)).values ?? []]);
    },

    /** The steps a draft proposal reads (api.proposal({ steps })): null for the whole flow. */
    proposalScope(options) {
      if (options === undefined) return null;
      if (!flowIs(options) || Object.keys(options).some(key => key !== "steps") || !Array.isArray(options.steps) || !options.steps.length)
        flowFail("proposal takes { steps: [stepId, …] }");
      const scope = new Set();
      for (const id of options.steps) {
        const step = this.model.steps.find(item => item.id === id);
        if (!step || step.type === "review") flowFail("proposal can't read the step '" + id + "'");
        scope.add(id);
      }
      return scope;
    },

    retireProposal() { this.closeDraftProposal?.(); },

    /** Required check evidence is part of a submission, but a check started by Next must leave navigation running. */
    retireSubmissions() {
      const ticket = this.operation;
      this.retireProposal();
      if (ticket?.submitting && this.operation === ticket) this.retireOperation();
    },

    /**
     * Validates without recording errors or completion, and gives the host a bounded read of the current proposal. With
     * steps, only those steps' answers are validated and read, so a check on a later step can read the earlier ones even
     * while Next or submit waits for it.
     */
    async proposal(options) {
      const scope = this.proposalScope(options);
      if (this.destroyed || this.busy && !scope || this.phase !== "form") return null;
      const previous = this.closeDraftProposal, controller = new AbortController(), signal = controller.signal;
      let secrets, cancel, answered = false;
      const cancelled = new Promise(resolve => { cancel = resolve; });
      const close = () => {
        if (signal.aborted) return;
        if (this.closeDraftProposal === close) this.closeDraftProposal = null;
        clearTimeout(timer);
        secrets?.clear();
        controller.abort();
        cancel(null);
      };
      const timer = setTimeout(close, this.timeout);
      const current = () => !signal.aborted && (scope || !this.busy) && this.phase === "form" && this.closeDraftProposal === close;
      this.closeDraftProposal = close;
      previous?.();
      let keep = false;
      try {
        const work = Promise.resolve().then(() => {
          if (!current()) return null;
          if (scope) return this.validateScope(scope, current);
          if (this.taskSubmitBlocked?.() || this.consentProblem?.(false)) return null;
          return this.validateAll(current, false);
        });
        const result = await Promise.race([work, cancelled]);
        if (!current() || !result?.valid || !scope && this.consentProblem?.(false)) return null;
        const proposal = this.submission(scope);
        secrets = this.submissionSecrets(scope);
        const detail = flowSubmitDetail(proposal, secrets, signal, answer => {
          if (answered || signal.aborted) return;
          answered = true;
          Promise.resolve(answer).then(close, close);
        });
        keep = true;
        return detail;
      } finally { if (!keep) close(); }
    },

    /** Validates the visible steps of a draft proposal's scope, without the flow's own rule, consent or tasks. */
    async validateScope(scope, current) {
      const generation = this.generation, revision = this.answerRevision;
      for (const step of this.visibleSteps()) {
        if (!scope.has(step.id) || !step.asks) continue;
        const result = await this.validateStep(step, false, current, false);
        if (this.destroyed || generation !== this.generation || revision !== this.answerRevision || !current() || !result.valid) return { valid: false };
      }
      return { valid: true };
    },

    /** The flowSubmission document for the current answers; with a scope, only the answers of those steps. */
    submission(scope = null) {
      const model = this.model, edit = !!model.initial, values = {}, secrets = {}, changes = [], patch = [];
      for (const field of model.fields.values()) {
        if (!this.visible(field) || scope && !scope.has(field.step.id)) continue;
        if (field.type === "secret") {
          if (this.secrets.has(field.id)) secrets[field.id] = { state: "set" };
          else if (this.cleared.has(field.id)) secrets[field.id] = { state: "clear" };
          else if (this.keeps(field)) secrets[field.id] = { state: "keep" };
          continue;
        }
        const value = flowCopy(this.values.get(field.id) ?? null), from = flowNormal(this.initialOf(field)), to = flowNormal(value);
        values[field.id] = value;
        // A file has no starting value to change from, and its bytes already travel once in values.
        if (field.type === "file") continue;
        if (edit && this.isChanged(field)) changes.push(Object.assign({ field: field.id }, field.path ? { path: field.path } : {}, { from: flowCopy(from), to: flowCopy(to) }));
        if (!field.path) continue;
        if (edit) {
          if (!this.isChanged(field)) continue;
          patch.push(to === null ? { op: "remove", path: flowPointer(field.path) } : { op: from === null ? "add" : "replace", path: flowPointer(field.path), value: flowCopy(to) });
        } else if (to !== null) patch.push({ op: "add", path: flowPointer(field.path), value: flowCopy(to) });
      }
      const proposal = { kind: "flowSubmission", flow: model.id, version: 1, mode: edit ? "edit" : "create" };
      if (model.baseline !== null) proposal.baseline = model.baseline;
      Object.assign(proposal, { values, secrets, changes, patch });
      if (this.recordSecretRows.size) {
        const records = FLOW_HOST.records.secrets(this, [...this.recordSecretRows.keys()].filter(id => !scope || scope.has(model.fields.get(id).step.id)));
        if (Object.keys(records.recordRows).length) proposal.recordRows = records.recordRows;
        Object.assign(secrets, records.states);
      }
      // The preset the answers started from, the checks that ran on them and the equivalent command (the feature parts).
      // A draft proposal of some steps leaves out what describes the whole flow.
      if (!scope) flowEach("proposal", this, proposal);
      return proposal;
    },

    /** Validates everything, raises flowSubmit and waits for the host's answer; resolves with the answer, or null. */
    async submit() {
      if (this.busy || this.pendingConsentSubmission || this.phase !== "form") return null;
      const ticket = this.beginOperation(true), current = ticket.current, wait = ticket.wait;
      let hostResponses, safe, delivering = false;
      const trackResponse = work => {
        const pending = hostResponses;
        if (pending) {
          pending.add(work);
          const done = () => pending.delete(work);
          work.then(done, done);
        }
        return work;
      };
      const deliver = run => {
        delivering = !!hostResponses;
        try { return run(); }
        finally { delivering = false; }
      };
      const hookResponse = (name, run) => trackResponse(this.hook(name, () => deliver(run), safe));
      this.banner = null; this.hostErrors.clear(); this.hostStepErrors.clear(); this.renderActions();
      try {
        this.retireProposal();
        if (!current()) return null;
        const result = await wait(this.validateAll(current));
        if (!current()) return null;
        if (!result.valid) {
          const review = this.reviewStep();
          if (review && this.stepVisible(review)) { if (this.step !== review) await this.go(review, "forward"); else { this.reviewStale = true; this.render(); } }
          else { const first = result.errors.find(error => error.step); await this.go(this.model.steps.find(step => step.id === first?.step) || this.step, "back"); if (first?.step) this.showSummary(this.step, true, first.field); }
          return null;
        }
        if (this.consentProblem?.()) return null;
        // A check may have read some steps while validation waited for it; that draft retires with the submission.
        this.retireProposal();
        const proposal = this.submission(), secrets = this.submissionSecrets();
        const protectedValues = [...secrets].filter(([id]) => id.includes("/")).map(([, value]) => value);
        if (protectedValues.length) safe = text => !protectedValues.some(value => text.includes(value));
        // A linked consent can retire the proposal while its host is still applying it.
        if (this.model.consentChecks?.size) this.pendingConsentSubmission = hostResponses = new Set();
        let answer, answered = false, open = true;
        const close = ticket.close = () => { open = false; secrets.clear(); this.retireProposal(); };
        const detail = flowSubmitDetail(proposal, secrets, ticket.signal, value => {
          // Starting the host work can retire the proposal before respondWith receives its promise.
          if (!answered && (open || delivering)) {
            answered = true; answer = trackResponse(Promise.resolve(value));
            // Observe rejection even if cancellation, reset or changed answers retire this proposal before it is awaited.
            answer.catch(() => {});
          }
        });
        const go = deliver(() => this.emit("flowSubmit", detail, null, true));
        if (!go || !current()) { close(); return null; }
        if (!answered && typeof this.options.onSubmit === "function") {
          const value = await wait(hookResponse("onSubmit", () => this.options.onSubmit(detail)));
          if (!current()) { close(); return null; }
          if (value.failed) { answered = true; answer = { status: "error", message: value.failed }; }
          else if (value.value !== undefined) { answered = true; answer = value.value; }
        }
        if (!current()) { close(); return null; }
        if (!answered && typeof this.hooks.submit === "function") {
          const value = await wait(hookResponse("submit", () => this.hooks.submit(detail)));
          if (!current()) { close(); return null; }
          answered = true; answer = value.failed ? { status: "error", message: value.failed } : value.value;
        }
        if (!current()) { close(); return null; }
        let settled;
        if (!answered || answer === undefined) settled = { status: "error", message: this.labels.flowNoHost };
        else {
          const value = await wait(this.hook("respondWith", () => answer, safe));
          if (!current()) { close(); return null; }
          settled = value.failed ? { status: "error", message: value.failed } : this.answerOf(value.value, safe);
        }
        close();
        if (!current()) return null;
        // Retire this operation before callbacks can start correction/navigation work of their own.
        if (hostResponses?.size === 0) { this.pendingConsentSubmission = null; hostResponses = null; }
        this.retireOperation(false);
        this.progressTextSafe = settled.status === "accepted" ? safe : undefined;
        this.settle(settled, safe);
        return settled;
      } finally {
        if (current()) this.retireOperation();
        if (hostResponses) Promise.allSettled(hostResponses).then(() => {
          this.pendingConsentSubmission = null;
          if (!this.destroyed) this.renderActions();
        });
      }
    },

    /** Checks a host answer; anything malformed reads as an error with the generic message. */
    answerOf(value, safe = () => true) {
      const text = item => typeof item === "string" && /\S/.test(item) && safe(item) ? item : null;
      if (!flowIs(value) || !["saved", "accepted", "error", "conflict"].includes(value.status)) return { status: "error", message: this.labels.flowNotSubmitted };
      const answer = { status: value.status, message: text(value.message), fieldErrors: {}, cellErrors: FLOW_HOST.records?.cellErrors(this, value.cellErrors, text, safe) ?? [], stepErrors: {}, result: [], links: [] };
      if (flowIs(value.fieldErrors)) for (const [id, message] of Object.entries(value.fieldErrors)) if (this.model.fields.has(id) && text(message)) answer.fieldErrors[id] = message;
      if (flowIs(value.stepErrors)) for (const [id, message] of Object.entries(value.stepErrors)) if (this.model.steps.some(step => step.id === id) && text(message)) answer.stepErrors[id] = message;
      if (Array.isArray(value.result)) for (const row of value.result.slice(0, 50)) if (flowIs(row) && text(row.label) && flowScalar(row.value) && safe(String(row.value))) answer.result.push({ label: row.label, value: String(row.value), once: row.once === true });
      if (Array.isArray(value.links)) for (const link of value.links.slice(0, 10)) if (flowIs(link) && text(link.label) && typeof link.href === "string" && flowSafeHref(link.href) && safe(link.href)) answer.links.push({ label: link.label, href: link.href });
      return answer;
    },

    /** Shows what the host answered: the result panel, the progress panel, or the review page with its messages. */
    settle(answer, safe) {
      // Answers the flow builds itself (no host, a failed hook) carry only a status and a message.
      answer = Object.assign({ message: null, fieldErrors: {}, cellErrors: [], stepErrors: {}, result: [], links: [] }, answer);
      flowEach("settled", this, answer);
      if (answer.status === "saved" || answer.status === "accepted") {
        this.phase = answer.status === "saved" ? "result" : "progress";
        this.panel = answer.status === "saved" ? this.resultPanel(answer) : this.progressPanel(answer);
        this.render(); this.panel.querySelector("h3")?.focus();
        this.emit("flowSubmitted", flowCopy(answer), "onSubmitted", false, safe);
        return;
      }
      this.phase = "form";
      this.hostMessages(answer.fieldErrors, answer.cellErrors);
      for (const [id, message] of Object.entries(answer.stepErrors)) this.hostStepErrors.set(id, message);
      this.reviewStale = true;
      this.banner = answer;
      const review = this.reviewStep();
      const target = review && this.stepVisible(review) ? review : this.visibleSteps().find(step => this.hostStepErrors.has(step.id) || this.stepFields(step).some(field => this.hostErrors.has(field.id))) || this.step;
      // Without a review page the step's summary lists the host's field and step messages too.
      if (target === this.step) { this.render(); if (!review) this.showSummary(this.step); this.stage.querySelector(".cx-flow-answer-banner")?.focus(); }
      else this.go(target, "forward").then(() => { if (!review) this.showSummary(target); else this.stage.querySelector(".cx-flow-answer-banner")?.focus(); });
      this.emit("flowSubmitted", flowCopy(answer), "onSubmitted", false, safe);
    },

    /** The host's error or conflict on the review page; a conflict offers to reload the current settings. */
    answerBanner() {
      const answer = this.banner, labels = this.labels, banner = h("div", "cx-flow-answer-banner cx-flow-problems"), text = h("p", "cx-flow-banner-title");
      banner.setAttribute("role", "alert"); banner.tabIndex = -1;
      setText(text, answer.message || (answer.status === "conflict" ? labels.flowConflict : labels.flowNotSubmitted));
      banner.appendChild(text);
      if (answer.status === "conflict") {
        const reload = h("button", "cx-flow-btn");
        reload.type = "button"; setText(reload, labels.flowReload);
        reload.addEventListener("click", () => this.emit("flowReload", { baseline: this.model.baseline }, "onReload"));
        banner.appendChild(reload);
      }
      return banner;
    },

    /** Drives an accepted answer: { done, total, message }. */
    setProgress(progress) {
      if (this.phase !== "progress" || !flowIs(progress)) return false;
      const bar = this.panel.querySelector(".cx-flow-bar"), note = this.panel.querySelector(".cx-flow-panel-text");
      if (Number.isFinite(progress.total) && progress.total > 0 && Number.isFinite(progress.done)) {
        const done = Math.max(0, Math.min(progress.total, progress.done));
        bar.max = progress.total; bar.value = done;
        bar.setAttribute("aria-valuetext", fill(this.labels.flowProgress, { done: numberFormat(this.lang, 0, 0).format(done), total: numberFormat(this.lang, 0, 0).format(progress.total) }));
      }
      if (typeof progress.message === "string" && (!this.progressTextSafe || this.progressTextSafe(progress.message))) setText(note, progress.message);
      return true;
    },
    /** Finishes an accepted answer with the host's final answer. */
    complete(value) {
      if (this.phase !== "progress") return false;
      const safe = this.progressTextSafe, answer = this.answerOf(value, safe);
      if (answer.status !== "accepted") this.progressTextSafe = undefined;
      this.settle(answer, safe);
      return true;
    }
  });

  // Links in an answer: web and mail addresses, and addresses on the page's own origin. The URL parser decides, as the browser
  // will: control characters, spaces and backslashes are refused outright, since parsers strip or reinterpret them.
  function flowSafeHref(href) {
    if (href.length > 2048 || /[\u0000-\u0020\u007f\\]/.test(href)) return false;
    // A network-path address (//host) leaves the page's origin; on a file: page every origin reads as "null", so refuse it outright.
    if (href.startsWith("//")) return false;
    let url;
    try { url = new URL(href, document.baseURI); } catch (error) { return false; }
    if (url.protocol === "mailto:") return /^mailto:/i.test(href);
    // A relative address stays on the page's own scheme and origin (a page opened from disk keeps file: links).
    if (!/^[a-z][a-z\d+.-]*:/i.test(href)) { const page = new URL(document.baseURI); return url.protocol === page.protocol && url.origin === page.origin; }
    return url.protocol === "http:" || url.protocol === "https:";
  }
