  // ---------- the flow-file part: the drop zone ----------
  // The native input stays in the tab order and carries the field's name, description and state; its visible label is the
  // choose button. Dropped files take the same path as chosen ones. A single-file field replaces its file; reading makes the
  // field busy (its error() names the files), so the step cannot move on or submit until every file is read.
  function flowFileInput(context, field, view) {
    const labels = view.labels, many = field.multiple, id = context.id + "-file";
    const zone = h("div", "cx-flow-file"), input = h("input", "cx-flow-file-input"), choose = h("label", "cx-flow-btn cx-flow-file-choose"), drop = h("span", "cx-flow-file-drop");
    const list = h("ul", "cx-flow-file-list");
    zone.setAttribute("role", "group");
    input.type = "file"; input.id = id; input.multiple = many; input.disabled = context.readOnly;
    if (field.accept.length) input.accept = field.accept.join(",");
    choose.htmlFor = id; choose.id = id + "-choose"; setText(choose, many ? labels.flowFileChooseMany : labels.flowFileChoose);
    setText(drop, many ? labels.flowFileDropMany : labels.flowFileDrop);
    input.setAttribute("aria-labelledby", context.id + "-label " + choose.id);
    const bar = h("div", "cx-flow-file-bar");
    bar.append(input, choose, drop);
    zone.append(bar, list);
    bar.hidden = !!context.readOnly;
    // Entries in the order chosen: { name, type, size, data } with data null while the file is read.
    let entries = (Array.isArray(context.value) ? context.value : []).map(item => ({ ...item }));
    const readers = new Map();
    // Tells the view directly: a read can finish after the reader went Back, while the step is out of the document.
    const changed = () => view.changed(field, "edit");
    const busy = () => { if (readers.size) zone.setAttribute("aria-busy", "true"); else zone.removeAttribute("aria-busy"); };

    const render = () => {
      list.replaceChildren(...entries.map(entry => {
        const item = h("li", "cx-flow-file-item"), name = h("span", "cx-flow-file-name"), size = h("span", "cx-flow-file-size");
        setText(name, entry.name); setText(size, flowBytesText(entry.size, labels, view.lang));
        item.append(name, size);
        if (!context.readOnly) {
          const remove = h("button", "cx-flow-icon-btn cx-flow-file-remove");
          remove.type = "button"; setText(remove, "×"); remove.setAttribute("aria-label", fill(labels.flowFileRemove, { file: entry.name }));
          remove.addEventListener("click", () => {
            const at = entries.indexOf(entry);
            forget(entry); entries = entries.filter(other => other !== entry); render();
            ((list.children[at] || list.children[at - 1])?.querySelector("button") || input).focus();
            changed();
          });
          item.appendChild(remove);
        }
        return item;
      }));
      list.hidden = !entries.length;
    };
    // Unregister before aborting: abort() fires loadend at once, and a registered reader would read that as a failed read.
    const forget = entry => { const reader = readers.get(entry); readers.delete(entry); busy(); reader?.abort(); };

    const read = (file, entry) => {
      const reader = new FileReader();
      readers.set(entry, reader); busy();
      reader.addEventListener("loadend", () => {
        if (readers.get(entry) !== reader) return;
        readers.delete(entry); busy();
        const url = typeof reader.result === "string" ? reader.result : null;
        if (reader.error || url === null) {
          // The answer changes without the file; clearing the message first keeps the change from checking the field over it.
          entries = entries.filter(other => other !== entry); render();
          view.setError(field, null);
          if (!readers.size) changed();
          refuse(fill(labels.flowFileUnreadable, { file: file.name }));
          return;
        }
        entry.data = url.slice(url.indexOf(",") + 1);
        if (!readers.size) changed();
      });
      reader.readAsDataURL(file);
    };

    const refuse = message => { view.setError(field, message); view.renderRail(); };
    /** Takes chosen or dropped files: all of them, or none with a message naming the first that cannot be added. */
    const add = files => {
      files = [...files];
      if (!files.length || context.readOnly) return false;
      const max = many ? field.items.max ?? FLOW_FILE_COUNT : 1, kept = many ? entries.length : 0;
      const refusal = !many && files.length > 1 || kept + files.length > max ? fill(labels.flowItemsMax, { field: field.label, max })
        : files.map(file => flowFileRefusal(field, file, labels, view.lang)).find(Boolean);
      if (refusal) { refuse(refusal); return false; }
      if (!many) { entries.forEach(forget); entries = []; }
      for (const file of files) {
        const entry = { name: file.name, type: file.type || "", size: file.size, data: null };
        entries.push(entry); read(file, entry);
      }
      render();
      return true;
    };

    // The input event before a choice says nothing yet, and a refused choice changes nothing: both stop here, so the field is
    // not checked again over the refusal's message.
    input.addEventListener("input", event => event.stopPropagation());
    input.addEventListener("change", event => { if (!add(input.files || [])) event.stopPropagation(); input.value = ""; });
    const over = on => zone.classList.toggle("cx-flow-file-over", on && !context.readOnly);
    zone.addEventListener("dragenter", event => { if (event.dataTransfer?.types?.includes("Files")) { event.preventDefault(); over(true); } });
    zone.addEventListener("dragover", event => { if (event.dataTransfer?.types?.includes("Files")) { event.preventDefault(); event.dataTransfer.dropEffect = context.readOnly ? "none" : "copy"; } });
    zone.addEventListener("dragleave", event => { if (!zone.contains(event.relatedTarget)) over(false); });
    zone.addEventListener("drop", event => {
      if (!event.dataTransfer?.files?.length) return;
      event.preventDefault(); over(false);
      if (add(event.dataTransfer.files)) changed();
    });
    render();

    return { element: zone, control: zone, group: true, describes: input, focus: () => input.focus(),
      error: () => readers.size ? fill(labels.flowFileReading, { file: entries.filter(entry => entry.data === null).map(entry => entry.name).join(", ") }) : null,
      getValue: () => entries.filter(entry => entry.data !== null).map(({ name, type, size, data }) => ({ name, type, size, data })),
      destroy: () => { const pending = [...readers.values()]; readers.clear(); for (const reader of pending) reader.abort(); } };
  }
