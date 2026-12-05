  // A row dialog edits a private copy. Only Done applies it, and closing returns focus to the caller.
  const flowRecordControl = instance => instance.control || instance.element;
  const flowRecordFocus = instance => instance.focus ? instance.focus() : flowRecordControl(instance).focus();

  const flowRecordErrorControl = instance => instance.describes || flowRecordControl(instance);
  const flowRecordParseIssue = instance => {
    const message = instance.error?.();
    return message ? { message } : null;
  };

  function flowRecordErrorMark() {
    let target, id;
    return (next, messageId) => {
      if (messageId === undefined) return target;
      if (target) {
        target.removeAttribute("aria-invalid");
        flowRecordDescribe(target, id, false);
      }
      target = next; id = messageId;
      if (target) {
        target.setAttribute("aria-invalid", "true");
        flowRecordDescribe(target, id, true);
      }
      return target;
    };
  }

  function flowRecordDescribe(target, id, show) {
    const ids = new Set((target.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean));
    if (show) ids.add(id); else ids.delete(id);
    if (ids.size) target.setAttribute("aria-describedby", [...ids].join(" ")); else target.removeAttribute("aria-describedby");
  }

  // A table that is wider than its field scrolls sideways in a labelled, focusable region. Overlay scrollbars give no cue
  // until the pointer moves, so a shaded edge marks each side that has more columns.
  function flowRecordScroller(label, table) {
    const frame = h("div", "cx-flow-records-frame"), scroller = h("div", "cx-flow-records-scroll");
    const start = h("div", "cx-flow-records-edge cx-flow-records-edge-start"), end = h("div", "cx-flow-records-edge cx-flow-records-edge-end");
    scroller.tabIndex = 0;
    scroller.setAttribute("role", "region"); scroller.setAttribute("aria-label", label);
    start.hidden = end.hidden = true;
    scroller.appendChild(table); frame.append(scroller, start, end);
    const edges = () => {
      const max = scroller.scrollWidth - scroller.clientWidth, at = Math.abs(scroller.scrollLeft);
      start.hidden = at <= 1; end.hidden = max - at <= 1;
    };
    scroller.addEventListener("scroll", edges, { passive: true });
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(edges);
      observer.observe(scroller); observer.observe(table);
    }
    return { frame, scroller };
  }

  function flowRecordDetails(host, context, field, rowNumber, current, view, save, closed, initialIssue) {
    const labels = view.labels, base = context.id, abort = new AbortController();
    const dialog = h("dialog", "cx-flow-record-dialog"), title = h("h2", "cx-flow-record-title"), list = h("div", "cx-flow-record-fields");
    const done = h("button", "cx-flow-btn cx-primary");
    title.id = base + "-title";
    const key = field.columns.find(column => column.key);
    setText(title, flowRecordKeyTitle(view, key, current) ||
      fill(field.nested ? labels.flowRecordCell : labels.flowRecordDetails, { row: rowNumber, column: field.label }));
    dialog.setAttribute("aria-labelledby", title.id);
    const record = context.recordState;
    const editors = field.columns.filter(column => !column.hidden).map(column => {
      const id = base + "-input-" + column.id;
      const cell = flowCellContext(context, field, column, id, flowRecordValue(current, column.id), abort.signal, () => {});
      const instance = column.type === "secret" ? flowRecordSecretEditor(cell, column, record, view) :
        column.type === "records" ? flowNestedRecordsInput(cell, column, view, record?.children[column.id], field.held) : flowRecordEditor(column, cell, labels);
      const item = h("div", "cx-flow-field"), label = h(instance.group ? "div" : "label", "cx-flow-label"), message = h("p", "cx-flow-error");
      const control = flowRecordControl(instance);
      label.id = base + "-label-" + column.id; setText(label, column.title);
      message.id = base + "-error-" + column.id; message.hidden = true;
      if (instance.group) {
        control.setAttribute("aria-labelledby", label.id);
        instance.amount?.setAttribute("aria-labelledby", label.id);
      } else {
        control.id = id; label.htmlFor = id;
      }
      item.append(label, instance.element, message); list.appendChild(item);
      const editor = { column, instance, message, openedValue: flowCellValue(column, instance), openedError: instance.error?.(), openedSecret: instance.getSecret?.(), openedState: instance.getRecordState?.(),
        mark: flowRecordErrorMark(), touched: false };
      for (const event of ["input", "change"]) instance.element.addEventListener(event, () => { editor.touched = true; }, { signal: abort.signal });
      return editor;
    });
    const paint = (editor, issue) => {
      const { instance, message, mark } = editor;
      setText(message, issue?.message || ""); message.hidden = !issue;
      const rowAction = instance.markIssue?.(issue, message);
      mark(issue && !rowAction ? flowRecordErrorControl(instance) : null, message.id);
      return rowAction;
    };
    // The reader's own issues are kept apart from a host's message, so one can come back when the other leaves, and a host's
    // message stays on its cell through a Done that the reader's own issues stop; only those stop it.
    let hostColumn = initialIssue?.host ? initialIssue.column : undefined, hostCell = initialIssue?.host ? initialIssue.cell : null;
    const report = (check, host = false) => {
      let first = null;
      for (const editor of editors) {
        const own = check(editor), issue = own || (!host && editor.column === hostColumn ? hostCell : null), rowAction = paint(editor, issue);
        if (!host) editor.local = own;
        if ((host ? issue : own) && !first) first = () => rowAction ? rowAction.focus() : flowRecordFocus(editor.instance);
      }
      first?.();
      return !first;
    };
    // A host's message for a cell of this row, put up or taken down while the dialog is open, changes only that cell.
    const hostIssue = issue => {
      for (const editor of editors) if (editor.column === issue?.column || editor.column === hostColumn) paint(editor, editor.column === issue?.column ? issue.cell : editor.local || null);
      hostColumn = issue?.column; hostCell = issue?.cell || null;
    };
    const dirty = () => editors.some(({ column, instance, openedValue, openedError, openedSecret, openedState }) =>
      !flowSameValue(openedValue, flowCellValue(column, instance)) || openedError !== instance.error?.() ||
      !flowSameValue(openedSecret, instance.getSecret?.()) || !flowSameValue(openedState, instance.getRecordState?.()));
    let confirmation = null;
    const dispose = () => {
      confirmation?.close();
      abort.abort(); editors.forEach(({ instance }) => instance.destroy?.());
      dialog.close(); dialog.remove();
    };
    const close = (apply, discard = false) => {
      if (apply && !context.readOnly) {
        const next = { ...current };
        const state = record && { ...record, edits: { ...record.edits }, children: { ...record.children } };
        for (const editor of editors) {
          const { column, instance, openedValue } = editor, value = flowCellValue(column, instance);
          if (instance.getSecret) {
            const secret = instance.getSecret();
            if (!flowSameValue(secret, editor.openedSecret)) {
              const baseline = flowRecordSecretState({ ...record, edits: {} }, column);
              if (flowSameValue(secret, baseline)) delete state.edits[column.id];
              else state.edits[column.id] = secret;
            }
            continue;
          }
          if (instance.getRecordState) state.children[column.id] = instance.getRecordState();
          // Compare editor values so stepping is saved without an input event and undo keeps the stored representation.
          const changed = !flowSameValue(openedValue, value);
          editor.touched ||= changed;
          if (changed && (value !== null || Object.hasOwn(current, column.id))) next[column.id] = value;
        }
        if (!save(next, editors, report, state)) return;
      } else if (!apply && !discard && !context.readOnly && dirty()) {
        const { prompt, keep } = flowRecordDiscard(dialog, base, labels, () => close(false, true));
        confirmation = prompt;
        prompt.showModal(); keep.focus();
        return;
      }
      dispose(); closed();
    };
    done.type = "button"; setText(done, labels.flowRecordDone);
    done.addEventListener("click", () => close(true));
    for (const event of ["input", "change", "focusout"]) dialog.addEventListener(event, event => event.stopPropagation());
    dialog.addEventListener("cancel", event => { event.preventDefault(); event.stopPropagation(); close(false); });
    // A one-line input's Enter saves this row, even inside another row's dialog.
    dialog.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing && event.target.tagName === "INPUT" && event.target.type !== "checkbox") {
        event.preventDefault(); event.stopPropagation(); close(true);
      }
    });
    const foot = h("div", "cx-flow-record-foot");
    if (!context.readOnly) {
      const cancel = h("button", "cx-flow-btn cx-flow-quiet");
      cancel.type = "button"; setText(cancel, labels.flowCancel); cancel.addEventListener("click", () => close(false));
      foot.appendChild(cancel);
    }
    foot.appendChild(done);
    dialog.append(title, list, foot);
    const open = () => {
      host.appendChild(dialog); dialog.showModal();
      if (!initialIssue || report(({ column }) => column === initialIssue.column ? initialIssue.cell : null, initialIssue.host)) flowRecordFocus(editors[0].instance);
    };
    return { dialog, dispose, open, hostIssue };
  }


  function flowRecordDiscard(dialog, id, labels, discard) {
    const prompt = h("dialog", "cx-flow-record-dialog cx-flow-record-discard"), question = h("h2", "cx-flow-record-title");
    const actions = h("div", "cx-flow-record-foot"), keep = h("button", "cx-flow-btn cx-primary"), drop = h("button", "cx-flow-btn cx-danger");
    const previous = document.activeElement;
    const resume = () => { prompt.close(); prompt.remove(); previous?.focus(); };
    question.id = id + "-discard";
    prompt.setAttribute("role", "alertdialog"); prompt.setAttribute("aria-labelledby", question.id);
    setText(question, labels.flowRecordDiscardQuestion);
    keep.type = drop.type = "button";
    setText(keep, labels.flowKeepEditing); setText(drop, labels.flowDiscard);
    keep.addEventListener("click", resume);
    drop.addEventListener("click", discard);
    prompt.addEventListener("cancel", event => { event.preventDefault(); event.stopPropagation(); resume(); });
    actions.append(keep, drop); prompt.append(question, actions); dialog.appendChild(prompt);
    return { prompt, keep };
  }
