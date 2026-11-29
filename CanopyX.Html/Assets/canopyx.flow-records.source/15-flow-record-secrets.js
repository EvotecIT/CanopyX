  // Keep ordinary answers and row editor state separate. A row's baseline address travels with the row, never with its current key or position.
  const flowHasRecordSecrets = columns => columns.some(column => column.type === "secret" ||
    column.type === "records" && flowHasRecordSecrets(column.columns));
  const flowSecretLists = columns => columns.filter(column => column.type === "records" && flowHasRecordSecrets(column.columns));

  const FLOW_BLANK_RECORD_KEY = /^[\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$/u;
  const flowRecordKey = (column, value) => column?.type === "duration" ? flowTicks(value) : value;

  function flowRecordKeys(columns, rows) {
    const key = columns.find(column => column.key);
    if (!key) return null;
    const keys = new Map();
    for (const [index, row] of rows.entries()) {
      const value = flowRecordValue(row, key.id), identity = flowRecordKey(key, value);
      if (!flowScalar(value) || typeof value === "string" && FLOW_BLANK_RECORD_KEY.test(value) || identity === null || keys.has(identity)) return false;
      keys.set(identity, index);
    }
    return keys;
  }

  function flowRecordRowState(columns, rows, original) {
    const nested = flowSecretLists(columns);
    const keys = original ? flowRecordKeys(columns, rows) : null;
    if (keys === false) flowFail("row keys must be nonblank and unique for records with secrets");
    const key = keys && columns.find(column => column.key);
    return rows.map((row, index) => ({
      from: original ? key ? { key: flowRecordValue(row, key.id) } : { index } : null,
      stored: [],
      edits: {},
      children: Object.fromEntries(nested.map(column =>
        [column.id, flowRecordRowState(column.columns, flowRecordValue(row, column.id) || [], original)]))
    }));
  }

  function flowReadRecordSecrets(doc, model) {
    const originals = model.recordOriginals = new Map(), indexes = new WeakMap();
    for (const field of model.fields.values()) {
      if (field.type !== "records" || !flowHasRecordSecrets(field.columns)) continue;
      const rows = model.initial && Object.hasOwn(model.initial, field.id) ? model.initial[field.id] || [] : [];
      originals.set(field.id, flowRecordRowState(field.columns, rows, true));
    }
    if (doc.storedRecordSecrets === undefined) return;
    const markers = doc.storedRecordSecrets;
    if (!Array.isArray(markers) || markers.length > 65536) flowFail("storedRecordSecrets must be a list of stored cells");
    const find = (columns, rows, address) => {
      flowKeys(address, ["index", "key"], "A record row address");
      if (Object.keys(address).length !== 1 || !rows?.length) return null;
      const key = columns.find(column => column.key);
      if (!indexes.has(rows)) indexes.set(rows, new Map(rows.map(row => [flowRecordAddressKey(key, row.from), row])));
      return indexes.get(rows).get(flowRecordAddressKey(key, address));
    };
    for (const marker of markers) {
      flowKeys(marker, ["field", "row", "column", "parent"], "A stored record secret");
      let columns = model.fields.get(marker.field)?.columns, rows = originals.get(marker.field);
      if (marker.parent !== undefined) {
        flowKeys(marker.parent, ["row", "column"], "A stored record secret parent");
        const parent = find(columns, rows, marker.parent.row);
        rows = parent?.children[marker.parent.column];
        columns = columns?.find(column => column.id === marker.parent.column && column.type === "records")?.columns;
      }
      const row = find(columns, rows, marker.row);
      if (!row || !columns?.some(column => column.id === marker.column && column.type === "secret") || row.stored.includes(marker.column))
        flowFail("a stored record secret must name a baseline row and secret column once");
      row.stored.push(marker.column);
    }
  }

  function flowRecordAddressKey(column, address) {
    if (column) return Object.hasOwn(address, "key") ? flowRecordKey(column, address.key) : null;
    return Object.hasOwn(address, "index") && Number.isInteger(address.index) ? address.index : null;
  }

  function flowRecordSecretState(row, column) {
    return row && Object.hasOwn(row.edits, column.id) ? row.edits[column.id] : row?.stored.includes(column.id) ?
      { state: column.keepWhenBlank ? "keep" : "clear" } : null;
  }

  function flowRecordSecretTitle(labels, state) {
    if (state?.state === "keep") return labels.flowRecordSecretStored;
    if (state?.state === "set") return labels.flowSecretSet;
    if (state?.state === "clear") return labels.flowRecordSecretClear;
    return labels.flowSecretNotSet;
  }

  function flowRecordSecretIssue(view, column, state) {
    if (state?.state === "keep") return null;
    const value = state?.value ?? null, labels = view.labels;
    const message = value?.length > 65536 ? fill(labels.gridEditMaxLength, { column: column.title, max: 65536 }) :
      formCheck(column.spec, value, "text", column.title, labels, String);
    return message ? { message } : null;
  }

  function flowRecordSecretEditor(context, column, row, view) {
    const labels = view.labels, before = flowRecordSecretState(row, column), stored = row?.stored.includes(column.id);
    const editor = flowSecretInput(context, { label: column.title, reveal: column.reveal }, view, false);
    const group = h("div", "cx-flow-record-secret"), select = h("select", "cx-flow-input");
    const status = h("span", "cx-flow-records-summary");
    editor.control.setAttribute("aria-label", column.title);
    select.setAttribute("aria-label", fill(labels.flowRecordSecretAction, { column: column.title }));
    setText(status, flowRecordSecretTitle(labels, before));
    status.setAttribute("role", "status");
    select.add(new Option(stored ? labels.flowRecordSecretKeep : labels.flowSecretNotSet, "keep"));
    select.add(new Option(labels.flowRecordSecretReplace, "set"));
    if (stored && !column.required) select.add(new Option(labels.flowRecordSecretClear, "clear"));
    select.value = before?.state === "clear" && column.required ? "set" : before?.state || "keep";
    let pending = before, mayRetain = before?.state === "set";
    const read = () => {
      const value = editor.getValue();
      if (value) return { state: "set", value };
      if (select.value === "set" && mayRetain) return before;
      if (select.value === "clear" || select.value === "set" && stored && !column.keepWhenBlank) return { state: "clear" };
      return stored ? { state: "keep" } : null;
    };
    const sync = () => {
      editor.element.hidden = context.readOnly || select.value !== "set";
      setText(status, flowRecordSecretTitle(labels, pending));
    };
    select.addEventListener("change", () => {
      mayRetain = select.value === "set" && pending === before && before?.state === "set";
      editor.clear(); pending = read(); sync();
      if (select.value === "set") editor.control.focus();
    });
    editor.control.addEventListener("input", () => {
      mayRetain = false; pending = read(); sync();
    });
    // A replacement remains in private state on reopen, with an empty password input.
    select.hidden = context.readOnly;
    group.append(status, select, editor.element); sync();
    return { element: group, control: group, group: true, describes: select,
      focus: () => (editor.element.hidden ? select : editor.control).focus(),
      getValue: () => null, getSecret: () => pending, destroy: editor.clear };
  }

  function flowRecordSecretsIssue(view, columns, rows, state) {
    if (flowRecordKeys(columns, rows) === false) return { message: view.labels.flowRecordSecretKeys };
    for (const [index, row] of rows.entries()) {
      for (const column of columns) {
        if (column.type === "secret") {
          const issue = flowRecordSecretIssue(view, column, flowRecordSecretState(state?.[index], column));
          if (issue) return flowRecordRowIssue(view.labels, index, column, issue);
        } else if (column.type === "records" && flowHasRecordSecrets(column.columns)) {
          const child = flowRecordSecretsIssue(view, column.columns, flowRecordValue(row, column.id) || [], state?.[index]?.children[column.id]);
          if (child) return flowRecordRowIssue(view.labels, index, column,
            { ...child, message: fill(view.labels.flowRecordNestedProblem, { column: column.title, message: child.message }) });
        }
      }
    }
    return null;
  }

  function flowRecordDraftRows(columns, rows, originals, mapping) {
    if (!Array.isArray(mapping) || rows.length !== mapping.length) flowFail("draft row mappings must match their records lists");
    const column = columns.find(column => column.key);
    const byAddress = new Map(originals.map(row => [flowRecordAddressKey(column, row.from), row])), claimed = new Set();
    const nested = flowSecretLists(columns);
    return mapping.map((entry, index) => {
      flowKeys(entry, ["from", "children"], "A draft row mapping");
      let original;
      if (entry.from !== undefined) {
        flowKeys(entry.from, ["index", "key"], "A draft row address");
        const key = flowRecordAddressKey(column, entry.from);
        original = byAddress.get(key);
        if (!original || Object.keys(entry.from).length !== 1 || claimed.has(key)) flowFail("a draft row has an invalid original address");
        claimed.add(key);
      }
      const incoming = entry.children === undefined ? {} : entry.children;
      flowKeys(incoming, nested.map(column => column.id), "Draft child row mappings");
      const children = Object.fromEntries(nested.map(column => {
        const rowsAt = flowRecordValue(rows[index], column.id) || [];
        return [column.id, flowRecordDraftRows(column.columns, rowsAt, original?.children[column.id] || [], Object.hasOwn(incoming, column.id) ? incoming[column.id] : [])];
      }));
      return { from: original?.from ?? null, stored: original?.stored ?? [], edits: {}, children };
    });
  }

  function* flowRecordSecretChanges(labels, columns, rows, originals, prefix = "") {
    const sources = new Map(originals.map(row => [row.from, row]));
    for (const [index, row] of rows.entries()) {
      const original = sources.get(row.from);
      sources.delete(row.from);
      for (const column of columns) {
        const name = () => fill(labels.flowRecordCell, { column: column.title, row: index + 1 });
        if (column.type === "records" && row.children[column.id]) {
          yield* flowRecordSecretChanges(labels, column.columns, row.children[column.id], original?.children[column.id] || [], prefix + name() + " · ");
        }
        if (column.type === "secret") {
          const state = flowRecordSecretState(row, column);
          if (state && state.state !== "keep") yield prefix + name() + " · " + flowRecordSecretTitle(labels, state);
        }
      }
    }
    for (const [index, row] of originals.entries()) {
      if (!sources.has(row.from)) continue;
      for (const column of columns) {
        const name = () => prefix + fill(labels.flowRecordCell, { column: column.title, row: index + 1 }) + " · ";
        if (row.stored.includes(column.id)) yield name() + labels.flowReviewRecordRemoved;
        if (column.type === "records" && row.children[column.id]) {
          yield* flowRecordSecretChanges(labels, column.columns, [], row.children[column.id], name());
        }
      }
    }
  }

  function flowRecordSecretReview(view, field) {
    const list = h("ul", "cx-flow-record-review"), labels = view.labels;
    let omitted = 0;
    for (const text of flowRecordSecretChanges(labels, field.columns, view.recordSecretRows.get(field.id), view.model.recordOriginals.get(field.id))) {
      if (list.childElementCount >= 40) { omitted++; continue; }
      const item = h("li");
      setText(item, text);
      list.appendChild(item);
    }
    if (omitted) {
      const item = h("li", "cx-flow-record-review-more");
      setText(item, fill(plural(labels.flowReviewRecordMoreColumns, omitted, view.lang), { count: omitted }));
      list.appendChild(item);
    }
    return list.childElementCount ? list : null;
  }

  function flowRecordSecretPayload(view, ids, draft = false) {
    const values = new Map(), states = {}, recordRows = {};
    const rowsOf = (columns, rows, prefix) => rows.map((row, index) => {
      const location = prefix + "/" + index, item = {};
      if (row.from) item.from = { ...row.from };
      for (const column of columns) {
        if (draft || column.type !== "secret") continue;
        const state = flowRecordSecretState(row, column);
        if (!state) continue;
        const id = location + "/" + column.id;
        states[id] = { state: state.state };
        if (state.value) values.set(id, state.value);
      }
      for (const column of flowSecretLists(columns)) {
        const children = row.children[column.id] || [];
        if (children.length) (item.children ??= {})[column.id] = rowsOf(column.columns, children, location + "/" + column.id);
      }
      return item;
    });
    for (const id of ids) {
      const rows = view.recordSecretRows.get(id), field = view.model.fields.get(id);
      if (rows && field && (draft || view.visible(field))) recordRows[id] = rowsOf(field.columns, rows, id);
    }
    return { values, states, recordRows };
  }
