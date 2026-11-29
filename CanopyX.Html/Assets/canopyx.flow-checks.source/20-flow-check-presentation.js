  // Group adjacent checks under their declared heading, preserving the order of the document.
  function flowCheckGroups(checks, fallback) {
    const groups = [];
    for (const check of checks) {
      const heading = check.heading ?? fallback, last = groups.at(-1);
      if (last?.heading === heading) last.checks.push(check);
      else groups.push({ heading, checks: [check] });
    }
    return groups;
  }

  Object.assign(FlowView.prototype, {
    /** The blocks of a step's checks, built with the step and painted from the check state. */
    buildChecks(step, section) {
      for (const group of flowCheckGroups(step.checks, this.labels.flowChecks)) section.appendChild(this.checkBlock(group));
    },
    checkBlock(group) {
      const block = h("div", "cx-flow-checks"), title = h("h4", "cx-flow-section-title");
      title.id = this.id + "-c-" + group.checks[0].id; setText(title, group.heading);
      block.setAttribute("role", "group"); block.setAttribute("aria-labelledby", title.id);
      block.appendChild(title);
      for (const check of group.checks) {
        const item = h("div", "cx-flow-check-item"), head = h("div", "cx-flow-check-head"), run = h("button", "cx-flow-btn"), cancel = h("button", "cx-flow-btn cx-flow-quiet");
        const status = h("span", "cx-flow-check-status"), mark = h("span", "cx-flow-check-mark"), text = h("span"), message = h("p", "cx-flow-check-message"), details = this.checkDetails(check, "form");
        const ack = h("label", "cx-flow-switch cx-flow-check-ack"), box = h("input"), ackText = h("span");
        item.dataset.cxCheck = check.id;
        run.type = cancel.type = "button"; setText(run, check.label); setText(cancel, this.labels.flowCancel); cancel.hidden = true;
        status.setAttribute("role", "status"); mark.setAttribute("aria-hidden", "true"); status.append(mark, text);
        status.id = this.id + "-cs-" + check.id; run.setAttribute("aria-describedby", status.id);
        run.addEventListener("click", () => { if (!this.checkState.get(check.id)?.running) this.runCheck(check.id).catch(error => this.report(error, "check")); });
        cancel.addEventListener("click", () => { run.focus(); this.checkState.get(check.id)?.controller?.abort(); });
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
        item.append(message, details.panel, ack);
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
      if (state?.running) parts.run.setAttribute("aria-disabled", "true"); else parts.run.removeAttribute("aria-disabled");
      parts.cancel.hidden = !state?.running;
      parts.message.hidden = !result?.message || phase === "running"; setText(parts.message, result?.message || "");
      parts.details.update(phase === "running" ? null : result);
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
    checkDetails(check, context) {
      const panel = h("div", "cx-flow-check-detail-panel"), list = h("dl", "cx-flow-check-details");
      const pager = h("div", "cx-flow-check-pager"), range = h("span"), previous = h("button", "cx-flow-link"), next = h("button", "cx-flow-link");
      const labels = this.labels;
      list.id = this.id + "-details-" + context + "-" + check.id;
      range.setAttribute("role", "status");
      for (const [button, label] of [[previous, labels.flowCheckPreviousDetails], [next, labels.flowCheckNextDetails]]) {
        button.type = "button";
        setText(button, label);
        button.setAttribute("aria-label", check.label + ": " + label);
        button.setAttribute("aria-controls", list.id);
      }
      pager.append(range, previous, next);
      panel.append(pager, list);
      panel.hidden = true;
      let result, page = 0;
      const paint = () => {
        const rows = result?.details || [], first = page * FLOW_CHECK_PAGE_SIZE, last = Math.min(rows.length, first + FLOW_CHECK_PAGE_SIZE);
        panel.hidden = !rows.length;
        pager.hidden = rows.length <= FLOW_CHECK_PAGE_SIZE;
        this.paintCheckDetails(list, rows.slice(first, last));
        setText(range, pager.hidden ? "" : fill(labels.flowCheckDetailRange, { first: first + 1, last, count: rows.length }));
        previous.setAttribute("aria-disabled", String(first === 0));
        next.setAttribute("aria-disabled", String(last === rows.length));
      };
      previous.addEventListener("click", () => { if (page > 0) { page--; paint(); } });
      next.addEventListener("click", () => { if ((page + 1) * FLOW_CHECK_PAGE_SIZE < (result?.details.length || 0)) { page++; paint(); } });
      return { panel, update(answer) { if (result !== answer) { result = answer; page = 0; paint(); } } };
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

    /** Refresh the review in place so its check buttons and detail pager keep focus. */
    paintReview(check, ended, consentCleared) {
      if (this.step.type !== "review" || this.phase !== "form") return;
      this.reviewCheckRows?.();
      if (!consentCleared && check && this.checkOfferedOnReview(check)) this.announce(check.label + " · " + this.checkStatus(this.checkState.get(check.id)));
      if (ended) this.reviewRecheck?.();
    },

    /** The review page shows each current result, with its details spanning the width of the review. */
    reviewChecks(section) {
      const labels = this.labels, checks = this.model.checks.values();
      const painters = [];
      for (const group of flowCheckGroups(checks, labels.flowChecks)) {
        const block = h("section", "cx-flow-review-group cx-flow-review-checks"), heading = h("h4", "cx-flow-review-title"), list = h("dl", "cx-flow-answers");
        heading.id = this.id + "-rc-" + group.checks[0].id;
        setText(heading, group.heading);
        block.setAttribute("aria-labelledby", heading.id);
        const rows = [];
        for (const check of group.checks) {
          const row = h("div", "cx-flow-answer"), term = h("dt"), value = h("dd", "cx-flow-answer-value"), action = h("dd", "cx-flow-answer-action");
          const body = h("dd", "cx-flow-check-body"), details = this.checkDetails(check, "review");
          const again = h("button", "cx-flow-link cx-flow-check-again");
          setText(term, check.label);
          again.type = "button"; again.dataset.cxCheck = check.id; setText(again, labels.flowRunAgain);
          again.setAttribute("aria-label", labels.flowRunAgain + ", " + fill(labels.flowRunCheckAgain, { check: check.label }));
          again.addEventListener("click", () => { if (again.getAttribute("aria-disabled") !== "true" && !this.busy) this.runCheck(check.id).catch(error => this.report(error, "check")); });
          action.appendChild(again);
          body.appendChild(details.panel);
          row.append(term, value, action, body);
          list.appendChild(row);
          rows.push(() => {
            const offered = this.checkOfferedOnReview(check);
            if (!offered && row.contains(document.activeElement)) section._cxHeading?.focus({ preventScroll: true });
            row.hidden = !offered;
            if (!offered) return false;
            const state = this.checkState.get(check.id), result = state?.result, phase = flowCheckPhase(state);
            const current = result && phase === result.status;
            row.dataset.cxState = phase;
            setText(value, this.checkStatus(state) + (current && result.message ? " · " + result.message : ""));
            if (phase === "running") again.setAttribute("aria-disabled", "true"); else again.removeAttribute("aria-disabled");
            const hidden = !current || !result.details.length;
            if (hidden && body.contains(document.activeElement)) again.focus();
            body.hidden = hidden;
            details.update(current ? result : null);
            return true;
          });
        }
        painters.push(() => {
          let visible = false;
          for (const paint of rows) if (paint()) visible = true;
          block.hidden = !visible;
        });
        block.append(heading, list); section.appendChild(block);
      }
      this.reviewCheckRows = () => painters.forEach(paint => paint());
      this.reviewCheckRows();
    }
  });
