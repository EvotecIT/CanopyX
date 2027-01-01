// Values survive a copy and paste between grids in any page language, and outside text reads as the page language
// writes it (docs/cell-ranges.md).
import { test, expect } from "@playwright/test";
import { budgetView, serveGrid, bodyCell } from "./column-groups-support.mjs";

test.use({ permissions: async ({ browserName }, use) => { await use(browserName === "chromium" ? ["clipboard-read", "clipboard-write"] : []); } });

const observe = "{ onPaste(detail) { events.push(detail.cells.map(cell => cell.value).concat(detail.refused.map(cell => 'refused ' + cell.text))); } }";
const pasted = async (page, count = 1) => { await expect.poll(() => page.evaluate(() => events.length)).toBe(count); return page.evaluate(() => events.at(-1)); };
const values = [1.234, "2026-03-09T10:30:15.250Z", true, "=1+1", 1234567.5];

function mixed(copyValues) {
  const view = budgetView({ rangeSelection: true, clipboard: { copyValues } }, 6);
  view.columns = [{ id: "line", title: "Line", kind: "text", rowHeader: true }, { id: "rate", title: "Rate", kind: "number" }, { id: "when", title: "When", kind: "datetime" },
    { id: "done", title: "Done", kind: "text" }, { id: "note", title: "Note", kind: "text" }, { id: "sum", title: "Sum", kind: "number", format: { style: "bytes", base: 1024 } }];
  delete view.columnGroups;
  for (const row of view.rows) row.cells = { line: row.cells.line, rate: values[0], when: values[1], done: values[2], note: values[3], sum: values[4] };
  return view;
}

for (const copyValues of ["raw", "display"]) for (const way of ["keyboard", "menu"]) test(`${copyValues} cells copied in German paste as the values they held, by ${way}`, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "The system clipboard needs Chromium's clipboard permissions.");
  await serveGrid(page, mixed(copyValues), { lang: "de-DE", options: observe });
  await bodyCell(page, 0, 1).click();
  await page.evaluate(() => api.setCellRanges([{ startRow: 0, endRow: 1, startColumn: "rate", endColumn: "sum" }]));
  if (way === "keyboard") { await page.keyboard.press("ControlOrMeta+c"); await page.keyboard.press("ControlOrMeta+v"); }
  else for (const action of [0, 2]) { await bodyCell(page, 0, 1).click({ button: "right" }); await page.getByRole("menuitem").nth(action).click(); }
  expect(await pasted(page)).toEqual([...values, ...values]);
  expect(await page.evaluate(() => errors)).toEqual([]);
});

const texts = [{ value: "X", text: "Friendly" }, "=foo\tbar", "-1\n\"quoted\"", "'kept", "a\r\nb", { value: null, text: "None" }, "plain"];
for (const values of ["raw", "display"]) test(`${values} text cells paste as the text they held, which other programs get protected`, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "The system clipboard needs Chromium's clipboard permissions.");
  const view = budgetView({ rangeSelection: true }, texts.length);
  view.columns = ["from", "to"].map((id, index) => ({ id, title: id, kind: "text", editable: true, rowHeader: !index }));
  delete view.columnGroups;
  view.rows.forEach((row, index) => { row.cells = { from: texts[index], to: "old" }; });
  await serveGrid(page, view, { options: observe });
  await bodyCell(page, 0, 0).click();
  const text = await page.evaluate(async ([values, last]) => {
    await api.setCellRanges([{ startRow: 0, endRow: last, startColumn: "from" }]);
    return api.copyCellRanges({ values });
  }, [values, texts.length - 1]);
  expect(text).toContain("\"'=foo\tbar\"");
  await page.evaluate(() => api.setCellRanges([{ startRow: 0, startColumn: "to" }]));
  await page.keyboard.press("ControlOrMeta+v");
  expect(await pasted(page)).toEqual(["X", "=foo\tbar", "-1\n\"quoted\"", "'kept", "a\r\nb", "", "plain"]);
});

const choices = {
  same: [{ value: "A", label: "X" }, { value: "X", label: "Friendly" }, { value: "", label: "Blank" }, { value: "old", label: "Other" }],
  other: [{ value: "A", label: "X" }, { value: "F", label: "Friendly" }, { value: "old", label: "Other" }],
  none: [{ value: "B", label: "Bee" }, { value: "old", label: "Other" }]
};
// A copied value is an option's value first. Only without such an option is its text a label; a lookup takes other values too.
for (const [values, source, expected] of [
  ["display", { value: "X", text: "Friendly" }, ["X", "X", "F", "F", "refused X", "X"]], ["raw", { value: "X", text: "Friendly" }, ["X", "X", "A", "A", "refused X", "X"]],
  ["display", "X", ["X", "X", "A", "A", "refused X", "X"]], ["display", { value: "G", text: "-5 kg" }, ["refused G", "G", "refused G", "G", "M", "M"]],
  ["display", { value: "", text: "Blank" }, ["", "", null, "", null, ""]], ["raw", "", ["", "", null, "", null, ""]], ["display", { value: null, text: "Blank" }, [null, "", null, "", null, ""]]
]) test(`${values} ${JSON.stringify(source)} pastes into selects and lookups by value`, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "The system clipboard needs Chromium's clipboard permissions.");
  const view = budgetView({ rangeSelection: true }, 2), targets = [];
  for (const [name, options] of Object.entries(choices)) for (const type of ["select", "lookup"])
    targets.push({ id: name + type, title: name + type, kind: "text", editable: true, editor: { type, options: source?.value === "G" && name === "none" ? [...options, { value: "M", label: "-5 kg" }] : options } });
  view.columns = [{ id: "from", title: "From", kind: "text", rowHeader: true }, ...targets];
  delete view.columnGroups;
  for (const row of view.rows) row.cells = { from: source, ...Object.fromEntries(targets.map(column => [column.id, "old"])) };
  await serveGrid(page, view, { options: observe });
  await bodyCell(page, 0, 0).click();
  await page.evaluate(async values => { await api.setCellRanges([{ startRow: 0, startColumn: "from" }]); await api.copyCellRanges({ values }); }, values);
  const seen = [];
  for (const [index, { id }] of targets.entries()) {
    await page.evaluate(id => api.setCellRanges([{ startRow: 0, startColumn: id }]), id);
    await page.keyboard.press("ControlOrMeta+v");
    seen.push(...await pasted(page, index + 1));
  }
  expect(seen).toEqual(expected);
});

test("raw range text reads back as raw, and other text as the page language writes it", async ({ page }) => {
  await serveGrid(page, mixed("raw"), { lang: "de-DE", options: observe });
  await page.evaluate(async () => {
    await api.setCellRanges([{ startRow: 0, endRow: 0, startColumn: "rate" }]);
    const text = await api.getCellRangeText({ values: "raw" });
    await api.pasteCells(text, { row: 1, column: "rate" }, { values: "raw" });
    await api.pasteCells(text, { row: 1, column: "rate" });
  });
  expect(await page.evaluate(() => events)).toEqual([[1.234], [1234]]);
});

test("a paste reads numbers as the page language's number editor does", async ({ page }) => {
  const cases = [["en-IN", "12,34,567.5", 1234567.5], ["en-IN", "₹12,34,567.5", 1234567.5], ["en-IN", "(12,34,567.5)", -1234567.5], ["en", "12,34,567.5", "refused 12,34,567.5"],
    ["ar-EG", "١٢٣٤٫٥", 1234.5], ["ar-EG", "\u061c-١٬٢٣٤٫٥", -1234.5], ["ar-EG", "1234.5", 1234.5], ["de", "1.234", 1234], ["de", "1,234.5", 1234.5], ["pl", "1 234,5 zł", 1234.5], ["en", "1 234.5", 1234.5], ["en", "1'234", 1234],
    // Every dash before a number is its minus sign; one after it, between digits or beside another sign leaves the amount in doubt.
    ...Array.from("\u2010\u2011\u2012\u2013\u2014\u2015\u2212\ufe58\ufe63\uff0d", dash => ["en", dash + "5", -5]), ["en", "–5 kg", -5], ["en", "— 5 kg", -5], ["en", "€–5", -5], ["en", "–€.50", -0.5], ["de", "–1.234,5 €", -1234.5], ["ar-EG", "–٫٥ kg", -0.5],
    ...["5–", "5 –", "5– kg", "(–5)", "–(5)", "–-5", "–+5", "5–10", "5 — 10 kg"].map(text => ["en", text, "refused " + text]),
    // An affix never takes a separator with it, and digits apart by spaces are one number only in groups of three.
    ["ar-EG", "٫٥ kg", 0.5], ["ar-EG", "(٫٥)", -0.5], ["fa", "٫۵ kg", 0.5], ["fa", "-٫۵", -0.5], ["en", ".5 kg", 0.5], ["en", "$.50", 0.5], ["en", "($.50)", -0.5], ["de", ",5 kg", 0.5], ["de", "-,5 €", -0.5],
    ...[["en", ",5 kg"], ["de", ".5 kg"], ["en", "٫5 kg"], ["en-IN", "Rs. 500"], ["en-IN", "Rs.500"], ["en", "5,- kr"], ["de", "5.- kr"], ["ar-EG", "٥٫- kg"], ["en", "..5 kg"], ["en", "5 kg."], ["en", "12 34"], ["en", "1 2345 kg"]].map(([lang, text]) => [lang, text, "refused " + text])];
  // One page per language: every paste goes to the same grid, which reports each on its own.
  for (const lang of new Set(cases.map(item => item[0]))) {
    await serveGrid(page, budgetView({ rangeSelection: true }, 3), { lang, options: observe });
    for (const [index, [, text, expected]] of cases.filter(item => item[0] === lang).entries()) {
      await page.evaluate(text => api.pasteCells(text, { row: 0, column: "jan" }), text);
      expect.soft(await pasted(page, index + 1), lang + " " + text).toEqual([expected]);
    }
  }
});
