  // A detail-only records cell uses a display table. Its child rows are edited one at a time, in stored order.
  function flowNestedRecordsInput(context, column, view) {
    const labels = view.labels, group = h("div", "cx-flow-records cx-flow-nested-records"), table = h("table", "cx-flow-records-table");
    const head = h("thead"), headings = h("tr"), body = h("tbody"), scroller = flowRecordScroller(column.title, table);
    const tools = h("div", "cx-flow-nested-tools"), count = h("span", "cx-flow-records-summary"), status = h("span", "cx-sr-only");
    const rows = [...(context.value || [])], field = { id: column.id, label: column.title, columns: column.columns, nested: true };
    let rowDialog = null, issue = null, issueId;
    const mark = flowRecordErrorMark();
    group.setAttribute("role", "group"); group.tabIndex = -1;
    table.setAttribute("aria-label", column.title);
    for (const child of column.columns) {
      const th = h("th"); th.scope = "col"; setText(th, child.title);
      if (child.width) th.style.minInlineSize = child.width + "px";
      headings.appendChild(th);
    }
    if (!context.readOnly) {
      const th = h("th"), text = h("span", "cx-sr-only");
      th.scope = "col"; setText(text, labels.flowRecordActions); th.appendChild(text); headings.appendChild(th);
    }
    head.appendChild(headings); table.append(head, body);
    const action = (text, name, activate, className = "cx-flow-icon-btn") => {
      const button = h("button", className);
      button.type = "button"; setText(button, text); button.setAttribute("aria-label", name);
      button.addEventListener("click", activate);
      return button;
    };
    const changed = () => {
      if (issue) {
        const next = flowRecordCellIssue(view, column, rows, true);
        const message = document.getElementById(issueId);
        if (message) { setText(message, next?.message || ""); message.hidden = !next; }
        const target = markIssue(next, issueId);
        group.toggleAttribute("aria-invalid", !!next && !target);
        if (next && !target) group.setAttribute("aria-invalid", "true");
        flowRecordDescribe(group, issueId, !!next && !target);
      }
      group.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const add = action("+ " + labels.flowRecordAdd, labels.flowRecordAdd, () => edit(rows.length, add), "cx-flow-btn");
    add.hidden = context.readOnly; add.setAttribute("aria-haspopup", "dialog");
    count.setAttribute("role", "status"); status.setAttribute("role", "status");
    tools.append(count, add); group.append(scroller, tools, status);
    const rowAction = (at, name) => body.rows[at]?.querySelector('[data-record-action="' + name + '"]:not(:disabled)');
    const markIssue = (next, id) => {
      issue = next; issueId = id;
      return mark(rowAction(issue?.row, "edit"), issueId);
    };
    const focus = () => {
      if (mark()) mark().focus();
      else if (group.hasAttribute("aria-invalid")) group.focus();
      else (rowAction(0, "edit") || (!add.disabled && !add.hidden ? add : group)).focus();
    };
    const edit = (at, trigger) => {
      const current = rows[at] ?? Object.fromEntries(column.columns.map(child => [child.id, null]));
      rowDialog = flowRecordDetails(group, { ...context, id: context.id + ":row" }, field, at + 1, current, view,
        (next, editors, report) => {
          if (!report(({ column: child, instance }) => flowRecordParseIssue(instance) || flowRecordCellIssue(view, child, flowRecordValue(next, child.id), true))) return false;
          if (at === rows.length || !flowSameValue(next, current)) {
            rows[at] = next; paint(); changed();
          }
          return true;
        }, () => {
          rowDialog = null;
          (trigger.isConnected && !trigger.disabled ? trigger : rowAction(at, "edit") || add).focus();
        }, issue?.row === at ? issue : null);
    };
    const move = (from, to, direction) => {
      [rows[from], rows[to]] = [rows[to], rows[from]];
      paint(); changed();
      (rowAction(to, direction) || rowAction(to, "edit")).focus();
      setText(status, fill(labels.flowRecordMoved, { row: numberFormat(view.lang, 0, 0).format(to + 1) }));
    };
    const paint = () => {
      const rendered = rows.map((row, index) => {
        const tr = h("tr"), names = { row: index + 1 };
        for (const child of column.columns) {
          const td = h("td");
          setText(td, flowCellDisplay(view, child, flowRecordValue(row, child.id)));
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
            rows.splice(index, 1); paint(); changed();
            (rowAction(Math.min(index, rows.length - 1), "edit") || add).focus();
          });
          buttons.append(editButton, remove, up, down); td.appendChild(buttons); tr.appendChild(td);
        }
        return tr;
      });
      body.replaceChildren(...rendered);
      if (issue) markIssue(issue, issueId);
      scroller.hidden = rows.length === 0;
      add.disabled = rows.length >= column.maxItems;
      const summary = flowRecordsCount(view, rows.length);
      if (count.textContent !== summary) setText(count, summary);
      setText(status, "");
    };
    paint();
    return { element: group, control: group, group: true, focus, markIssue,
      getValue: () => rows.length === 0 && context.value == null ? null : rows.slice(),
      destroy: () => rowDialog?.() };
  }
