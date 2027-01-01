  // ---------- the flow-records part: a cell's editor and its text ----------
  // Text, number, date, time, select and toggle cells use the forms part's editors. Records add three: a list (one item per
  // line), a duration (the flow's own number-and-unit input, seconds to days) and a byte size (a number and a binary unit:
  // 1 KB = 1,024 bytes, flowBytesUnit in 30-flow-fields.js). A starting value the reader leaves as it is comes back exactly as it came.
  /** A cell's value as text, as the editors receive it (context.text). */
  function flowCellText(column, value, labels, lang) {
    if (value == null) return "";
    switch (column.type) {
      case "number": return numberFormat(lang, 0, 20).format(value);
      case "byteSize": return flowBytesText(value, labels, lang);
      case "select": return column.options.find(option => option.value === value)?.label ?? String(value);
      case "list": return value.map(item => column.options.find(option => option.value === item)?.label ?? item).join(", ");
      case "records": return "";
      default: return String(value);
    }
  }

  /** A cell's value as readers see it, worded as the review page words a field's. */
  function flowCellDisplay(view, column, value) {
    if (value == null) return "";
    switch (column.type) {
      case "toggle": return value ? view.labels.flowOn : view.labels.flowOff;
      case "date": return flowDate(view, value + "T00:00:00Z", { dateStyle: "medium", timeZone: "UTC" });
      case "duration": return flowWords(view, flowSeconds(value));
      default: return flowCellText(column, value, view.labels, view.lang);
    }
  }

  // A byte size: a number and a binary unit (B to TB), stored as whole bytes.
  function flowBytesInput(context, labels) {
    const group = h("div", "cx-flow-duration cx-flow-bytes"), amount = h("input", "cx-flow-input cx-flow-amount"), unit = h("select", "cx-flow-input cx-flow-unit");
    group.setAttribute("role", "group");
    amount.type = "text"; amount.inputMode = "decimal"; amount.autocomplete = "off"; amount.readOnly = context.readOnly; unit.disabled = context.readOnly;
    unit.setAttribute("aria-label", labels.flowUnit);
    for (const [name, size] of FLOW_BYTE_UNITS) unit.add(new Option(labels["flowUnit" + name], String(size)));
    const value = context.value, start = value == null ? FLOW_BYTE_UNITS[2] : flowBytesUnit(value, true);
    unit.value = String(start[1]);
    if (value != null) amount.value = numberFormat(context.locale, 0, 2).format(value / start[1]);
    group.append(amount, unit);
    const shown = amount.value + "|" + unit.value, read = () => amount.value.trim() === "" ? null : editParseNumber(amount.value, context.locale);
    const bytes = () => { const number = read(); return number === null ? null : number * Number(unit.value); };
    return { element: group, control: group, group: true, amount, describes: amount, focus: () => amount.focus(),
      error: () => editNumberError(amount.value, context) || read() !== null && !(read() >= 0 && Number.isSafeInteger(bytes())) ? fill(labels.gridEditNumber, { column: context.column.title }) : null,
      getValue: () => amount.value + "|" + unit.value === shown ? value ?? null : bytes() };
  }

  // A list: one item per line; blank lines are dropped and no items is an empty cell.
  function flowListCell(context, labels) {
    const area = h("textarea", "cx-flow-records-list");
    area.rows = 2; area.value = (context.value || []).join("\n"); area.readOnly = context.readOnly; area.placeholder = labels.flowRecordListHint;
    const shown = area.value;
    return { element: area, control: area, getValue: () => {
      if (area.value === shown) return context.value;
      const items = area.value.split("\n").map(item => item.trim()).filter(Boolean);
      return items.length ? items : null;
    } };
  }

  // A list with options: a check box each, in the options' order. A stored item that isn't among them has a box too, so it is seen.
  function flowListChoice(context) {
    const group = h("div", "cx-flow-records-choices"), start = context.value || [];
    group.setAttribute("role", "group");
    const unknown = start.filter(item => !context.options.some(option => option.value === item)).map(item => ({ value: item, label: String(item) }));
    const boxes = [...context.options, ...unknown].map(option => {
      const label = h("label", "cx-flow-records-choice"), box = h("input"), text = h("span");
      box.type = "checkbox"; box.checked = start.includes(option.value); box.disabled = context.readOnly;
      setText(text, option.label); label.append(box, text); group.appendChild(label);
      return { value: option.value, box, was: box.checked };
    });
    return { element: group, control: group, group: true, describes: boxes[0].box, focus: () => boxes[0].box.focus(), getValue: () => {
      if (boxes.every(item => item.box.checked === item.was)) return context.value;
      const items = boxes.filter(item => item.box.checked).map(item => item.value);
      return items.length ? items : null;
    } };
  }

  /** The editor of one cell; the caller names it (a table cell by its column and row, the details by a label). */
  function flowRecordEditor(column, context, labels) {
    const instance = column.type === "list" ? column.options.length ? flowListChoice(context) : flowListCell(context, labels) : column.type === "byteSize" ? flowBytesInput(context, labels) :
      column.type === "duration" ? flowDurationInput(context, { units: ["seconds", "minutes", "hours", "days"], label: column.title }, labels) : EDIT_EDITORS[column.type].create(context);
    const control = instance.control || instance.element;
    if (column.type === "toggle" && context.value == null) {
      control.indeterminate = true;
      const read = instance.getValue;
      instance.getValue = () => control.indeterminate ? null : read();
    }
    if (!instance.group) control.classList.add("cx-flow-input");
    if (context.readOnly && !instance.group) { control.disabled = control.tagName === "SELECT" || control.type === "checkbox"; control.readOnly = true; }
    return instance;
  }

  /** The editor context of one cell (docs/editing.md#custom-editors), as grid editing gives one, in mode "flow". */
  function flowCellContext(context, field, column, id, value, signal, changed) {
    const labels = context.labels;
    return Object.freeze({ id, value, text: flowCellText(column, value, labels, context.locale), readOnly: context.readOnly,
      row: Object.freeze({ id: field.id, cells: Object.freeze({}) }), column: Object.freeze({ id: column.id, title: column.title, kind: flowRecordRanged(column.type) ? "number" : "text" }),
      editor: Object.freeze({ type: column.type }), options: column.options.length ? column.options : null, rules: column.spec.rules, labels, locale: context.locale,
      timeZone: "utc", mode: "flow", initial: undefined, signal, lookupMinLength: 1, commit: changed, cancel: () => {}, lookup: () => [], remember: changed });
  }

  /** An empty editor's answer is null; a select may have an explicit empty-string option. */
  const flowCellValue = (column, instance) => {
    const value = instance.getValue();
    return value === undefined || value === "" && column.type !== "select" ? null : value;
  };
