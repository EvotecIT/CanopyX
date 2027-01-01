  // ---------- flow: the layout, the step rail and the action bar (docs/flow.md#layouts) ----------
  // Wide hosts show a rail of numbered steps above (horizontal) or beside (vertical) the form; narrow hosts (below 640 px)
  // stack the steps and open the current one under its title. Only the current step uses the accent; complete steps carry a
  // quiet check and steps with errors a count. The rail is a nav with an ordered list; the stacked steps are a plain list.
  const FLOW_NARROW = 640;

  Object.assign(FlowView.prototype, {
    build() {
      const root = this.root = h("div", "cx-flow"), head = h("header", "cx-flow-head"), title = h("h2", "cx-flow-title");
      root.dataset.cxDensity = this.model.density;
      setText(title, this.model.title); title.id = this.id + "-title"; head.appendChild(title);
      if (this.model.description) { const description = h("p", "cx-flow-desc"); setText(description, this.model.description); head.appendChild(description); }
      // A host that already shows the title keeps it for screen readers only; a head with nothing else to show goes with it.
      if (this.model.hideTitle) (this.model.description ? title : head).classList.add("cx-sr-only");
      root.setAttribute("aria-labelledby", title.id); root.setAttribute("role", "group");
      this.layout = h("div", "cx-flow-layout");
      this.rail = h("div", "cx-flow-rail"); this.railList = h("ol", "cx-flow-marks"); this.rail.appendChild(this.railList);
      this.main = h("div", "cx-flow-main"); this.stage = h("div", "cx-flow-stage"); this.actions = h("div", "cx-flow-actions");
      this.actions.classList.toggle("cx-flow-actions-static", !this.model.stickyFooter);
      this.main.append(this.stage, this.actions);
      this.live = h("div", "cx-sr-only"); this.live.setAttribute("aria-live", "polite");
      this.layout.append(this.rail, this.main);
      root.append(head, this.layout, this.live);
      this.head = head;
      // A dialog or drawer flow opens from a launch button in the host (the flow-dialog part); an inline flow sits in the host.
      if (this.model.container !== "inline") this.buildContainer(); else this.host.appendChild(root);
      this.sizer = this.dialog || this.host;
      const signal = this.lifetime.signal;
      root.addEventListener("input", event => this.fieldEvent(event, "edit"), { signal });
      root.addEventListener("change", event => this.fieldEvent(event, "edit"), { signal });
      if (this.model.stickyFooter) this.stage.addEventListener("focus", event => {
        const target = event.target;
        global.requestAnimationFrame(() => {
          this.keepFocusAboveFooter(target);
          // WebKit can scroll after programmatic focus, once the first frame has run.
          global.requestAnimationFrame(() => this.keepFocusAboveFooter(target));
        });
      }, { capture: true, signal });
      root.addEventListener("focusout", event => this.fieldEvent(event, "blur"), { signal });
      root.addEventListener("keydown", event => this.key(event), { signal });
      this.keepPress(root, signal);
      this.narrow = false;
      if (global.ResizeObserver) { this.resize = new ResizeObserver(() => this.measure()); this.resize.observe(this.sizer); this.resize.observe(root); }
      global.addEventListener("resize", () => this.fitActions(), { signal });
      this.buildPresets?.();
      this.measure(true);
      this.render();
      this.startHostFeatures?.();
    },

    /**
     * Pins the action bar only while the form is taller than the area it scrolls in: in a form that fits, the buttons follow
     * the fields and never cover them. A padded scroll area would show the form below a pinned bar, so the bar covers that padding.
     */
    fitActions() {
      if (!this.model.stickyFooter) return;
      const area = this.dialog || scrollRoot(this.root), room = area ? area.clientHeight : global.innerHeight;
      if (area !== this.scrollArea) {
        if (this.scrollArea && this.scrollArea !== this.sizer) this.resize?.unobserve(this.scrollArea);
        this.scrollArea = area;
        if (area) this.resize?.observe(area);
      }
      this.actions.classList.toggle("cx-flow-actions-static", this.root.offsetHeight <= room);
      this.actions.style.setProperty("--cx-flow-actions-inset", area ? "-" + getComputedStyle(area).paddingBottom : "0px");
    },

    keepFocusAboveFooter(target) {
      if (document.activeElement !== target || target.closest(".cx-flow") !== this.root ||
          this.actions.hidden || getComputedStyle(this.actions).position !== "sticky") return;
      // Native record dialogs sit above the footer and scroll independently.
      const dialog = target.closest("dialog");
      if (dialog && !dialog.contains(this.actions)) return;
      // A choice card or checkbox row is what the reader sees of its hidden input, so the whole of it clears the footer.
      const shown = target.closest(".cx-flow-card,.cx-flow-radio,.cx-flow-check") || target;
      const field = shown.getBoundingClientRect(), footer = this.actions.getBoundingClientRect();
      if (field.left >= footer.right || field.right <= footer.left || field.bottom + 4 <= footer.top || field.top >= footer.bottom) return;
      // Reserve the measured footer height on this target's scroll area, including space for its focus ring.
      this.stage.style.setProperty("--cx-flow-focus-clearance", Math.ceil(footer.height + 4) + "px");
      shown.classList.add("cx-flow-focus-clearance");
      shown.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      shown.classList.remove("cx-flow-focus-clearance");
    },

    /** Leaving a field can move a button between pointerdown and click. Recover the click on that same button. */
    keepPress(root, signal) {
      let press = null;
      const clear = () => { press?.abort(); press = null; };
      const inside = (box, { clientX: x, clientY: y }) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      const layer = element => element.closest("dialog,[popover],[role=dialog],[role=alertdialog]");
      signal.addEventListener("abort", clear, { once: true });
      root.addEventListener("pointerdown", event => {
        if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
        clear();
        const button = event.target.closest?.("button");
        if (button?.closest(".cx-flow") !== root) return;
        // A disappearing message can shrink the Flow past the pointer. Track this press in its document or shadow root.
        const scope = root.getRootNode(), id = event.pointerId, box = button.getBoundingClientRect(), originalLayer = layer(button);
        const tracker = press = new AbortController();
        const capture = { signal: tracker.signal, capture: true };
        const matches = event => event.isTrusted && event.pointerId === id;
        let released = false;
        scope.addEventListener("pointerdown", event => { if (event.isTrusted) clear(); }, capture);
        scope.addEventListener("pointermove", event => { if (!released && matches(event) && !inside(box, event)) clear(); }, capture);
        scope.addEventListener("pointercancel", event => { if (matches(event)) clear(); }, capture);
        global.addEventListener("blur", clear, { signal: tracker.signal });
        scope.addEventListener("pointerup", event => {
          if (!matches(event)) return;
          if (!inside(box, event)) { clear(); return; }
          released = true;
          // Some browsers deliver a delayed click after touch. Retire the listeners even if no click arrives.
          const timeout = global.setTimeout(clear, 500);
          tracker.signal.addEventListener("abort", () => global.clearTimeout(timeout), { once: true });
        }, capture);
        scope.addEventListener("click", event => {
          if (!event.isTrusted || !event.detail) return;
          clear();
          if (!released || event.defaultPrevented || this.discardBar?.hidden === false && !this.discardBar.contains(button)) return;
          // Recover only an ancestor click. A native click reaching the button or its contents already activates it.
          if (button === event.target || !event.target.contains(button) || !root.contains(button) ||
              button.matches(":disabled,[aria-disabled=true]") || button.closest("[inert]") || !inside(box, event)) return;
          const now = button.getBoundingClientRect();
          if (!now.width || !now.height || inside(now, event) || getComputedStyle(button).visibility !== "visible") return;
          // Accept the Flow or uncovered space on an ancestor. A different panel or overlay may own the release point.
          const hit = scope.elementFromPoint?.(event.clientX, event.clientY);
          if (!hit || hit.closest(".cx-flow") !== root && !hit.contains(root) ||
              layer(hit) !== originalLayer || layer(button) !== originalLayer) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          button.click();
        }, capture);
      }, { signal, capture: true });
    },

    /**
     * Moves the form between the rail's layouts. A browser blurs the focused control while it is being moved, inside the move:
     * that is not the reader leaving a field, and painting for it would move the form a second time. render() restores focus.
     */
    moveMain(place) {
      const outer = this.moving;
      this.moving = true;
      try { place(); } finally { this.moving = outer; }
    },

    fieldEvent(event, source) {
      if (this.moving) return;
      const wrapper = event.target.closest?.("[data-cx-field]");
      const field = wrapper && this.model.fields.get(wrapper.dataset.cxField);
      if (!field || this.phase !== "form") return;
      // Leaving a field checks it; leaving one input of a group for another input of the same group does not.
      if (source === "blur") { if (this.fields.get(field.id)?.ownsFocus(event.relatedTarget)) return; this.changed(field, "blur"); this.checkField(field); return; }
      this.changed(field, source);
    },

    measure(first) {
      this.fitActions();
      const width = this.sizer.clientWidth || global.innerWidth, narrow = width < FLOW_NARROW;
      if (!first && width === this.width) return;
      // A wider host may fit the horizontal rail an automatic orientation gave up on; a narrower one may not fit it any more.
      const changed = narrow !== this.narrow || this.railTooWide && width > this.width;
      this.width = width; this.narrow = narrow;
      if (changed) { this.railTooWide = false; if (!first) this.render(); }
      else if (!first) this.fitRail();
    },

    /** The orientation in use: the stacked steps on narrow hosts, else the document's; auto takes the horizontal rail for up
     * to six steps whose titles fit the width, and the vertical rail otherwise. */
    orientation() {
      // A flow of one step needs no rail; its heading says what the step asks.
      if (this.visibleSteps().length <= 1) return "single";
      if (this.narrow) return "stack";
      return this.model.orientation === "auto" ? (this.visibleSteps().length > 6 || this.railTooWide ? "vertical" : "horizontal") : this.model.orientation;
    },

    /** An automatic horizontal rail whose step titles do not fit turns vertical rather than cutting them off. */
    fitRail() {
      if (this.model.orientation !== "auto" || this.railTooWide || this.orientation() !== "horizontal" || !this.rail.clientWidth) return;
      if (this.rail.scrollWidth > this.rail.clientWidth + 1) { this.railTooWide = true; this.render(); }
    },
    render() {
      // A repaint that moves the step (the stacked layout) keeps the reader's focus where it was.
      const scope = this.root.getRootNode(), active = scope.activeElement;
      // An answer that hides the current step moves the reader to the next visible step (or the last) before anything paints.
      const steps = this.visibleSteps();
      if (this.phase === "form" && this.step !== this.hub && !steps.includes(this.step)) {
        const from = this.step;
        this.step = steps.find(step => this.model.steps.indexOf(step) > this.model.steps.indexOf(from)) || steps[steps.length - 1];
        this.reviewStale = true;
        this.emit("flowStepChanged", { from: from.id, to: this.step.id }, "onStepChange");
      }
      const orientation = this.orientation();
      this.layout.className = "cx-flow-layout cx-flow-" + orientation;
      this.root.classList.toggle("cx-flow-narrow", this.narrow);
      // Only the horizontal and vertical rails are a navigation; a task list has its hub instead (the flow-tasks part).
      if (orientation === "horizontal" || orientation === "vertical") { this.rail.setAttribute("role", "navigation"); this.rail.setAttribute("aria-label", this.labels.flowSteps); }
      else { this.rail.removeAttribute("role"); this.rail.removeAttribute("aria-label"); }
      this.renderStage();
      this.renderRail();
      this.renderActions();
      this.fitRail();
      if (active && active !== scope.activeElement && active.isConnected && this.root.contains(active)) active.focus({ preventScroll: true });
    },

    /** One state for a visible step: current, complete, error, locked or incomplete. An optional step nobody filled or passed is incomplete. */
    stepState(step, steps) {
      if (this.phase !== "form") return "complete";
      if (step === this.step) return "current";
      const errors = this.stepErrorCount(step);
      if (errors) return "error";
      if (this.completed.has(step.id)) return this.untouched.has(step.id) ? "incomplete" : "complete";
      return this.reachable(step, steps) ? "incomplete" : "locked";
    },
    reachable(step, steps = this.visibleSteps()) {
      if (this.model.mode === "free") return true;
      for (const before of steps) { if (before === step) return true; if (before.asks && !this.completed.has(before.id)) return false; }
      return false;
    },

    renderRail() {
      if (!this.root) return;
      // A task list shows its hub instead (the flow-tasks part).
      const steps = this.visibleSteps(), stack = this.orientation() === "stack", labels = this.labels;
      if (!steps.includes(this.step)) this.step = steps.find(step => this.model.steps.indexOf(step) > this.model.steps.indexOf(this.step)) || steps[steps.length - 1];
      // The items stay while the visible steps stay, so a repaint during a click (a field checked as focus leaves it) never
      // moves the button being clicked or the stacked step that holds it.
      const key = steps.map(step => step.id).join();
      if (key !== this.railKey) {
        if (this.railList.contains(this.main)) this.moveMain(() => this.layout.appendChild(this.main));
        this.railKey = key; this.railItems = new Map();
        this.railList.replaceChildren(...steps.map(step => {
          const item = h("li", "cx-flow-mark"), button = h("button", "cx-flow-mark-btn");
          button.type = "button";
          button.addEventListener("click", () => { if (button.getAttribute("aria-disabled") !== "true" && step !== this.step) this.goTo(step.id).catch(error => this.report(error, "goTo")); });
          item.appendChild(button); this.railItems.set(step.id, item);
          return item;
        }));
      }
      steps.forEach((step, index) => {
        const state = this.stepState(step, steps), item = this.railItems.get(step.id), button = item.firstChild, number = h("span", "cx-flow-num");
        const text = h("span", "cx-flow-mark-text"), title = h("span", "cx-flow-mark-title"), note = h("span", "cx-flow-mark-state");
        item.dataset.cxState = state;
        setText(number, state === "complete" ? "✓" : state === "error" ? "!" : String(index + 1));
        number.setAttribute("aria-hidden", "true");
        setText(title, step.title || labels.flowReviewTitle);
        const errors = this.stepErrorCount(step);
        setText(note, state === "current" ? labels.flowStepCurrent : state === "error" ? fill(labels.flowStepErrors, { count: errors }) :
          state === "complete" ? labels.flowStepComplete : state === "locked" ? labels.flowStepLocked : step.optional ? labels.flowStepOptional : labels.flowStepNotStarted);
        note.className = "cx-flow-mark-state" + (state === "locked" || state === "incomplete" ? " cx-sr-only" : "");
        text.append(title, note);
        // Unchanged content stays: a press that started on it still ends in a click.
        const signature = state + "\u0000" + number.textContent + "\u0000" + note.textContent + "\u0000" + title.textContent;
        if (button._cxSignature !== signature) { button._cxSignature = signature; button.replaceChildren(number, text); }
        if (state === "current") button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current");
        if (state === "locked" || this.phase !== "form") button.setAttribute("aria-disabled", "true"); else button.removeAttribute("aria-disabled");
        if (stack && step === this.step && this.phase === "form" && this.main.parentNode !== item) this.moveMain(() => item.appendChild(this.main));
      });
      if (!stack && this.main.parentNode !== this.layout) this.moveMain(() => this.layout.appendChild(this.main));
      if (stack && this.phase !== "form" && this.main.previousSibling !== this.railList) this.moveMain(() => this.railList.after(this.main));
    },

    /** Whether the current step submits: the last visible step (a task list's review page, in the flow-tasks part). */
    lastStep() { const steps = this.visibleSteps(); return steps.indexOf(this.step) === steps.length - 1; },

    renderActions() {
      const labels = this.labels, at = this.visibleSteps().indexOf(this.step), last = this.lastStep();
      const submitting = last && (this.busy || !!this.pendingConsentSubmission);
      this.actions.hidden = this.phase !== "form";
      if (this.actions.hidden) { this.stepActions = null; this.actions.replaceChildren(); return; }
      // A repaint of the same step keeps its live buttons so the browser can complete a press already in progress.
      const previous = this.stepActions;
      if (previous?.step === this.step && previous.generation === this.generation && previous.revision === this.answerRevision && previous.last === last &&
          previous.at === at && previous.busy === this.busy && previous.submitting === submitting && previous.next.parentNode === this.actions) return;
      const back = h("button", "cx-flow-btn cx-flow-back"), next = h("button", "cx-flow-btn cx-flow-next cx-" + (last ? this.model.submitTone : "primary"));
      back.type = next.type = "button";
      setText(back, labels.flowBack); back.hidden = at <= 0;
      back.addEventListener("click", () => this.back().catch(error => this.report(error, "back")));
      setText(next, last ? this.model.submitLabel || labels.flowSubmit : labels.flowNext);
      next.addEventListener("click", () => (last ? this.submit() : this.next()).catch(error => this.report(error, last ? "submit" : "next")));
      if (this.busy) back.disabled = true;
      if (this.busy || submitting) { next.disabled = true; next.setAttribute("aria-busy", "true"); }
      if (submitting) setText(next, labels.flowSubmitting);
      const spacer = h("span", "cx-flow-spacer");
      // Save draft and Cancel sit in a quiet group beside Back (the flow-drafts and flow-dialog parts).
      this.actions.replaceChildren(back, ...[this.draftButton?.(), this.cancelButton?.()].filter(Boolean), spacer, next);
      this.stepActions = { step: this.step, generation: this.generation, revision: this.answerRevision, at, last, busy: this.busy, submitting, next };
    },

    key(event) {
      if (event.defaultPrevented || event.isComposing || this.phase !== "form") return;
      const target = event.target;
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && this.step.type === "review") { event.preventDefault(); this.submit().catch(error => this.report(error, "submit")); return; }
      // Enter in a single-line field moves on; text areas, lists, buttons and open suggestion lists keep their own Enter.
      if (event.key !== "Enter" || event.altKey || event.ctrlKey || event.shiftKey || target.tagName !== "INPUT" || /^(button|submit|checkbox|radio|file)$/.test(target.type) ||
          target.closest(".cx-flow-list,.cx-flow-records,.cx-flow-pick,.cx-flow-confirm") || !target.closest(".cx-flow-stage")) return;
      event.preventDefault();
      (this.lastStep() ? this.submit() : this.next()).catch(error => this.report(error, "next"));
    },

    announce(text) { setText(this.live, ""); setTimeout(() => setText(this.live, text), 30); }
  });
