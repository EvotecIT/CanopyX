import { expect, test } from "@playwright/test";
import { viewPage } from "./support.mjs";
import { partFixture } from "./part-fixture-support.mjs";

const view = { protocol: "canopyx/2", type: "grid", id: "records", label: "Records", source: { kind: "inline" },
  rowHeight: 28, pageSize: 2, selection: "single", columns: [{ id: "name", title: "Name", kind: "text", sortable: true }], rows: [] };

async function open(page, definition = view, parts = "") {
  const html = viewPage(definition).replace("</body>", () => parts + "</body>").replace('<div class="cx-host" data-canopyx-host', '<div class="cx-host" data-canopyx-host data-cx-mount="manual"');
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://canopyx.test/");
}

test("a late manual mount uses frozen host rows without loading live or copying the records", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-canopyx-host]")).not.toHaveAttribute("data-canopyx-mounted");
  const result = await page.evaluate(async () => {
    const host = document.querySelector("[data-canopyx-host]"), requested = [];
    CanopyX.setPartLoader(request => { requested.push(request.name); return false; });
    const rows = Object.freeze(["Atlas", "Beacon", "Cedar"].map(name => Object.freeze({ id: name, cells: Object.freeze({ name }) })));
    const painted = new Map();
    CanopyX.configure("records", { renderers: { name(row) { painted.set(row.id, row); return false; } } });
    const [grid] = CanopyX.mount(host, { rows });
    await grid.ready;
    const initial = grid.getLoadedRows(["Atlas"]);
    await grid.setQuery({ sort: [{ column: "name", direction: "desc" }] });
    return { sameArray: grid.view.rows === rows, initial, sorted: grid.getLoadedRows(["Atlas", "Beacon", "Cedar"]), requested,
      sameRenderedRows: rows.every(row => painted.get(row.id) === row) };
  });
  expect(result.sameArray).toBe(true);
  expect(result.sameRenderedRows).toBe(true);
  expect(result.initial).toEqual([{ id: "Atlas", cells: { name: "Atlas" } }]);
  expect(result.sorted.map(row => row.id)).toEqual(["Cedar", "Beacon"]);
  expect(result.requested).not.toContain("live");
  await expect(page.getByRole("gridcell", { name: "Cedar" })).toBeVisible();
});

for (const [name, definition, rows, error] of [
  ["mutable cells", view, [{ id: "a", cells: { name: "Atlas" } }], /frozen/],
  ["mutable nested cell data", view, [{ id: "a", cells: { name: { value: "Atlas", badges: [{ text: "New" }] } } }], /frozen/],
  ["an undeclared column", view, [{ id: "a", cells: { bogus: "Atlas" } }], /undeclared grid column/],
  ["authored rows", { ...view, rows: [{ id: "original", cells: { name: "Original" } }] }, [], /empty inline grid/]
]) test(`mount rows reject ${name} through the view's error event`, async ({ page }) => {
  await open(page, definition);
  const failure = await page.evaluate(input => {
    const host = document.querySelector("[data-canopyx-host]");
    let message;
    host.addEventListener("canopyx:error", event => { message = event.detail.error.message; });
    const rows = input.map(row => {
      if (typeof row.cells.name === "object") { Object.freeze(row.cells.name); Object.freeze(row.cells); }
      return Object.freeze(row);
    });
    const mounted = CanopyX.mount(host, { rows });
    return { message, mounted: mounted.length };
  }, rows);
  expect(failure.mounted).toBe(0);
  expect(failure.message).toMatch(error);
  await expect(page.getByRole("alert")).toContainText(error);
});


test("a rejected edit never records an insert against the frozen mount rows", async ({ page }) => {
  await open(page, view, partFixture("editing").payloads);
  const result = await page.evaluate(async () => {
    const host = document.querySelector("[data-canopyx-host]");
    const [grid] = CanopyX.mount(host, { rows: [Object.freeze({ id: "a", cells: Object.freeze({ name: "Atlas" }) })] });
    await grid.ready;
    const message = await grid.insertRow({ cells: { name: "Beacon" } }).then(() => null, error => error.message);
    return { message, changes: await grid.getChanges(), ids: grid.view.rows.map(row => row.id) };
  });
  expect(result).toEqual({ message: "CanopyX: initial mount rows are read-only.", changes: [], ids: ["a"] });
});
