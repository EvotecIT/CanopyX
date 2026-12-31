// A typed number keeps its digits or is refused beside its field: a JavaScript number cannot hold every one (docs/editing.md#numbers).
import { test, expect } from "@playwright/test";
import { openGridControl, viewPage } from "./support.mjs";
import { serveGrid } from "./editing-support.mjs";
import { serveGrid as serveRanges } from "./column-groups-support.mjs";
import { openFieldFlow } from "./flow-page-support.mjs";

const refused = /too many digits/, lossy = ["9007199254740993", "0.1234567890123456789"];
const host = "document.querySelector('[data-canopyx-host]').canopyx";
const view = (extra = {}, column = {}) => ({ protocol: "canopyx/2", type: "grid", id: "digits", label: "Digits", source: { kind: "inline" }, selection: "none", search: false, pageSize: 10,
  columns: [{ id: "name", title: "Name", kind: "text" }, { id: "value", title: "Value", kind: "number", sortable: true, ...column }],
  rows: [{ id: "a", cells: { name: "A", value: 1 } }, { id: "b", cells: { name: "B", value: 12.5 } }], ...extra });
async function openView(page, definition) {
  await page.route("http://canopyx.test/digits", route => route.fulfill({ contentType: "text/html", body: viewPage(definition) }));
  await page.goto("http://canopyx.test/digits"); await page.evaluate(host + ".ready");
}

test("a cell editor refuses digits it cannot hold and keeps an ordinary decimal", async ({ page }) => {
  await serveGrid(page, { view: view({ editing: { drawer: "never" } }, { editable: true, editor: "number" }) });
  await page.evaluate(async () => { window.grid = document.querySelector("[data-canopyx-host]").canopyx; await grid.beginEdit("a", "value"); });
  const input = page.locator("input.cx-editor");
  for (const text of lossy) {
    await input.fill(text);
    expect(await page.evaluate(() => grid.endEdit())).toBe(false);
    await expect(page.locator(".cx-edit-tip")).toHaveText(refused);
    await expect(input).toHaveValue(text);
  }
  await input.fill("12.50");
  expect(await page.evaluate(() => grid.endEdit())).toBe(true);
  expect(await page.evaluate(() => grid.getChanges()[0].values.value)).toBe(12.5);
});

test("form numbers and durations refuse digits they cannot hold", async ({ page }) => {
  await openFieldFlow(page, [{ id: "size", type: "number", label: "Size" }, { id: "wait", type: "duration", label: "Wait", units: ["seconds"] }]);
  const size = page.getByRole("textbox", { name: "Size" }), wait = page.locator(".cx-flow-amount");
  for (const text of lossy) {
    await size.fill(text); await size.blur();
    await expect(page.locator(".cx-flow-error").filter({ hasText: refused })).toBeVisible();
    expect((await page.evaluate(() => window.flow.validate("answers"))).errors.map(error => error.field)).toContain("size");
  }
  await size.fill("12.50");
  await wait.fill("1.123456789");
  expect((await page.evaluate(() => window.flow.validate("answers"))).errors.map(error => error.field)).toEqual(["wait"]);
  await wait.fill("1.1234567");
  expect((await page.evaluate(() => window.flow.validate("answers"))).errors).toEqual([]);
  expect(await page.evaluate(() => window.flow.getValues())).toMatchObject({ size: 12.5, wait: "PT1.1234567S" });
});

test("filters and the facet range refuse digits they cannot hold and keep the filter in use", async ({ page }) => {
  await openView(page, view({ toolbar: { filters: true }, facets: { columns: [{ column: "value" }] } }));
  const filters = () => page.evaluate(host + ".getQuery().filters.map(filter => filter.values)");
  const from = page.locator(".cx-facet").getByLabel("From");
  await from.fill(lossy[1]); await from.press("Enter");
  await expect(page.locator(".cx-facet").getByText(refused)).toBeVisible();
  expect(await filters()).toEqual([]);
  await openGridControl(page, "filters");
  const panel = page.locator(".cx-grid-filters");
  await panel.getByRole("button", { name: "+ Condition", exact: true }).first().click();
  const row = panel.locator("fieldset.cx-grid-filter").last();
  await row.getByRole("combobox", { name: "Column", exact: true }).selectOption("value");
  const input = row.locator("input[type=number]").first();
  for (const text of lossy) {
    await input.fill(text);
    await expect(panel.locator(".cx-grid-control-error")).toHaveText(refused);
  }
  expect(await filters()).toEqual([]);
  await input.fill("12.50");
  await expect.poll(filters).toEqual([[12.5]]);
});

test("a paste lists the numbers it cannot hold with the reason", async ({ page }) => {
  await serveRanges(page, view({ rangeSelection: true, editing: { drawer: "never" } }, { editable: true }));
  const result = await page.evaluate(text => api.pasteCells(text, { row: 0, column: "value" }), lossy[0] + "\n12.50");
  expect(result.refused.map(cell => [cell.id, cell.value])).toEqual([["a", null]]);
  expect(result.refused[0].reason).toMatch(refused);
  expect(await page.evaluate(text => api.pasteCells(text, { row: 0, column: "value" }), lossy[1] + "\n-12.50")).toMatchObject({ applied: 1 });
  expect(await page.evaluate("api.getChanges().map(change => [change.id, change.values.value])")).toEqual([["b", -12.5]]);
});

test("a tree's number editor refuses digits it cannot hold", async ({ page }) => {
  const tree = { protocol: "canopyx/2", type: "view", id: "digits", label: "Digits", pageSize: 50, source: { kind: "inline" },
    columns: [{ id: "name", title: "Name" }, { id: "value", title: "Value", kind: "number", editable: true }], roots: [{ id: "a", label: "A", cells: { value: 1 } }] };
  const html = viewPage(tree).replace("</head>", "<script>window.edits=[];CanopyX.configure('digits',{onEdit(edit){edits.push(edit.value);return true}});</script></head>");
  await page.route("http://canopyx.test/tree", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/tree"); await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(() => document.querySelector(".cx-host").canopyx.beginEdit("a", "value"));
  const input = page.locator(".cx-interaction-panel input, input[type=number]").first();
  for (const text of lossy) {
    await input.fill(text); await input.press("Enter");
    expect(await input.evaluate(element => element.validationMessage)).toMatch(refused);
  }
  await input.fill("12.50"); await input.press("Enter");
  await expect.poll(() => page.evaluate(() => edits)).toEqual([12.5]);
});
