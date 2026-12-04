  // A detail-only records cell uses a display table. Its child rows are edited one at a time, in stored order.
  function flowNestedRecordsInput(context, column, view, startState, held) {
    const labels = view.labels, group = h("div", "cx-flow-records cx-flow-nested-records"), table = h("table", "cx-flow-records-table");
    const head = h("thead"), headings = h("tr"), body = h("tbody"), { frame, scroller } = flowRecordScroller(column.title, table);
    const tools = h("div", "cx-flow-nested-tools"), count = h("span", "cx-flow-records-summary"), status = h("span", "cx-sr-only");
    const rows = [...(context.value || [])], field = { id: column.id, label: column.title, columns: column.columns, nested: true };
    const state = startState?.slice();
    let rowDialog = null, issue = null, issueMessage;
    const mark = flowRecordErrorMark();
    group.setAttribute("role", "group"); group.tabIndex = -1;
    table.setAttribute("aria-label", column.title);
    const cellText = (child, text) => {
      const content = h("span", "cx-flow-nested-cell");
      if (child.width) content.style.maxInlineSize = "max(var(--cx-size-240px)," + child.width + "px)";
      setText(content, text);
      return content;
    };
    for (const child of column.columns) {
      const th = h("th"); th.scope = "col"; th.appendChild(cellText(child, child.title));
      if (child.width) th.style.minInlineSize = child.width + "px";
      headings.appendChild(th);
    }
    if (!context.readOnly) {
      const th = h("th"), text = h("span", "cx-sr-only");
      th.scope = "col"; setText(text, labels.flowRecordActions); th.appendChild(text); headings.appendChild(th);
    }
    head.appendChild(headings); table.append(head, body);
    scroller.addEventListener("focusin", ({ target }) => {
      if (target.dataset.recordAction) target.scrollIntoView({ block: "nearest" });
    });
    const action = (text, name, activate, className = "cx-flow-icon-btn") => {
      const button = h("button", className);
      button.type = "button"; setText(button, text); button.setAttribute("aria-label", name);
      button.addEventListener("click", activate);
      return button;
    };
    const changed = () => {
      if (issue) {
        const next = flowRecordCellIssue(view, column, rows, true);
        setText(issueMessage, next?.message || ""); issueMessage.hidden = !next;
        markIssue(next, issueMessage);
      }
      group.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const add = action("+ " + labels.flowRecordAdd, labels.flowRecordAdd, () => edit(rows.length, add), "cx-flow-btn");
    add.hidden = context.readOnly; add.setAttribute("aria-haspopup", "dialog");
    count.setAttribute("role", "status"); status.setAttribute("role", "status");
    tools.append(count, add); group.append(frame, tools, status);
    const rowAction = (at, name) => body.rows[at]?.querySelector('[data-record-action="' + name + '"]:not(:disabled)');
    const markIssue = (next, message) => {
      issue = next; issueMessage = message;
      return mark(issue ? rowAction(issue.row, "edit") || group : null, message.id);
    };
    const focus = () => {
      (mark() || rowAction(0, "edit") || (!add.disabled && !add.hidden ? add : group)).focus();
    };
    const edit = (at, trigger) => {
      const current = rows[at] ?? Object.fromEntries(column.columns.filter(child => child.type !== "secret").map(child => [child.id, null]));
      const recordState = state && (state[at] || flowRecordRowState(column.columns, [current], false)[0]);
      rowDialog = flowRecordDetails(group, { ...context, id: context.id + ":row", recordState }, field, at + 1, current, view,
        (next, editors, report, nextState) => {
          // The parent validates the full answer before allowing its unchanged-held exemption.
          const unchangedHeld = held && flowSameValue(next, current) && !flowSameValue(nextState, recordState);
          if (!report(({ column: child, instance }) => child.type === "secret" ?
            flowRecordSecretIssue(view, child, flowRecordSecretState(nextState, child)) :
            flowRecordParseIssue(instance) || flowRecordCellIssue(view, child, flowRecordValue(next, child.id), true, unchangedHeld))) return false;
          if (at === rows.length || !flowSameValue(next, current) || !flowSameValue(recordState, nextState)) {
            rows[at] = next;
            if (state) state[at] = nextState;
            paint(); changed();
          }
          return true;
        }, () => {
          rowDialog = null;
          (trigger.isConnected && !trigger.disabled ? trigger : rowAction(at, "edit") || add).focus();
        }, issue?.row === at ? issue : null);
      rowDialog.open();
    };
    const move = (from, to, direction) => {
      [rows[from], rows[to]] = [rows[to], rows[from]];
      if (state) [state[from], state[to]] = [state[to], state[from]];
      paint(); changed();
      (rowAction(to, direction) || rowAction(to, "edit")).focus();
      setText(status, fill(labels.flowRecordMoved, { row: numberFormat(view.lang, 0, 0).format(to + 1) }));
    };
    const paint = () => {
      const rendered = rows.map((row, index) => {
        const tr = h("tr"), names = { row: index + 1 };
        for (const child of column.columns) {
          const td = h("td");
          const text = child.type === "secret" ? flowRecordSecretTitle(labels, flowRecordSecretState(state?.[index], child)) :
            flowCellDisplay(view, child, flowRecordValue(row, child.id));
          td.appendChild(cellText(child, text));
          tr.appendChild(td);
        }
        if (!context.readOnly) {
          const td = h("td"), buttons = h("div", "cx-flow-nested-actions");
          const editButton = action(labels.flowRecordEdit, fill(labels.flowRecordEditRow, names), () => edit(index, editButton), "cx-flow-btn");
          editButton.dataset.recordAction = "edit"; editButton.setAttribute("aria-haspopup", "dialog");
          const up = action("↑", fill(labels.flowRecordMoveUp, names), () => move(index, index - 1, "up"));
          const down = action("↓", fill(labels.flowRecordMoveDown, names), () => move(index, index + 1, "down"));
          up.dataset.recordAction = "up"; up.disabled = index === 0;
          down.dataset.recordAction = "down"; down.disabled = index + 1 === rows.length;
          const remove = action("×", fill(labels.flowRecordRemove, names), () => {
            rows.splice(index, 1); state?.splice(index, 1); paint(); changed();
            (rowAction(Math.min(index, rows.length - 1), "edit") || add).focus();
          });
          buttons.append(editButton, remove, up, down); td.appendChild(buttons); tr.appendChild(td);
        }
        return tr;
      });
      body.replaceChildren(...rendered);
      if (issue) markIssue(issue, issueMessage);
      frame.hidden = rows.length === 0;
      add.disabled = rows.length >= column.maxItems;
      const summary = flowRecordsCount(view, rows.length);
      if (count.textContent !== summary) setText(count, summary);
      setText(status, "");
    };
    paint();
    return { element: group, control: group, group: true, focus, markIssue,
      getRecordState: state ? () => state.slice() : undefined,
      getValue: () => rows.length === 0 && context.value == null ? null : rows.slice(),
      destroy: () => rowDialog?.dispose() };
  }
