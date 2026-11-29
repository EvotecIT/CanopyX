  // ---------- the flow-tasks part: task lists (mode "tasks", docs/flow.md#task-lists) ----------
  // The flow opens on a hub: its visible steps as task rows (grouped by their group), each a full-width button with its state
  // in words and an icon, the host's one-line summary and its blockers, under an "X of Y complete" line. A task opens as a
  // step and Save and return brings the reader back. The host can set states through hooks.status(values, { signal }) or
  // setStepState(stepId, { state, summary, blockers }): complete, needsAction, blocked or notStarted. Review and submit opens
  // once every required task (not optional) is complete and none needs action or is blocked.
  const FLOW_PART_LABELS = {
    flowTasks: "Tasks",
    flowTasksProgress: "{done} of {count} tasks complete",
    flowTaskNeedsAction: "Needs action",
    flowTaskBlocked: "Cannot start yet",
    flowTasksReview: "Review and submit",
    flowTasksIncomplete: "Complete the required tasks first.",
    flowBackToTasks: "Back to tasks",
    flowSaveAndReturn: "Save and return"
  };
  Object.assign(FLOW_LABELS, FLOW_PART_LABELS);
  const FLOW_TASK_STATES = ["complete", "needsAction", "blocked", "notStarted"];
  const FLOW_TASK_MARKS = { complete: "✓", error: "!", needsAction: "!", blocked: "—", notStarted: "" };
  // Keep surviving controls attached: removing and reattaching the same button also cancels a native pending activation.
  function flowTaskOrder(parent, nodes) {
    const wanted = new Set(nodes);
    for (const child of [...parent.children]) if (!wanted.has(child)) child.remove();
    let at = parent.firstChild;
    for (const node of nodes) { if (node === at) at = at.nextSibling; else parent.insertBefore(node, at); }
  }
  // The stepper's navigation, which a flow that is not a task list keeps.
  const { back: flowStepBack, goTo: flowStepGoTo, renderStage: flowStepStage, renderRail: flowStepRail, renderActions: flowStepActions, lastStep: flowLastStep,
    orientation: flowOrientation, begin: flowTaskBegin, setState: flowTaskRestore, submit: flowTaskSubmit, validateAll: flowTaskValidate } = FlowView.prototype;

  Object.assign(FlowView.prototype, {
    /** A task list opens on its hub, a page of its own that is not one of the document's steps. */
    begin(values) {
      this.hub ??= this.model.mode === "tasks" ? { id: "#tasks", type: "hub", title: null, asks: false, blocks: [], checks: [] } : null;
      this.hubNode = undefined;
      flowTaskBegin.call(this, values);
    },
    /** Restoring answers on an attached hub renews host status; ordinary repaints keep the current request. */
    setState(state) {
      const controller = this.statusController, result = flowTaskRestore.call(this, state);
      if (controller && this.statusController === controller && !this.destroyed && this.step === this.hub) this.loadStatus();
      return result;
    },
    orientation() { return this.hub ? "tasks" : flowOrientation.call(this); },
    /** A task list submits from its review page. */
    lastStep() { return this.hub ? this.step.type === "review" : flowLastStep.call(this); },
    /** The hub has its own actions; a task's Back returns to the hub and its Next saves and returns. */
    renderActions() {
      if (!this.hub || this.phase !== "form") return flowStepActions.call(this);
      if (this.step === this.hub) {
        this.actions.hidden = false;
        if (this.hubAction?.go.parentNode !== this.actions) { this.actions.replaceChildren(); this.hubActions(); }
        this.paintHubActions(); return;
      }
      flowStepActions.call(this);
      const back = this.actions.querySelector(".cx-flow-back");
      setText(back, this.labels.flowBackToTasks); back.hidden = false;
      if (!this.lastStep()) setText(this.actions.querySelector(".cx-flow-next"), this.labels.flowSaveAndReturn);
    },
    /** The hub's button of a task, where focus returns from it, as a list does after its item's page. */
    taskButton(step) { return step !== this.hub && this.stage.querySelector('[data-cx-task="' + CSS.escape(step.id) + '"] button'); },
    /** Back returns a task to the hub. */
    async back() { return this.hub ? !this.busy && this.phase === "form" && this.step !== this.hub && this.go(this.hub, "back") : flowStepBack.call(this); },
    /** Opens the hub ("#tasks"), a task that is not blocked, or the review page once every required task is complete. */
    async goTo(id) {
      if (!this.hub) return flowStepGoTo.call(this, id);
      if (this.busy || this.phase !== "form") return false;
      if (id === this.hub.id) return this.go(this.hub, "back");
      const target = this.visibleSteps().find(step => step.id === id);
      return target && this.taskOpens(target) ? this.go(target, "forward") : false;
    },
    /** The hub is drawn afresh each time it opens, from the answers and the host's states. */
    renderStage() {
      if (this.hub && this.step === this.hub && this.phase === "form") {
        if (this.stage.firstChild !== this.hubNode) this.stage.replaceChildren(this.hubSection()); else this.paintHub();
      } else flowStepStage.call(this);
    },
    /** A task list has its hub instead of a rail; the hub follows the answers. It keeps the key of the visible steps too, so an
     *  answer that leaves them alone never repaints the page mid-click. */
    renderRail() {
      if (!this.hub) return flowStepRail.call(this);
      if (!this.root) return;
      this.railKey = this.visibleSteps().map(step => step.id).join();
      if (this.step === this.hub && this.phase === "form") this.paintHub();
    },
    tasks() { return this.visibleSteps().filter(step => step.type !== "review"); },
    counted(step) { return step.asks && !step.optional; },

    /** A task's state: blocked by the host, failing checks, needing action, complete, or not started. */
    taskState(step) {
      const host = this.stepStatus.get(step.id);
      if (host?.state === "blocked") return "blocked";
      if (this.stepErrorCount(step)) return "error";
      if (host?.state === "needsAction") return "needsAction";
      if (host?.state === "complete" || this.completed.has(step.id)) return "complete";
      return "notStarted";
    },
    taskOpens(step) { return step.type === "review" ? this.tasksReady() : this.taskState(step) !== "blocked"; },
    tasksReady() { return this.tasks().filter(step => this.counted(step)).every(step => this.taskState(step) === "complete"); },
    taskSubmitBlocked() { return !!this.hub && !this.tasksReady(); },
    /** Host task states gate both direct API submission and a review page already open. */
    async submit() {
      if (this.taskSubmitBlocked()) { this.announce(this.labels.flowTasksIncomplete); return null; }
      return flowTaskSubmit.call(this);
    },
    async validateAll(...args) {
      const result = await flowTaskValidate.apply(this, args);
      if (this.taskSubmitBlocked()) { result.valid = false; result.errors.push({ message: this.labels.flowTasksIncomplete }); }
      return result;
    },
    hubCounts() {
      const counted = this.tasks().filter(step => this.counted(step));
      return { done: counted.filter(step => this.taskState(step) === "complete").length, count: counted.length };
    },
    hubAnnouncement() { return fill(this.labels.flowTasksProgress, this.hubCounts()); },

    /** The hub: its title, the progress line with a bar under it (the line is what assistive technology reads), and the tasks. */
    hubSection() {
      const section = h("section", "cx-flow-step cx-flow-hub"), heading = h("h3", "cx-flow-step-title"), progress = h("p", "cx-flow-hub-progress"), bar = h("span", "cx-flow-hub-bar");
      heading.id = this.id + "-hub"; heading.tabIndex = -1; setText(heading, this.labels.flowTasks);
      section.setAttribute("aria-labelledby", heading.id);
      progress.id = this.id + "-hub-progress";
      bar.setAttribute("aria-hidden", "true");
      const lists = h("div", "cx-flow-task-groups");
      section.append(heading, progress, bar, lists);
      this.hubNode = section;
      this.paintHub();
      this.loadStatus();
      return section;
    },

    /** Draws the task rows from the current states; called again when an answer, a check or the host's status changes. */
    paintHub() {
      const section = this.hubNode;
      if (!section) return;
      const labels = this.labels, lists = section.querySelector(".cx-flow-task-groups"), groups = new Map();
      for (const step of this.tasks()) { const name = step.group || ""; if (!groups.has(name)) groups.set(name, []); groups.get(name).push(step); }
      const existing = new Map([...lists.children].map(group => [group._cxName, group]));
      const rows = new Map([...lists.querySelectorAll("[data-cx-task]")].map(row => [row.dataset.cxTask, row]));
      flowTaskOrder(lists, [...groups].map(([name, steps]) => {
        let group = existing.get(name);
        if (!group) {
          group = h("section", "cx-flow-task-group"); group._cxName = name;
          if (name) { const title = h("h4", "cx-flow-section-title"); title.id = this.id + "-tg-" + steps[0].id; setText(title, name); group.setAttribute("aria-labelledby", title.id); group.appendChild(title); }
          group.appendChild(h("ol", "cx-flow-task-list"));
        }
        flowTaskOrder(group.querySelector("ol"), steps.map(step => this.taskRow(step, rows.get(step.id))));
        return group;
      }));
      const counts = this.hubCounts();
      setText(section.querySelector(".cx-flow-hub-progress"), fill(labels.flowTasksProgress, counts));
      section.querySelector(".cx-flow-hub-bar").style.setProperty("--cx-flow-done", Math.round(counts.done / (counts.count || 1) * 100) + "%");
      const banner = this.reviewStep() ? null : this.banner;
      if (section._cxBanner !== banner) {
        section.querySelector(":scope > .cx-flow-answer-banner")?.remove();
        if (banner) section.appendChild(this.answerBanner());
        section._cxBanner = banner;
      }
      if (this.step === this.hub) this.renderActions();
    },

    taskRow(step, row) {
      const labels = this.labels, state = this.taskState(step), host = this.stepStatus.get(step.id);
      if (!row) {
        row = h("li", "cx-flow-task");
        const open = h("button", "cx-flow-task-open"), title = h("span", "cx-flow-task-title"), status = h("span", "cx-flow-task-state"), mark = h("span", "cx-flow-task-mark");
        const words = document.createTextNode(""), summary = h("span", "cx-flow-task-summary"), blockers = h("ul", "cx-flow-task-blockers");
        open.type = "button"; mark.setAttribute("aria-hidden", "true"); status.id = this.id + "-ts-" + step.id; summary.id = this.id + "-tsum-" + step.id;
        status.append(words); open.append(title); row.append(mark, open, status);
        open.addEventListener("click", () => { if (open.getAttribute("aria-disabled") !== "true") this.goTo(step.id).catch(error => this.report(error, "goTo")); });
        row._cx = { open, title, status, mark, words, summary, blockers };
      }
      const { open, title, status, mark, words, summary, blockers } = row._cx;
      row.dataset.cxTask = step.id; row.dataset.cxState = state;
      setText(title, step.title);
      words.nodeValue = state === "complete" ? labels.flowStepComplete : state === "error" ? fill(labels.flowStepErrors, { count: this.stepErrorCount(step) }) :
        state === "needsAction" ? labels.flowTaskNeedsAction : state === "blocked" ? labels.flowTaskBlocked : step.optional ? labels.flowStepOptional : labels.flowStepNotStarted;
      setText(mark, FLOW_TASK_MARKS[state]); row.toggleAttribute("data-cx-optional", !!step.optional);
      const notes = [status.id];
      if (host?.summary) { setText(summary, host.summary); if (summary.parentNode !== open) open.appendChild(summary); notes.push(summary.id); }
      else summary.remove();
      open.setAttribute("aria-describedby", notes.join(" "));
      if (state === "blocked") open.setAttribute("aria-disabled", "true"); else open.removeAttribute("aria-disabled");
      blockers.replaceChildren(...(host?.blockers || []).map(text => { const item = h("li"); setText(item, text); return item; }));
      if (blockers.children.length) { if (blockers.parentNode !== row) row.appendChild(blockers); } else blockers.remove();
      return row;
    },

    /** The hub's action: Review and submit (or Submit without a review page), open once the required tasks are complete. */
    hubActions() {
      const labels = this.labels, review = this.reviewStep(), go = h("button", "cx-flow-btn cx-primary cx-flow-next"), note = h("span", "cx-flow-hub-note");
      go.type = "button"; setText(go, review ? labels.flowTasksReview : this.model.submitLabel || labels.flowSubmit);
      note.id = this.id + "-hub-note";
      go.addEventListener("click", () => {
        if (!this.tasksReady()) { this.announce(labels.flowTasksIncomplete); return; }
        (review ? this.goTo(review.id) : this.submit()).catch(error => this.report(error, review ? "goTo" : "submit"));
      });
      this.actions.append(...[this.draftButton?.(), this.cancelButton?.()].filter(Boolean), note, h("span", "cx-flow-spacer"), go);
      this.hubAction = { go, note };
    },
    paintHubActions() {
      const { go, note } = this.hubAction, ready = this.tasksReady();
      setText(note, ready ? "" : this.labels.flowTasksIncomplete); note.hidden = ready;
      if (!ready) { go.setAttribute("aria-disabled", "true"); go.setAttribute("aria-describedby", note.id); }
      else { go.removeAttribute("aria-disabled"); go.removeAttribute("aria-describedby"); }
      go.disabled = !!this.busy;
      if (this.busy) go.setAttribute("aria-busy", "true"); else go.removeAttribute("aria-busy");
    },

    /** Asks the host for the tasks' states (hooks.status); a later answer replaces an earlier one. */
    loadStatus() {
      if (typeof this.hooks.status !== "function") return;
      this.statusController?.abort();
      const controller = this.statusController = new AbortController();
      this.timed("status", signal => this.hooks.status(this.getValues(), { signal }), controller).then(answer => {
        if (this.statusController !== controller || this.destroyed || answer.cancelled || answer.failed) return;
        if (!flowIs(answer.value)) { this.report(new Error("CanopyX: the status hook answers an object of step states."), "status"); return; }
        for (const [id, state] of Object.entries(answer.value)) if (this.model.steps.some(step => step.id === id)) {
          try { this.applyStepState(id, state); } catch (error) { this.report(error, "status"); }
        }
        if (!this.tasksReady()) this.retireOperation();
        this.paintHub();
      });
    },

    /** Sets a task's state as the host sees it (api.setStepState); null returns it to what the answers say. */
    setStepState(id, state) {
      if (!this.hub) flowFail("this flow does not use setStepState");
      if (!this.model.steps.some(step => step.id === id)) flowFail("there is no step '" + id + "'");
      this.applyStepState(id, state);
      if (!this.tasksReady()) this.retireOperation();
      if (this.step === this.hub) this.paintHub(); else this.renderRail();
    },
    applyStepState(id, state) {
      if (state === null) { this.stepStatus.delete(id); return; }
      const text = value => typeof value === "string" && /\S/.test(value) ? value.slice(0, 400) : null;
      if (!flowIs(state) || !FLOW_TASK_STATES.includes(state.state) || state.blockers !== undefined && !Array.isArray(state.blockers)) flowFail("a step state is { state: complete | needsAction | blocked | notStarted, summary, blockers }");
      this.stepStatus.set(id, { state: state.state, summary: text(state.summary), blockers: (state.blockers || []).map(text).filter(Boolean).slice(0, 10) });
    }
  });
