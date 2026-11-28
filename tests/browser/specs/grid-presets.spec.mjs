import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { viewPage, nextFrames, openGridControl, repo } from "./support.mjs";

// Declared views and quick filters (docs/data-protocol.md, "Declared views and quick filters"): the default declared view
// decides the first query, the Views menu lists declared views above the reader's own, and quick filter chips are
// ordinary predicates of the reader's query. A column can export its display text while the others export raw values.
const api = "document.querySelector('[data-canopyx-host]').canopyx";
const rows = Array.from({ length: 60 }, (_, i) => ({ id: "u" + String(i).padStart(2, "0"),
  cells: { name: "User " + i, enabled: i % 3 ? "yes" : "no", age: i * 3, score: { value: 90 + i / 10, text: (90 + i / 10).toFixed(1) + " %" } } }));
const definition = (extra = {}) => ({ protocol: "canopyx/2", type: "grid", id: "users", label: "Users", source: { kind: "inline" },
  rowHeight: 28, pageSize: 100, selection: "single", search: true,
  columns: [{ id: "name", title: "Name", kind: "text", width: 160, sortable: true }, { id: "enabled", title: "Enabled", kind: "text", width: 100 },
    { id: "age", title: "Password age", kind: "number", width: 120, sortable: true }, { id: "score", title: "Score", kind: "number", width: 100, sortable: true }],
  rows, ...extra });
const disabled = { id: "disabled", label: "Disabled accounts", columns: ["name", "age"], filters: [{ column: "enabled", operator: "eq", values: ["no"] }],
  sort: [{ column: "age", direction: "desc" }], default: true };
const stale = { id: "stale", label: "Stale passwords", filter: { column: "age", operator: "gt", values: [90] }, showCount: true };
const off = { id: "off", label: "Disabled", filter: { column: "enabled", operator: "eq", values: ["no"] }, showCount: true };

async function open(page, view) {
  const assets = path.join(repo, "CanopyX.Html/Assets");
  await page.route("http://canopyx.test/canopyx-presets.*", route => route.fulfill({ path: path.join(assets, path.basename(new URL(route.request().url()).pathname)) }));
  await page.route("http://canopyx.test/presets", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/presets"); await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
}
const visibleHeaders = page => page.locator(".cx-data-grid [role=columnheader]").evaluateAll(cells => cells.filter(cell => cell.getClientRects().length).map(cell => cell.textContent.trim()));
// The grid's aria-rowcount counts the matching rows and the header row.
const matched = page => page.locator(".cx-data-grid [role=grid]").getAttribute("aria-rowcount").then(count => Number(count) - 1);

test("the default declared view opens the grid, the Views menu lists it, and Reset view returns to it", async ({ page }) => {
  await open(page, definition({ stateKey: "presets", viewPresets: [disabled, { id: "everyone", label: "Everyone", search: "User 1" }] }));
  expect(await matched(page)).toBe(20);
  expect(await visibleHeaders(page)).toEqual(expect.arrayContaining(["Name", "Password age"]));
  expect(await visibleHeaders(page)).not.toContain("Enabled");
  expect(await page.evaluate(code => eval(code).getViewPresets(), api)).toEqual([
    { id: "disabled", label: "Disabled accounts", default: true }, { id: "everyone", label: "Everyone", default: false }]);

  await openGridControl(page, "views");
  const choice = page.locator(".cx-grid-views select");
  expect(await choice.locator("optgroup").first().getAttribute("label")).toBe("Suggested views");
  expect(await choice.locator("optgroup").first().locator("option").allTextContents()).toEqual(["Disabled accounts", "Everyone"]);
  await choice.selectOption({ label: "Everyone" });
  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Apply" }).click();
  await expect.poll(() => matched(page)).toBe(11);
  expect(await visibleHeaders(page)).toContain("Enabled");

  // A declared view can't be removed; the reader's own copy can.
  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Remove view" }).click();
  await expect(page.locator(".cx-grid-views .cx-grid-control-error")).toHaveText("This view comes with the grid. Save it under a new name to change it.");
  await page.locator(".cx-grid-views input[type=text]").fill("Mine");
  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Save view" }).click();
  await expect(choice.locator("optgroup").nth(1)).toHaveAttribute("label", "My views");
  expect(await choice.locator("optgroup").nth(1).locator("option").allTextContents()).toEqual(["Mine"]);

  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Reset view" }).click();
  await expect.poll(() => matched(page)).toBe(20);
  expect(await visibleHeaders(page)).not.toContain("Enabled");
});

test("quick filter chips toggle their predicate, combine with the reader's filters and show counts", async ({ page }) => {
  await open(page, definition({ quickFilters: [stale, off] }));
  const chips = page.locator(".cx-grid-quick button");
  await expect(chips).toHaveText(["Stale passwords (29)", "Disabled (20)"]);
  await expect(page.locator(".cx-grid-quick")).toHaveAttribute("role", "group");
  await expect(chips.first()).toHaveAttribute("aria-pressed", "false");

  await chips.first().click();
  await expect(chips.first()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => matched(page)).toBe(29);
  await chips.nth(1).click();
  await expect.poll(() => matched(page)).toBe(9);
  expect(await page.evaluate(code => eval(code).getQuickFilters().map(item => [item.id, item.active, item.count]), api)).toEqual([["stale", true, 29], ["off", true, 20]]);

  // A chip follows the query, whoever changed it: the query summary's chip removes the predicate and turns it off.
  await page.evaluate(code => eval(code).setQuery({ ...eval(code).getQuery(), filters: [{ column: "enabled", operator: "eq", values: ["no"] }], offset: 0 }), api);
  await expect(chips.first()).toHaveAttribute("aria-pressed", "false");
  await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "true");
  await chips.nth(1).press("Enter");
  await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => matched(page)).toBe(60);
});

test("a column that exports its display text writes it while the other columns keep raw values", async ({ page }) => {
  const view = definition();
  view.columns[3].export = "text";
  await open(page, view);
  const csv = await page.evaluate(code => eval(code).toCsv({ scope: "filtered", values: "raw", columns: ["name", "age", "score"] }), api);
  const lines = csv.trim().split(/\r?\n/);
  expect(lines[0]).toBe("Name,Password age,Score");
  expect(lines[2]).toBe("User 1,3,90.1 %");
  const request = await page.evaluate(code => JSON.parse(JSON.stringify(eval(code).prepareExport({ scope: "filtered", values: "raw" }).request.columns)), api);
  expect(request.find(column => column.id === "score")).toEqual({ id: "score", title: "Score", kind: "text", export: "text" });
  expect(request.find(column => column.id === "age").kind).toBe("number");
});

test("an invalid declared view is reported and the grid still opens", async ({ page }) => {
  await open(page, definition({ viewPresets: [{ ...disabled }, { ...disabled, id: "second" }] }));
  expect(await matched(page)).toBe(60);
  expect(await page.locator(".cx-grid-quick").count()).toBe(0);
  expect(fs.existsSync(path.join(repo, "CanopyX.Html/Assets/canopyx-presets.js"))).toBe(true);
});

test("reporting grids keep declared views out of rename and default, and capture a display-text column as text", async ({ page }) => {
  const view = definition({ reporting: { viewStorage: "local" }, stateKey: "report-presets", viewPresets: [disabled] });
  view.columns[3].export = "text";
  await open(page, view);
  await openGridControl(page, "views");
  const choice = page.locator(".cx-grid-views select");
  await choice.selectOption({ label: "Disabled accounts" });
  for (const name of ["Rename view", "Make default"]) {
    await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: name }).click();
    await expect(page.locator(".cx-grid-views .cx-grid-control-error")).toHaveText("This view comes with the grid. Save it under a new name to change it.");
  }
  expect(await page.locator(".cx-grid-views input[type=text]").inputValue()).toBe("");
  const capture = await page.evaluate(async code => {
    const exported = eval(code).prepareExport({ scope: "filtered", values: "raw", columns: ["name", "score"] }), rows = [];
    for await (const row of exported.rows()) rows.push(row);
    return { column: exported.request.columns.find(column => column.id === "score"), cell: rows[0].cells.score };
  }, api);
  expect(capture.column).toMatchObject({ id: "score", kind: "text", export: "text" });
  expect(capture.column.format).toBeUndefined();
  expect(capture.cell).toMatchObject({ value: capture.cell.text });
  expect(capture.cell.text).toMatch(/ %$/);
});
