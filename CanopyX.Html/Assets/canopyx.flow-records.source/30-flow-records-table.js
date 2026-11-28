  // ---------- the flow-records part: the table, its rows and a row's details ----------
  // The table scrolls sideways inside the field, never widening the page. When some columns are details, each row has an Edit
  // button that opens a modal dialog with every field of the row: the native dialog keeps focus inside, Done keeps the
  // changes, Escape discards them, and focus returns to the row's Edit button either way.
  function flowRecordsInput(context, field, view) {
    const labels = view.labels, group = h("div", "cx-flow-records"), table = h("table", "cx-flow-records-table"), head = h("thead"), body = h("tbody");
    const add = h("button", "cx-flow-btn cx-flow-list-add"), rows = [], max = field.items.max ?? 1000;
    const shown = field.columns.filter(column => !column.detail), details = shown.length < field.columns.length;
    let sequence = 0, open = null;
    group.setAttribute("role", "group");
    const headRow = h("tr");
    for (const column of shown) {
      const th = h("th"); th.scope = "col"; setText(th, column.title);
      if (column.width) th.style.width = column.width + "px";
      if (column.required) th.classList.add("cx-flow-records-required");
      headRow.appendChild(th);
    }
    const actions = h("th", "cx-flow-records-actions"), actionsText = h("span", "cx-sr-only");
    actions.scope = "col"; setText(actionsText, labels.flowRecordActions); actions.appendChild(actionsText);
    headRow.appendChild(actions); head.appendChild(headRow);
    table.append(head, body);
    const changed = () => group.dispatchEvent(new Event("change", { bubbles: true }));
    const control = instance => instance.control || instance.element;
    const focusCell = instance => instance.focus ? instance.focus() : control(instance).focus();
    const name = (instance, text) => { control(instance).setAttribute("aria-label", text); instance.amount?.setAttribute("aria-label", text); };

    const renumber = () => rows.forEach((row, index) => {
      row.cells.forEach(({ column, instance }) => name(instance, fill(labels.flowRecordCell, { column: column.title, row: index + 1 })));
      row.remove.setAttribute("aria-label", fill(labels.flowRecordRemove, { row: index + 1 }));
      row.edit?.setAttribute("aria-label", fill(labels.flowRecordEditRow, { row: index + 1 }));
    });
    const paintTools = () => { add.disabled = context.readOnly || rows.length >= max; };
    const mountCell = (row, cell, value) => {
      cell.instance?.destroy?.();
      cell.instance = flowRecordEditor(cell.column, flowCellContext(context, field, cell.column, context.id + "-r" + row.key + "-" + cell.column.id, value, row.abort.signal, changed), labels);
      cell.instance.amount?.removeAttribute("aria-labelledby");
      cell.td.replaceChildren(cell.instance.element);
    };
    const values = row => Object.fromEntries(field.columns.map(column => {
      const cell = row.cells.find(entry => entry.column === column);
      return [column.id, cell ? flowCellValue(cell.instance) : row.extra[column.id] ?? null];
    }));
    const destroyRow = row => { row.abort.abort(); row.cells.forEach(({ instance }) => instance.destroy?.()); };

    const addRow = (start, focus) => {
      const tr = h("tr", "cx-flow-records-row"), row = { tr, key: sequence++, cells: [], extra: {}, abort: new AbortController() };
      for (const column of field.columns) {
        const value = start?.[column.id] ?? null;
        if (column.detail) { row.extra[column.id] = value; continue; }
        const cell = { column, td: h("td"), instance: null };
        mountCell(row, cell, value);
        tr.appendChild(cell.td);
        row.cells.push(cell);
      }
      const cell = h("td", "cx-flow-records-actions"), remove = h("button", "cx-flow-icon-btn");
      if (details) {
        const edit = row.edit = h("button", "cx-flow-btn cx-flow-records-edit");
        edit.type = "button"; setText(edit, labels.flowRecordEdit); edit.setAttribute("aria-haspopup", "dialog");
        edit.addEventListener("click", () => openDetails(row));
        cell.appendChild(edit);
      }
      remove.type = "button"; setText(remove, "×"); remove.hidden = context.readOnly;
      remove.addEventListener("click", () => {
        const at = rows.indexOf(row);
        rows.splice(at, 1); destroyRow(row); tr.remove();
        renumber(); paintTools(); changed();
        // Focus moves to the row that took its place, or to Add when the table is empty.
        const next = rows[Math.min(at, rows.length - 1)];
        next ? focusCell(next.cells[0].instance) : add.focus();
      });
      cell.appendChild(remove); tr.appendChild(cell); row.remove = remove;
      rows.push(row); body.appendChild(tr);
      renumber(); paintTools();
      if (focus) focusCell(row.cells[0].instance);
      return row;
    };

    /** Opens a row's details: every column's editor under its label. */
    const openDetails = row => {
      const base = context.id + "-d" + row.key, current = values(row), abort = new AbortController();
      const dialog = open = h("dialog", "cx-flow-record-dialog"), title = h("h2", "cx-flow-record-title"), list = h("div", "cx-flow-record-fields"), done = h("button", "cx-flow-btn cx-primary");
      title.id = base + "-title"; setText(title, fill(labels.flowRecordDetails, { row: rows.indexOf(row) + 1 }));
      dialog.setAttribute("aria-labelledby", title.id);
      const editors = field.columns.map(column => {
        const id = base + "-input-" + column.id, instance = flowRecordEditor(column, flowCellContext(context, field, column, id, current[column.id], abort.signal, () => {}), labels);
        const item = h("div", "cx-flow-field"), label = h(instance.group ? "div" : "label", "cx-flow-label"), message = h("p", "cx-flow-error");
        label.id = base + "-label-" + column.id; setText(label, column.title);
        message.id = base + "-error-" + column.id; message.hidden = true;
        if (instance.group) {
          control(instance).setAttribute("aria-labelledby", label.id);
          instance.amount?.setAttribute("aria-labelledby", label.id);
        }
        else { control(instance).id = id; label.htmlFor = id; }
        item.append(label, instance.element, message); list.appendChild(item);
        const editor = { column, instance, message, touched: false };
        for (const event of ["input", "change"]) instance.element.addEventListener(event, () => { editor.touched = true; }, { signal: abort.signal });
        return editor;
      });
      const close = apply => {
        if (apply) {
          const next = { ...current };
          for (const { column, instance, touched } of editors) if (touched) next[column.id] = flowCellValue(instance);
          const restoresHeld = field.held && flowSameValue(rows.map(item => item === row ? next : values(item)), view.initialOf(field));
          for (const { column, instance, message, touched } of editors) {
            const check = touched || column.detail && column.required && flowEmpty(current[column.id]);
            const problem = check ? instance.error?.() || (!restoresHeld && flowRecordCellProblem(view, column, next[column.id])) : null;
            const target = instance.describes || control(instance);
            setText(message, problem || ""); message.hidden = !problem;
            if (problem) { target.setAttribute("aria-invalid", "true"); target.setAttribute("aria-describedby", message.id); } else { target.removeAttribute("aria-invalid"); target.removeAttribute("aria-describedby"); }
          }
          const failing = editors.find(editor => !editor.message.hidden);
          if (failing) { focusCell(failing.instance); return; }
          for (const { column, touched } of editors) {
            if (!touched) continue;
            const value = next[column.id];
            if (column.detail) row.extra[column.id] = value;
            else mountCell(row, row.cells.find(cell => cell.column === column), value);
          }
          if (editors.some(editor => editor.touched)) { renumber(); changed(); }
        }
        abort.abort(); editors.forEach(({ instance }) => instance.destroy?.());
        dialog.close(); dialog.remove(); open = null;
        row.edit.focus();
      };
      done.type = "button"; setText(done, labels.flowRecordDone);
      done.addEventListener("click", () => close(!context.readOnly));
      for (const event of ["input", "change", "focusout"]) dialog.addEventListener(event, event => event.stopPropagation());
      dialog.addEventListener("cancel", event => { event.preventDefault(); close(false); });
      // Enter in a one-line input keeps the details, as Done does, rather than submitting the page around the flow.
      dialog.addEventListener("keydown", event => { if (event.key === "Enter" && !event.isComposing && event.target.tagName === "INPUT" && event.target.type !== "checkbox") { event.preventDefault(); close(!context.readOnly); } });
      const foot = h("div", "cx-flow-record-foot"); foot.appendChild(done);
      dialog.append(title, list, foot);
      group.appendChild(dialog);
      dialog.showModal();
      focusCell(editors[0].instance);
    };

    for (const start of Array.isArray(context.value) ? context.value : []) addRow(start, false);
    add.type = "button"; setText(add, "+ " + labels.flowRecordAdd); add.setAttribute("aria-label", fill(labels.flowAddItem, { field: field.label })); add.hidden = context.readOnly;
    add.addEventListener("click", () => { addRow(null, true); changed(); });
    const empty = h("p", "cx-flow-records-empty"); setText(empty, labels.flowRecordsEmpty);
    const paintEmpty = () => { empty.hidden = rows.length > 0; table.hidden = !rows.length; };
    group.addEventListener("change", paintEmpty);
    paintEmpty();
    const scroller = h("div", "cx-flow-records-scroll"); scroller.appendChild(table);
    group.append(scroller, empty, add);
    paintTools();
    return { element: group, control: group, group: true,
      focus: () => rows[0] ? focusCell(rows[0].cells[0].instance) : add.focus(),
      // A cell that is not a value yet (text in a number cell, half a date) names its row and column.
      error: () => {
        for (const [index, row] of rows.entries()) for (const { instance } of row.cells) {
          const problem = instance.error?.();
          if (problem) return fill(labels.flowRecordProblem, { row: index + 1, message: problem });
        }
        return null;
      },
      getValue: () => rows.map(values),
      destroy: () => { open?.remove(); rows.forEach(destroyRow); } };
  }
