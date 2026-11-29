  // A row dialog edits a private copy. Only Done applies it, and closing returns focus to the caller.
  const flowRecordControl = instance => instance.control || instance.element;
  const flowRecordFocus = instance => instance.focus ? instance.focus() : flowRecordControl(instance).focus();

  function flowRecordDetails(host, context, field, rowNumber, current, view, save, closed) {
    const labels = view.labels, base = context.id, abort = new AbortController();
    const dialog = h("dialog", "cx-flow-record-dialog"), title = h("h2", "cx-flow-record-title"), list = h("div", "cx-flow-record-fields");
    const done = h("button", "cx-flow-btn cx-primary");
    title.id = base + "-title";
    setText(title, fill(field.nested ? labels.flowRecordCell : labels.flowRecordDetails, { row: rowNumber, column: field.label }));
    dialog.setAttribute("aria-labelledby", title.id);
    const editors = field.columns.map(column => {
      const id = base + "-input-" + column.id;
      const cell = flowCellContext(context, field, column, id, flowRecordValue(current, column.id), abort.signal, () => {});
      const instance = column.type === "records" ? flowNestedRecordsInput(cell, column, view) : flowRecordEditor(column, cell, labels);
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
      const editor = { column, instance, message, openedValue: flowCellValue(column, instance), touched: false };
      for (const event of ["input", "change"]) instance.element.addEventListener(event, () => { editor.touched = true; }, { signal: abort.signal });
      return editor;
    });
    const report = check => {
      for (const editor of editors) {
        const { instance, message } = editor, problem = check(editor);
        const target = instance.describes || flowRecordControl(instance);
        setText(message, problem || ""); message.hidden = !problem;
        if (problem) {
          target.setAttribute("aria-invalid", "true"); target.setAttribute("aria-describedby", message.id);
        } else {
          target.removeAttribute("aria-invalid"); target.removeAttribute("aria-describedby");
        }
      }
      const failing = editors.find(editor => !editor.message.hidden);
      if (failing) flowRecordFocus(failing.instance);
      return !failing;
    };
    const dispose = () => {
      abort.abort(); editors.forEach(({ instance }) => instance.destroy?.());
      dialog.close(); dialog.remove();
    };
    const close = apply => {
      if (apply && !context.readOnly) {
        const next = { ...current };
        for (const editor of editors) {
          const { column, instance, openedValue } = editor, value = flowCellValue(column, instance);
          // Compare editor values so stepping is saved without an input event and undo keeps the stored representation.
          const changed = !flowSameValue(openedValue, value);
          editor.touched ||= changed;
          if (changed && (value !== null || Object.hasOwn(current, column.id))) next[column.id] = value;
        }
        if (!save(next, editors, report)) return;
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
    if (!context.readOnly && (field.nested || field.columns.some(column => column.type === "records"))) {
      const cancel = h("button", "cx-flow-btn cx-flow-quiet");
      cancel.type = "button"; setText(cancel, labels.flowCancel); cancel.addEventListener("click", () => close(false));
      foot.appendChild(cancel);
    }
    foot.appendChild(done);
    dialog.append(title, list, foot); host.appendChild(dialog);
    dialog.showModal();
    flowRecordFocus(editors[0].instance);
    return dispose;
  }
