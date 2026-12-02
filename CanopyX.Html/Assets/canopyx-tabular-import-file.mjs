import { importLimits } from "./canopyx-tabular-import-rows.mjs";

const xlsxLimits = Object.freeze({
  maxInputBytes: importLimits.maxInputBytes,
  maxRows: importLimits.maxRows,
  maxColumns: importLimits.maxColumns,
  maxCells: importLimits.maxCells,
  maxCellCharacters: importLimits.maxFieldCharacters,
  maxTextCharacters: 8 * 1024 * 1024,
  maxEntryBytes: 16 * 1024 * 1024,
  maxInflatedBytes: 32 * 1024 * 1024,
  maxSharedStrings: importLimits.maxCells
});

export async function readImportFile(file, { delimiter, sheet, showSheets, signal }) {
  if (!/\.(?:csv|tsv|xlsx)$/i.test(file.name)) throw new TypeError("Choose a CSV, TSV or XLSX file.");
  if (file.size > importLimits.maxInputBytes) throw new RangeError("Choose a file up to 8 MiB.");
  const { readCsv, openXlsx } = await import("./officeimo-tabular-import.min.mjs");
  signal.throwIfAborted();
  if (!/\.xlsx$/i.test(file.name)) {
    const rows = [];
    for await (const values of readCsv(file, { delimiter, signal, limits: importLimits }))
      rows.push({ at: rows.length + 1, values });
    signal.throwIfAborted();
    if (!rows.length) throw new TypeError("The file contains no records.");
    return { format: "csv", rows, width: rows[0].values.length, issueCount: 0, issues: [] };
  }

  const workbook = await openXlsx(file, { signal, limits: xlsxLimits });
  signal.throwIfAborted();
  const sheets = workbook.sheets.filter(item => item.visibility === "visible");
  if (!sheets.length) throw new TypeError("The workbook has no visible worksheets.");
  const selected = sheets.some(item => item.id === sheet) ? sheet : sheets[0].id;
  showSheets(sheets, selected);
  const rows = [], issues = [];
  let width = 0, issueCount = 0, textCount = 0;
  for await (const { rowNumber, cells } of workbook.rows(selected, { signal })) {
    const values = [];
    for (const cell of cells) {
      if (cell.value !== null) values[cell.column - 1] = cell.value;
      if (cell.issue) {
        issueCount++;
        if (issues.length < 8) issues.push("Record " + rowNumber + ", column " + cell.column + ": " + cell.issue.message);
        if (cell.value === null) values[cell.column - 1] = null;
      }
      if (typeof cell.value === "string" && (textCount += cell.value.length) > xlsxLimits.maxTextCharacters)
        throw new RangeError("The worksheet contains too much text to import.");
    }
    if (!values.length) continue;
    width = Math.max(width, values.length);
    if ((rows.length + 1) * width > importLimits.maxCells)
      throw new RangeError("The worksheet exceeds the 250,000-field import limit, including empty cells.");
    rows.push({ at: rowNumber, values });
  }
  signal.throwIfAborted();
  if (!rows.length) throw new TypeError("The worksheet contains no records.");
  return { format: "xlsx", rows, width, issueCount, issues };
}
