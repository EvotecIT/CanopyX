  // ---------- the flow-records part: records fields, rows of typed cells edited as a small table (docs/flow.md#records-fields) ----------
  // Each cell uses the forms part's editor for its column type, as grid editing does, plus the list, duration and byte-size
  // editors records add (20-flow-records-editors.js), so a records field needs no grid runtime and works on a flow-only page.
  // Rows are added and removed with buttons; the value is a list of { column: value }. Every cell's control is named
  // "<column>, row <n>", so a reader always knows where they are. Detail columns show only in a row's details dialog.
  const FLOW_PART_LABELS = {
    flowRecordActions: "Actions",
    flowRecordCell: "{column}, row {row}",
    flowRecordRemove: "Remove row {row}",
    flowRecordAdd: "Add row",
    flowRecordsEmpty: "No rows yet.",
    flowRecordProblem: "Row {row}: {message}",
    flowRecordsCount: "[one]{count} row[other]{count} rows",
    flowRecordEdit: "Edit",
    flowRecordEditRow: "Edit row {row}",
    flowRecordDetails: "Row {row}",
    flowRecordDone: "Done",
    flowRecordDiscardQuestion: "Discard changes to this row?",
    flowRecordNestedCount: "{column}: {count}",
    flowRecordNestedProblem: "{column}: {message}",
    flowRecordMoveUp: "Move row {row} up",
    flowRecordMoveDown: "Move row {row} down",
    flowRecordMoved: "Moved to row {row}.",
    flowReviewRecordAdded: "Added",
    flowReviewRecordRemoved: "Removed",
    flowReviewRecordMoved: "Moved from row {from} to {to}",
    flowReviewRecordNow: "Now: {value}",
    flowReviewRecordValueChanged: "Stored value changed",
    flowReviewRecordMoreRows: "[one]{count} more changed row omitted[other]{count} more changed rows omitted",
    flowReviewRecordMoreColumns: "[one]{count} more changed column omitted[other]{count} more changed columns omitted",
    flowRecordSecretStored: "Stored",
    flowRecordSecretKeep: "Keep stored value",
    flowRecordSecretReplace: "Replace",
    flowRecordSecretClear: "Clear",
    flowRecordSecretAction: "Action for {column}",
    flowRecordSecretKeys: "Row keys must be nonblank and unique for records with secrets.",
    flowRecordListHint: "One per line",
    flowUnitBytes: "B", flowUnitKilobytes: "KB", flowUnitMegabytes: "MB", flowUnitGigabytes: "GB", flowUnitTerabytes: "TB"
  };
  Object.assign(FLOW_LABELS, FLOW_PART_LABELS);
  const FLOW_RECORD_TYPES = ["text", "number", "date", "time", "select", "toggle", "list", "duration", "byteSize", "records", "secret"];
  const FLOW_NESTED_RECORDS_MAX = 100;
  const FLOW_HELD_RECORDS_MAX = 10000;
  // Across all rows of one answer, and of a held stored one, as the server counts them.
  const FLOW_NESTED_TOTAL_MAX = 20000, FLOW_HELD_NESTED_TOTAL_MAX = 100000;
  const flowRecordRanged = type => type === "number" || type === "byteSize";

  /** The columns of a records field: a typed cell each, with the forms part's checks. */
  function flowRecordColumns(raw, bad, nested = false) {
    // Up to 16 columns in the table, and up to 32 detail columns besides them that show only in a row's details.
    const details = Array.isArray(raw) ? raw.filter(column => column?.detail === true).length : 0;
    if (!Array.isArray(raw) || !raw.length || raw.length - details > 16 || details > 32) bad("needs 1 to 16 table columns and at most 32 detail columns");
    const ids = new Set();
    let hasKey = false;
    const columns = raw.map(column => {
      flowKeys(column, ["id", "title", "type", "required", "detail", "key", "options", "validation", "width", "columns", "maxItems", "keepWhenBlank", "reveal"], "A records column");
      const id = flowName(column.id, "A column id"), type = column.type ?? "text", rules = column.validation ?? {};
      if (ids.has(id)) bad("has two columns named " + id);
      ids.add(id);
      if (!FLOW_RECORD_TYPES.includes(type)) bad("has a column of an unknown type");
      const detail = flowFlag(column.detail, "detail"), key = flowFlag(column.key, "key");
      if (key) {
        if (type === "list" || type === "records") bad("needs a scalar column as its row key");
        if (type === "secret") bad("cannot use a secret column as its row key");
        if (hasKey) bad("has more than one row key column");
        hasKey = true;
      }
      if (type === "records" && (nested || !detail)) bad("needs records columns as details and cannot nest records again");
      if (nested && detail) bad("has detail sub-columns");
      if (type !== "records" && (column.columns !== undefined || column.maxItems !== undefined)) bad("only records columns take sub-columns and an item limit");
      if (type !== "secret" && (column.keepWhenBlank !== undefined || column.reveal !== undefined)) bad("only secret columns take secret options");
      const keepWhenBlank = column.keepWhenBlank === undefined || flowFlag(column.keepWhenBlank, "keepWhenBlank"),
        reveal = column.reveal === undefined || flowFlag(column.reveal, "reveal");
      const maxItems = column.maxItems !== undefined ? column.maxItems : FLOW_NESTED_RECORDS_MAX;
      if (type === "records" && (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > 1000)) bad("needs a records column limit of 1 to 1000 items");
      const subColumns = type === "records" ? flowRecordColumns(column.columns, bad, true) : null;
      flowKeys(rules, ["min", "max", "minLength", "maxLength", "pattern", "message"], "The validation of column " + id);
      if ((rules.min !== undefined || rules.max !== undefined) && !flowRecordRanged(type) || [rules.minLength, rules.maxLength, rules.pattern].some(value => value !== undefined) && !["text", "secret"].includes(type)) bad("has checks its column type does not take");
      if (type === "byteSize" && [rules.min, rules.max].some(bound => bound !== undefined && !(bound >= 0))) bad("needs a byte-size range of zero or more bytes");
      if ((column.options !== undefined) !== (type === "select") || type === "select" && !(Array.isArray(column.options) && column.options.length)) bad("needs options as a select column only");
      if (column.width !== undefined && (!Number.isInteger(column.width) || column.width < 60 || column.width > 480)) bad("needs a column width of 60 to 480 pixels");
      const required = flowFlag(column.required, "required"), shared = formRuleSpec({}, { required, min: rules.min, max: rules.max, minLength: rules.minLength, maxLength: rules.maxLength,
        pattern: rules.pattern, message: rules.message }, bad);
      return Object.freeze({ id, title: flowString(column.title, 200, "A column title", true), type, required, detail, key, keepWhenBlank, reveal, columns: subColumns, maxItems, width: column.width ?? null,
        options: type === "select" ? flowOptions(column.options, bad) : [], spec: Object.freeze({ id, pattern: shared.pattern, rules: shared.rules }) });
    });
    if (columns.every(column => column.detail)) bad("needs at least one column in the table");
    return columns;
  }

  /** Whether one cell value fits its records column; a held stored cell may also be a select value outside the options, longer text or a held list. */
  function flowCellFits(column, value, held) {
    if (value === null) return true;
    if (held && (column.type === "select" ? flowScalar(value) : column.type === "list" ? flowFits(column, value, true) : column.type === "text" && typeof value === "string")) return true;
    switch (column.type) {
      case "number": return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
      case "byteSize": return Number.isSafeInteger(value) && value >= 0;
      case "toggle": return typeof value === "boolean";
      case "date": return flowFits({ type: "date" }, value);
      case "time": return flowFits({ type: "time" }, value);
      case "duration": return flowSeconds(value) !== null;
      case "list": return Array.isArray(value) && value.length <= 1000 && value.every(item => typeof item === "string" && item.length <= 4096);
      case "select": return column.options.some(option => option.value === value);
      case "records": return flowRecordRowsFit(column.columns, value, held ? FLOW_HELD_RECORDS_MAX : column.maxItems, held);
      default: return typeof value === "string" && value.length <= 4096;
    }
  }

  const flowRecordValue = (row, id) => row && Object.hasOwn(row, id) ? row[id] ?? null : null;

  function flowRecordRowsFit(columns, value, max, held) {
    return Array.isArray(value) && value.length <= max && value.every(row => flowIs(row) &&
      Object.keys(row).every(key => columns.some(column => column.id === key && column.type !== "secret")) &&
      columns.every(column => flowCellFits(column, flowRecordValue(row, column.id), held)));
  }

  // A stored row may leave cells out or hold empty text or an empty list; the editors read those back as null. A row that differs
  // from the stored one only that way is the stored row.
  function flowStoredCell(column, value) {
    return value == null || column.type === "text" && value === "" || column.type === "list" && Array.isArray(value) && !value.length ? null : value;
  }
  function flowRowsMatch(columns, left, right) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((row, index) => columns.every(column => {
      const a = flowStoredCell(column, flowRecordValue(row, column.id)), b = flowStoredCell(column, flowRecordValue(right[index], column.id));
      return column.type === "records" && a && b ? flowRowsMatch(column.columns, a, b) : flowSameValue(a, b);
    }));
  }

  function flowRecordsCount(view, count) {
    return fill(plural(view.labels.flowRecordsCount, count, view.lang), { count: numberFormat(view.lang, 0, 0).format(count) });
  }

  const flowHasNestedRecords = field => field.columns.some(column => column.type === "records");
  const flowNestedTotal = (field, rows) => field.columns.reduce((total, column) => column.type !== "records" ? total :
    rows.reduce((sum, row) => sum + (flowRecordValue(row, column.id)?.length ?? 0), total), 0);

  FLOW_HOST.records = {
    columns: flowRecordColumns,
    document: flowReadRecordSecrets,
    rowState: flowRecordRowState,
    draftRows: flowRecordDraftRows,
    secretReview: flowRecordSecretReview,
    secretChanges: (view, field) => !flowRecordSecretChanges(view.labels, field.columns,
      view.recordSecretRows.get(field.id), view.model.recordOriginals.get(field.id)).next().done,
    hasStored: rows => rows.some(function stored(row) {
      return row.stored.length || Object.values(row.children).some(children => children.some(stored));
    }),
    secrets: flowRecordSecretPayload,
    secretProblem: (view, field, rows) => view.recordSecretRows.has(field.id) ?
      flowRecordSecretsIssue(view, field.columns, rows ?? [], view.recordSecretRows.get(field.id))?.message ?? null : null,
    fits: (field, value, held) => flowRecordRowsFit(field.columns, value, 1000, held) && flowNestedTotal(field, value) <= (held ? FLOW_HELD_NESTED_TOTAL_MAX : FLOW_NESTED_TOTAL_MAX),
    input: (context, field, view) => flowRecordsInput(context, field, view),
    problem: (view, field, rows) => flowRecordsIssue(view, field, rows)?.message ?? null,
    availability: (view, field, rows) => flowHasNestedRecords(field) ? flowRecordRowsIssue(view, field.columns, rows, true, true)?.message ?? null : null,
    display: (view, value) => flowRecordsCount(view, value.length),
    diff: (view, field, before, after) => flowRecordReview(view, field.columns, before ?? [], after ?? [])
  };

  /** The row count, then the first invalid cell, with the location used by editors. */
  function flowRecordsIssue(view, field, rows) {
    const labels = view.labels, title = field.label, items = field.items;
    if (!rows.length) return field.required ? { message: field.spec.rules.message || fill(labels.gridEditRequired, { column: title }) } : null;
    if (items.min !== undefined && rows.length < items.min) return { message: fill(labels.flowItemsMin, { field: title, min: items.min }) };
    if (items.max !== undefined && rows.length > items.max) return { message: fill(labels.flowItemsMax, { field: title, max: items.max }) };
    if (flowNestedTotal(field, rows) > FLOW_NESTED_TOTAL_MAX) return { message: fill(labels.flowItemsMax, { field: title, max: numberFormat(view.lang, 0, 0).format(FLOW_NESTED_TOTAL_MAX) }) };
    return flowRecordRowsIssue(view, field.columns, rows, flowHasNestedRecords(field));
  }

  function flowRecordRowsIssue(view, columns, rows, checkAvailability, availabilityOnly = false) {
    for (const [index, row] of rows.entries()) for (const column of columns) {
      const issue = flowRecordCellIssue(view, column, flowRecordValue(row, column.id), checkAvailability, availabilityOnly);
      if (issue) return flowRecordRowIssue(view.labels, index, column, issue);
    }
    return null;
  }

  function flowRecordRowIssue(labels, row, column, issue) {
    return { row, column, cell: issue, message: fill(labels.flowRecordProblem, { row: row + 1, message: issue.message }) };
  }

  /** What keeps a held stored cell outside its column's value limits, or null when it fits. */
  function flowCellLimit(column, value, labels) {
    if (flowCellFits(column, value)) return null;
    const say = (label, values) => fill(labels[label], { column: column.title, field: column.title, ...values });
    if (column.type === "select") return say("gridEditChoice");
    if (column.type === "text" && typeof value === "string") return say("gridEditMaxLength", { max: 4096 });
    if (column.type !== "list" || !Array.isArray(value) || value.includes(null)) return say("gridEditPattern");
    return value.length > 1000 ? say("flowItemsMax", { max: 1000 }) : say("gridEditMaxLength", { max: 4096 });
  }

  function flowRecordCellProblem(view, column, value, checkAvailability, availabilityOnly = false) {

    if (checkAvailability && column.type === "select" && column.options.some(option => option.value === value && option.disabledReason)) {
      return column.spec.rules.message || fill(view.labels.gridEditChoice, { column: column.title });
    }
    if (availabilityOnly) return null;
    const limit = flowCellLimit(column, value, view.labels);
    if (limit) return limit;
    const labels = view.labels, shown = bound => typeof bound !== "number" ? String(bound) :
      column.type === "byteSize" ? flowBytesText(bound, labels, view.lang) : numberFormat(view.lang, 0, 20).format(bound);
    const checked = column.type === "list" && value?.length === 0 ? null : value;
    return formCheck(column.spec, checked, flowRecordRanged(column.type) ? "number" : "text", column.title, labels, shown);
  }

  function flowRecordCellIssue(view, column, value, checkAvailability, availabilityOnly = false) {
    if (column.type === "secret") return null;
    if (column.type !== "records") {
      const message = flowRecordCellProblem(view, column, value, checkAvailability, availabilityOnly);
      return message ? { message } : null;
    }
    const labels = view.labels, title = column.title;
    if (flowEmpty(value)) return !availabilityOnly && column.required ? { message: column.spec.rules.message || fill(labels.gridEditRequired, { column: title }) } : null;
    if (!availabilityOnly) {
      if (!Array.isArray(value) || !value.every(row => flowIs(row) && Object.keys(row).every(key => column.columns.some(child => child.id === key)))) {
        return { message: fill(labels.gridEditPattern, { column: title }) };
      }
      if (value.length > column.maxItems) return { message: fill(labels.flowItemsMax, { field: title, max: column.maxItems }) };
    }
    const child = flowRecordRowsIssue(view, column.columns, value, true, availabilityOnly);
    return child && { ...child, message: fill(labels.flowRecordNestedProblem, { column: title, message: child.message }) };
  }
