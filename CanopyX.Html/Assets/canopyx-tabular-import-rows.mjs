export const importLimits = Object.freeze({
  maxInputBytes: 8 * 1024 * 1024,
  maxRows: 20_001, // Includes the optional header record.
  maxColumns: 128,
  maxCells: 250_000,
  maxFieldCharacters: 32_767
});

export const columnTypes = Object.freeze({
  text: "Text", number: "Number", boolean: "Boolean", datetime: "ISO date or timestamp"
});

const invalid = Symbol("invalid imported value");
const unsupportedText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff]/u;
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const dateTime = /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:[0-5]\d))?$/;

export function displayValue(value) {
  return value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
}

function nativeKind(value) {
  return value instanceof Date ? "datetime" : typeof value === "string" ? "text" : typeof value;
}

function typedValue(value, kind) {
  if (value == null) return null;
  if (kind === "text") return displayValue(value);
  if (kind === "number" && typeof value === "number") return value;
  if (kind === "boolean" && typeof value === "boolean") return value;
  const text = displayValue(value).trim();
  if (!text) return null;
  if (kind === "number") {
    if (!decimal.test(text)) return invalid;
    const number = Number(text), coefficient = text.split(/[eE]/, 1)[0].replace(/[+.-]/g, "");
    // Keep numbers Excel can store without accepting lost significant digits or taking a nonzero value to zero.
    const significant = coefficient.replace(/^0+|0+$/g, "");
    return Number.isFinite(number) && significant.length <= 15 && (number !== 0 || !significant) ? number : invalid;
  }
  if (kind === "boolean") {
    const lower = text.toLowerCase();
    return lower === "true" ? true : lower === "false" ? false : invalid;
  }
  if (!dateTime.test(text)) return invalid;
  const day = text.slice(0, 10), midnight = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day) return invalid;
  const instant = text.length === 10 ? midnight : new Date(text);
  return Number.isFinite(instant.getTime()) && instant.getUTCFullYear() >= 1900 && instant.getUTCFullYear() <= 9999
    ? instant.toISOString() : invalid;
}

export function draftColumns(draft, headings) {
  const columns = Array.from({ length: draft.width }, (_, index) => ({
    title: headings ? displayValue(draft.rows[0].values[index]).trim() : "Column " + (index + 1),
    type: "text", mixed: false
  }));
  if (draft.format === "xlsx") {
    const kinds = columns.map(() => new Set());
    for (let index = headings ? 1 : 0; index < draft.rows.length; index++)
      draft.rows[index].values.forEach((value, column) => { if (value != null) kinds[column].add(nativeKind(value)); });
    for (const [index, column] of columns.entries()) {
      column.mixed = kinds[index].size > 1;
      column.type = column.mixed ? "" : [...kinds[index]][0] ?? "text";
    }
  }
  return columns;
}

export async function validateImport(draft, mapping, headings, signal) {
  const issues = [...draft.issues];
  let issueCount = draft.issueCount;
  const issue = message => {
    issueCount++;
    if (issues.length < 8) issues.push(message);
  };
  const seen = new Set();
  const columns = mapping.map(({ title, type }, index) => {
    const name = title.trim(), key = name.toLowerCase();
    if (!name || name.length > 256) issue("Column " + (index + 1) + " needs a name of 1–256 characters.");
    else if (unsupportedText.test(name)) issue("Column " + (index + 1) + " has an unsupported character in its name.");
    else if (seen.has(key)) issue("Column " + (index + 1) + " repeats a column name.");
    if (!type) issue("Column " + (index + 1) + " has mixed values. Choose a type to import it.");
    seen.add(key);
    return {
      id: "column-" + (index + 1), title: name, kind: !type || type === "boolean" ? "text" : type,
      sortable: true, filterable: true, editable: true, rowHeader: index === 0,
      ...(type === "boolean" ? { editor: { type: "toggle" } } : {})
    };
  });
  const first = headings ? 1 : 0, count = draft.rows.length - first;
  if (!count) issue("The file contains no data records.");
  if (count > importLimits.maxRows - 1) issue("The file exceeds the 20,000-record import limit.");
  const rows = [];
  for (let index = first; index < draft.rows.length; index++) {
    if (index % 256 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    signal.throwIfAborted();
    const { values: source, at: record } = draft.rows[index];
    if (draft.format === "csv" && source.length !== columns.length) {
      issue("Record " + record + " has " + source.length + " fields; expected " + columns.length + ".");
      continue;
    }
    const cells = {};
    for (let column = 0; column < columns.length; column++) {
      const sourceValue = source[column], where = "Record " + record + ", column " + (column + 1) + ": ";
      if (typeof sourceValue === "string" && unsupportedText.test(sourceValue)) {
        issue(where + "contains an unsupported character.");
        continue;
      }
      const type = mapping[column].type;
      if (!type) continue;
      const value = typedValue(sourceValue, type);
      if (value === invalid) {
        issue(where + "expected " + columnTypes[type].toLowerCase() + ".");
      } else if (typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) {
        issue(where + "number exceeds the grid's supported range. Choose Text to keep the value.");
      } else {
        cells[columns[column].id] = value;
      }
    }
    if (!issueCount) rows.push({ id: "record-" + record, cells });
  }
  return { issues, issueCount, columns, rows };
}
