  // ---------- the flow-records part: the table, its rows and a row's details ----------
  // The table fits its field when the columns' minimums allow, and otherwise scrolls sideways inside it, never widening the page. When some columns are details, each row has an Edit
  // button that opens a modal dialog with every field of the row: the native dialog keeps focus inside, Done keeps the
  // changes, and Cancel or Escape asks before discarding changes. Closing returns focus to the row's Edit button.
  function flowRecordsInput(context, field, view) {
    const labels = view.labels, group = h("div", "cx-flow-records"), table = h("table", "cx-flow-records-table"), head = h("thead"), body = h("tbody");
    const add = h("button", "cx-flow-btn cx-flow-list-add"), rows = [], max = field.items.max ?? 1000;
    const shown = field.columns.filter(column => !column.detail && !column.hidden), secretRows = view.recordSecretRows.get(field.id);
    const details = field.columns.some(column => column.detail) || !!secretRows;
    const nestedColumns = field.columns.filter(column => column.type === "records");
    const preserve = nestedColumns.length || !!secretRows;
    let sequence = 0, markedIssue = null;
    const mark = flowRecordErrorMark();
    group.setAttribute("role", "group");
    const headRow = h("tr");
    for (const column of shown) {
      const th = h("th"); th.scope = "col"; setText(th, column.title);
      if (column.width) th.style.minInlineSize = column.width + "px";
      if (column.required) th.classList.add("cx-flow-records-required");
      headRow.appendChild(th);
    }
    const actions = h("th", "cx-flow-records-actions"), actionsText = h("span", "cx-sr-only");
    actions.scope = "col"; setText(actionsText, labels.flowRecordActions); actions.appendChild(actionsText);
    headRow.appendChild(actions); head.appendChild(headRow);
    table.append(head, body);
    const changed = () => group.dispatchEvent(new Event("change", { bubbles: true }));
    const name = (instance, text) => { flowRecordControl(instance).setAttribute("aria-label", text); instance.amount?.setAttribute("aria-label", text); };

    const focusRow = row => {
      const first = row.cells.find(cell => cell.column.type !== "secret");
      if (first) flowRecordFocus(first.instance); else row.edit.focus();
    };
    const paintSecret = (row, cell) => setText(cell.td, flowRecordSecretTitle(labels, flowRecordSecretState(row.state, cell.column)));
    const renumber = () => rows.forEach((row, index) => {
      row.cells.forEach(({ column, instance }) => instance && name(instance, fill(labels.flowRecordCell, { column: column.title, row: index + 1 })));
      row.remove.setAttribute("aria-label", fill(labels.flowRecordRemove, { row: index + 1 }));
      row.edit?.setAttribute("aria-label", fill(labels.flowRecordEditRow, { row: index + 1 }));
    });
    const paintSummary = row => {
      for (const [column, summary] of row.summaries) {
        // An empty list says nothing the Edit dialog doesn't, so only a list with rows shows its count beside the row.
        const count = row.extra[column.id]?.length ?? 0;
        summary.hidden = !count;
        setText(summary, fill(labels.flowRecordNestedCount, { column: column.title, count: flowRecordsCount(view, count) }));
      }
    };
    const paintTools = () => { add.disabled = context.readOnly || rows.length >= max; };
    const mountCell = (row, cell, value) => {
      cell.instance?.destroy?.();
      cell.instance = flowRecordEditor(cell.column, flowCellContext(context, field, cell.column, context.id + "-r" + row.key + "-" + cell.column.id, value, row.abort.signal, changed), labels);
      if (preserve) {
        cell.start = value;
        cell.openedValue = flowCellValue(cell.column, cell.instance);
      }
      cell.instance.amount?.removeAttribute("aria-labelledby");
      cell.td.replaceChildren(cell.instance.element);
    };
    const readCell = cell => {
      const value = flowCellValue(cell.column, cell.instance);
      // A visible editor can display a stored value differently, such as empty text. Keep it when the editor was left as it opened.
      return preserve && flowSameValue(value, cell.openedValue) ? cell.start : value;
    };
    const values = row => {
      const entries = field.columns.filter(column => column.type !== "secret").map(column => {
        const cell = row.cells.find(entry => entry.column === column);
        return [column.id, cell ? readCell(cell) : flowRecordValue(row.extra, column.id)];
      });
      // Keep omitted cells omitted in a stored row so an undone nested edit still exactly matches the baseline.
      return Object.fromEntries(row.start && preserve ? entries.filter(([id, value]) => value !== null || Object.hasOwn(row.start, id)) : entries);
    };
    const concealRow = row => { row.details?.dispose(); row.details = null; };
    const destroyRow = row => { concealRow(row); row.abort.abort(); row.cells.forEach(({ instance }) => instance?.destroy?.()); };

    const addRow = (start, focus, state) => {
      const tr = h("tr", "cx-flow-records-row"), row = { tr, start, state, key: sequence++, cells: [], extra: {}, summaries: new Map(), abort: new AbortController() };
      for (const column of field.columns) {
        const value = flowRecordValue(start, column.id);
        // Detail cells wait for the row's dialog; hidden ones only travel with the row.
        if (column.detail || column.hidden) { row.extra[column.id] = value; continue; }
        const cell = { column, td: h("td"), instance: null };
        if (column.type === "secret") paintSecret(row, cell); else mountCell(row, cell, value);
        tr.appendChild(cell.td);
        row.cells.push(cell);
      }
      const cell = h("td", "cx-flow-records-actions"), remove = h("button", "cx-flow-icon-btn");
      if (details) {
        const edit = row.edit = h("button", "cx-flow-btn cx-flow-records-edit");
        edit.type = "button"; setText(edit, labels.flowRecordEdit); edit.setAttribute("aria-haspopup", "dialog");
        edit.addEventListener("click", () => openDetails(row));
        cell.appendChild(edit);
        for (const column of nestedColumns) {
          const summary = h("span", "cx-flow-records-summary");
          row.summaries.set(column, summary);
        }
      }
      remove.type = "button"; setText(remove, "×"); remove.hidden = context.readOnly;
      remove.addEventListener("click", () => {
        const at = rows.indexOf(row);
        rows.splice(at, 1); destroyRow(row); tr.remove();
        renumber(); paintTools(); changed();
        // Focus moves to the row that took its place, or to Add when the table is empty.
        const next = rows[Math.min(at, rows.length - 1)];
        next ? focusRow(next) : add.focus();
      });
      cell.append(remove, ...row.summaries.values()); tr.appendChild(cell); row.remove = remove;
      paintSummary(row);
      rows.push(row); body.appendChild(tr);
      renumber(); paintTools();
      if (focus) focusRow(row);
      return row;
    };

    const openDetails = row => {
      const current = values(row), issue = markedIssue?.row === rows.indexOf(row) ? markedIssue : null;
      // Keep the modal out of the form subtree that moves when the rail changes layout.
      row.details = flowRecordDetails(view.root, { ...context, id: context.id + "-d" + row.key, recordState: row.state }, field, rows.indexOf(row) + 1, current, view,
        (next, editors, report, state) => {
          const restoresHeld = field.held && flowRowsMatch(field.columns, rows.map(item => item === row ? next : values(item)), view.initialOf(field));
          if (!report(({ column, instance, touched }) => {
            if (column.type === "secret") return flowRecordSecretIssue(view, column, flowRecordSecretState(state, column));
            const check = touched || column === issue?.column || column.detail && column.required && flowEmpty(flowRecordValue(current, column.id));
            return check ? flowRecordParseIssue(instance) ||
              (!restoresHeld && flowRecordCellIssue(view, column, flowRecordValue(next, column.id), nestedColumns.length > 0)) : null;
          })) return false;
          for (const { column, touched } of editors) {
            if (!touched || column.type === "secret") continue;
            const value = flowRecordValue(next, column.id);
            if (column.detail) row.extra[column.id] = value;
            else mountCell(row, row.cells.find(cell => cell.column === column), value);
          }
          const stateChanged = !flowSameValue(row.state, state);
          row.state = state;
          if (stateChanged || editors.some(editor => editor.touched)) {
            for (const cell of row.cells) if (cell.column.type === "secret") paintSecret(row, cell);
            paintSummary(row); renumber(); changed();
          }
          return true;
        }, () => { row.details = null; row.edit.focus(); }, issue);
      row.details.open();
    };

    for (const [index, start] of (context.value || []).entries()) addRow(start, false, secretRows?.[index]);
    add.type = "button"; setText(add, "+ " + labels.flowRecordAdd); add.setAttribute("aria-label", nestedColumns.length ? labels.flowRecordAdd : fill(labels.flowAddItem, { field: field.label })); add.hidden = context.readOnly;
    add.addEventListener("click", () => { addRow(null, true, secretRows ? flowRecordRowState(field.columns, [null], false)[0] : undefined); changed(); });
    const empty = h("p", "cx-flow-records-empty"); setText(empty, labels.flowRecordsEmpty);
    const paintEmpty = () => { empty.hidden = rows.length > 0; table.hidden = !rows.length; };
    group.addEventListener("change", paintEmpty);
    paintEmpty();
    const { frame } = flowRecordScroller(field.label, table);
    const parseIssue = () => {
      for (const [index, row] of rows.entries()) for (const { column, instance } of row.cells) {
        const issue = instance && flowRecordParseIssue(instance);
        if (issue) return flowRecordRowIssue(labels, index, column, issue);
      }
      return null;
    };
    const read = () => {
      const value = rows.map(values);
      // Undone edits give back the value the editor opened with, else the stored one, in the shape it came.
      const same = preserve ? [context.value, view.initialOf(field)].find(start => start && flowRowsMatch(field.columns, value, start)) : null;
      return same ? flowCopy(same) : value;
    };
    const markError = (message, messageId, correction) => {
      // A host's message for one cell marks that cell while the field shows it, in an open row dialog too, whatever another
      // editor holds.
      const host = view.hostCells.get(field.id);
      const hosted = message && host?.message === message && view.hostErrors.get(field.id) === message
        ? { row: host.row, column: field.columns.find(column => column.id === host.column), cell: { message: host.cell }, message, host: true } : null;
      let issue = hosted || message && parseIssue();
      for (const [index, row] of rows.entries()) row.details?.hostIssue(hosted?.row === index ? hosted : null);
      if (message && !issue) {
        const value = read();
        const held = view.heldProblem(field, value);
        issue = secretRows && flowRecordSecretsIssue(view, field.columns, value, rows.map(row => row.state)) ||
          (held ? flowRecordRowsIssue(view, field.columns, value, true, true) : flowRecordsIssue(view, field, value));
      }
      markedIssue = issue?.column && issue.message === message ? issue : null;
      const row = rows[markedIssue?.row], cell = row?.cells.find(item => item.column === markedIssue.column);
      const target = cell?.instance ? flowRecordErrorControl(cell.instance) : row?.edit;
      return mark(markedIssue ? correction || (target?.matches(":disabled") ? null : target) : null, messageId);
    };
    group.append(frame, empty, add);
    paintTools();
    return { element: group, control: group, group: true, markError,
      ownsFocus: target => rows.some(row => row.details?.dialog.contains(target)),
      focus: () => {
        const target = mark();
        if (target) target.focus();
        else if (rows[0]) focusRow(rows[0]);
        else add.focus();
      },
      error: () => parseIssue()?.message ?? null,
      getValue: read,
      getRecordState: secretRows ? () => rows.map(row => row.state) : undefined,
      conceal: () => rows.forEach(concealRow),
      destroy: () => { mark(null, ""); rows.forEach(destroyRow); } };
  }
