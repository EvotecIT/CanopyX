// Row order (docs/data-protocol.md, "Row identity order"): rowOrder "supplied" keeps the order of an inline grid's rows
// wherever identity order would otherwise decide.
import { expect, test } from "@playwright/test";
import { viewPage } from "./support.mjs";
import { COLUMNS, ROWS, grid, html, open as openDataset, ids as shown } from "./shared-dataset-fixture.mjs";

const columns = [{ id: "name", title: "Name", kind: "text", sortable: true }, { id: "team", title: "Team", kind: "text", sortable: true }, { id: "score", title: "Score", kind: "number", sortable: true }];
// A ranking whose ids order differently from its places.
const ranked = ["zeta", "alpha", "10", "mid", "2"];
const rows = ranked.map((id, index) => ({ id, cells: { name: "Entry " + id, team: index % 2 ? "B" : "A", score: 1 } }));
const view = extra => ({ protocol: "canopyx/2", type: "grid", id: "ranking", label: "Ranking", rowHeight: 32, pageSize: 50, selection: "none", search: true,
  columns, source: { kind: "inline" }, rowOrder: "supplied", ...extra });
const inOrder = (page, host) => page.locator(`#${host} .cx-row[data-cx-id]`).evaluateAll(rows => rows.sort((a, b) => a.getAttribute("aria-rowindex") - b.getAttribute("aria-rowindex")).map(row => row.dataset.cxId));
const ids = page => page.evaluate(() => [...document.querySelectorAll(".cx-row[data-cx-id]")].sort((a, b) => a.getAttribute("aria-rowindex") - b.getAttribute("aria-rowindex")).map(row => row.getAttribute("data-cx-id")));
const api = (page, run, value) => page.locator("[data-canopyx-host]").evaluate((host, [source, value]) => eval(source)(host.canopyx, value), [run.toString(), value]);

async function open(page, definition) {
  await page.route("http://canopyx.test/ranking", route => route.fulfill({ contentType: "text/html", body: viewPage(definition) }));
  await page.goto("http://canopyx.test/ranking");
  await page.waitForSelector(".cx-row[data-cx-id]");
  await api(page, grid => grid.ready);
}

test("rows keep their supplied order without a sort, within ties and after a filter", async ({ page }) => {
  await open(page, view({ rows }));
  expect(await ids(page)).toEqual(ranked);
  await api(page, grid => grid.sort([{ column: "score", direction: "desc" }]));
  await expect.poll(() => ids(page)).toEqual(ranked);
  await api(page, grid => grid.sort([{ column: "team", direction: "desc" }]));
  await expect.poll(() => ids(page)).toEqual(["alpha", "mid", "zeta", "10", "2"]);
  await api(page, grid => grid.setQuery({ sort: [], filters: [{ column: "team", operator: "eq", values: ["A"] }] }));
  await expect.poll(() => ids(page)).toEqual(["zeta", "10", "2"]);
  expect((await api(page, grid => grid.toCsv({ scope: "all" }))).match(/Entry \w+/g)).toEqual(ranked.map(id => "Entry " + id));
});

test("groups keep the supplied order of their rows", async ({ page }) => {
  await open(page, view({ rows, reporting: { groupBy: [{ column: "team", direction: "asc" }], groupable: true, aggregates: [{ id: "count", column: "name", operation: "count", label: "Entries" }] } }));
  await api(page, grid => grid.expandAllGroups?.());
  await expect.poll(() => ids(page).then(list => list.filter(id => ranked.includes(id)))).toEqual(["zeta", "10", "2", "alpha", "mid"]);
});

test("row data keeps the order of its chunks", async ({ page }) => {
  const compact = rows.map(row => [row.id, row.cells.name, row.cells.team, row.cells.score]);
  await open(page, view({ rowData: { version: 1, columns: ["name", "team", "score"], count: rows.length, chunks: [compact.slice(0, 2), compact.slice(2)] } }));
  await expect.poll(() => ids(page)).toEqual(ranked);
});

for (const stableOrder of [true, false]) test("a live update keeps a row's place and adds rows last, stable order " + stableOrder, async ({ page }) => {
  await open(page, view({ rows, live: { stableOrder } }));
  await api(page, grid => grid.applyTransaction({ update: [{ id: "alpha", cells: { score: 9 } }], add: [{ id: "1", cells: { name: "Entry 1", team: "A", score: 1 } }], remove: ["mid"] }));
  await expect.poll(() => ids(page)).toEqual(["zeta", "alpha", "10", "2", "1"]);
});

const many = Array.from({ length: 200 }, (_, index) => ({ id: "r" + String(index).padStart(3, "0"), cells: { name: "Entry " + index, team: index % 2 ? "B" : "A", score: index } }));
const place = (page, id) => page.locator(`.cx-row[data-cx-id="${id}"]`).evaluate(row => Math.round(row.getBoundingClientRect().top));

test("a refresh in another order moves the rows and keeps selection, focus, the open record and the place", async ({ page }) => {
  await open(page, view({ rows: many, selection: "multiple", live: {} }));
  await api(page, async grid => { grid.setSelection(["r101"]); await grid.scrollToRow(100); });
  const focused = page.locator('.cx-row[data-cx-id="r103"]');
  await focused.focus();
  const before = await place(page, "r103");
  // The last fifty rows come first and nothing else changes.
  const moved = [...many.slice(150), ...many.slice(0, 150)];
  const result = await api(page, (grid, rows) => grid.setRows(rows), moved);
  expect(result).toMatchObject({ added: [], updated: [], removed: [], orderChanged: false });
  await expect(focused).toBeFocused();
  expect(Math.abs(await place(page, "r103") - before)).toBeLessThanOrEqual(1);
  await expect(focused).toHaveAttribute("aria-rowindex", String(Number(await page.locator('.cx-row[data-cx-id="r102"]').getAttribute("aria-rowindex")) + 1));
  expect(await api(page, grid => grid.getSelection())).toEqual(["r101"]);
  // The same order again is no change, and an open record follows its row.
  expect(await api(page, async (grid, rows) => { let events = 0; grid.on?.("rowsChanged", () => events++); await grid.setRows(rows); return events; }, moved)).toBe(0);
  await api(page, grid => grid.openDetails("r101"));
  await api(page, (grid, rows) => grid.setRows(rows), [...many].reverse());
  await expect(page.locator(".cx-drawer[data-cx-record=r101]")).toBeVisible();
  await page.locator(".cx-drawer").getByRole("button", { name: "Next record" }).click();
  await expect(page.locator(".cx-drawer[data-cx-record=r100]")).toBeVisible();
});

test("without focus the rows in view stay in view when one of them moves away", async ({ page }) => {
  await open(page, view({ rows: many, live: {} }));
  await api(page, grid => grid.scrollToRow(100));
  const before = await place(page, "r104");
  const top = await page.evaluate(() => { const box = document.querySelector(".cx-grid").getBoundingClientRect(), head = document.querySelector("[role=columnheader]").getBoundingClientRect(); return document.elementFromPoint(box.left + 40, head.bottom + 4).closest(".cx-row").dataset.cxId; });
  await api(page, (grid, rows) => grid.setRows(rows), [many.find(row => row.id === top), ...many.filter(row => row.id !== top)]);
  expect(Math.abs(await place(page, "r104") - before)).toBeLessThanOrEqual(33);
  await api(page, grid => grid.scrollToRow(0));
  await expect.poll(() => ids(page).then(list => list[0])).toBe(top);
});

test("an order in a transaction moves rows without sending them, and a reader's sort outlives it", async ({ page }) => {
  await open(page, view({ rows, live: {} }));
  await api(page, grid => grid.applyTransaction({ remove: ["mid"], add: [{ id: "new", cells: { name: "Entry new", team: "A", score: 3 } }], order: ["new", "2", "gone", "zeta"] }));
  await expect.poll(() => ids(page)).toEqual(["new", "2", "zeta", "alpha", "10"]);
  await api(page, grid => grid.sort([{ column: "score", direction: "desc" }]));
  await api(page, grid => grid.applyTransaction({ order: ["10", "alpha"] }));
  await expect.poll(() => ids(page)).toEqual(["new", "2", "zeta", "alpha", "10"]);
  await api(page, grid => grid.sort([]));
  await expect.poll(() => ids(page)).toEqual(["10", "alpha", "new", "2", "zeta"]);
  expect(await api(page, async grid => { try { await grid.applyTransaction({ order: ["10", "10"] }); return ""; } catch (error) { return error.message; } })).toContain("once");
});

test("a focused row keeps its place on screen when the longer result puts it past the old end", async ({ page }) => {
  await open(page, view({ rows: many.slice(0, 60), live: {} }));
  await api(page, grid => grid.scrollToRow(30));
  const focused = page.locator('.cx-row[data-cx-id="r033"]');
  await focused.focus();
  const before = await place(page, "r033");
  await api(page, (grid, rows) => grid.setRows(rows), [...many.slice(0, 60).filter(row => row.id !== "r033"), ...many.slice(60, 100), many[33], ...many.slice(100)]);
  await expect(focused).toBeFocused();
  expect(Math.abs(await place(page, "r033") - before)).toBeLessThanOrEqual(1);
});

test("orders that apply together follow each other", async ({ page }) => {
  await open(page, view({ rows, live: { batchMs: 100 } }));
  await api(page, grid => Promise.all([["2", "mid"], ["10"], []].map(order => grid.applyTransaction({ order }))));
  await expect.poll(() => ids(page)).toEqual(["10", "2", "mid", "zeta", "alpha"]);
});

const footers = [{ id: "all", label: "Total", scope: "all", aggregates: [{ id: "sum", column: "score", operation: "sum", label: "Sum" }] }];
for (const [name, extra] of [["footers", { footers }],
  ["groups", { reporting: { groupBy: [{ column: "team", direction: "asc" }], groupable: true, aggregates: [{ id: "count", column: "name", operation: "count", label: "Entries" }] } }]])
  test("a grid with " + name + " keeps the place and the open record's neighbours when its rows move", async ({ page }) => {
    await open(page, view({ rows: many, live: {}, ...extra }));
    await api(page, grid => grid.expandAllGroups?.());
    await api(page, grid => grid.scrollToRow(40));
    // A row in the middle of the view, whose new place is past the pages the grid loads first.
    const id = await page.evaluate(() => { const box = document.querySelector(".cx-grid").getBoundingClientRect(); return document.elementFromPoint(box.left + 60, box.top + box.height / 2).closest(".cx-row").dataset.cxId; });
    const focused = page.locator(`.cx-row[data-cx-id="${id}"]`);
    await focused.focus();
    const before = await place(page, id);
    await api(page, (grid, rows) => grid.setRows(rows), [...many.slice(120), ...many.slice(0, 120)]);
    await expect(focused).toBeFocused();
    expect(Math.abs(await place(page, id) - before)).toBeLessThanOrEqual(1);
    const step = name => page.locator(".cx-drawer").getByRole("button", { name: name + " record" });
    await api(page, async grid => { await grid.scrollToRow(199); return grid.openDetails("r119"); });
    await api(page, (grid, rows) => grid.setRows(rows), many.filter(row => row.id !== "r000").concat(many[0]));
    await expect(step("Next")).toBeEnabled();
    await api(page, (grid, rows) => grid.setRows(rows), many.filter(row => row.id !== "r119").concat(many[119]));
    await expect(step("Next")).toBeDisabled();
    await step("Previous").click();
    await expect(page.locator(".cx-drawer[data-cx-record=r199]")).toBeVisible();
  });

test("an open record stays the one it is in groups that an aggregate orders", async ({ page }) => {
  const reporting = { groupBy: [{ column: "team", direction: "desc", aggregate: "total" }], groupable: true, aggregates: [{ id: "total", column: "score", operation: "sum", label: "Total" }] };
  await open(page, view({ rows: rows.map((row, index) => ({ ...row, cells: { ...row.cells, score: index % 2 ? 10 : 1 } })), live: {}, reporting }));
  await api(page, grid => grid.expandAllGroups?.());
  await expect.poll(() => ids(page).then(list => list.filter(id => ranked.includes(id)))).toEqual(["alpha", "mid", "zeta", "10", "2"]);
  await api(page, grid => grid.openDetails("zeta"));
  await api(page, grid => grid.updateRows([{ id: "2", cells: { name: "Entry two" } }]));
  await expect(page.locator(".cx-drawer[data-cx-record=zeta]")).toContainText("Entry zeta");
  await page.locator(".cx-drawer").getByRole("button", { name: "Previous record" }).click();
  await expect(page.locator(".cx-drawer[data-cx-record=mid]")).toBeVisible();
});

test("a kept sort offers a re-sort only when the new source order changes rows that tie", async ({ page }) => {
  await open(page, view({ rows: rows.map((row, index) => ({ ...row, cells: { ...row.cells, score: index } })), live: {} }));
  const prompt = page.getByRole("button", { name: "Re-sort" }), reversed = [...ranked].reverse();
  await api(page, grid => grid.sort([{ column: "score", direction: "asc" }]));
  expect(await api(page, (grid, order) => grid.applyTransaction({ order }), reversed)).toMatchObject({ orderChanged: false });
  await expect(prompt).toHaveCount(0);
  await api(page, grid => grid.sort([{ column: "team", direction: "asc" }]));
  await expect.poll(() => ids(page)).toEqual(["2", "10", "zeta", "mid", "alpha"]);
  expect(await api(page, (grid, order) => grid.applyTransaction({ order }), ranked)).toMatchObject({ orderChanged: true });
  expect(await ids(page)).toEqual(["2", "10", "zeta", "mid", "alpha"]);
  // The order the rows are shown in comes back, so there is nothing left to re-sort.
  expect(await api(page, (grid, order) => grid.applyTransaction({ order }), reversed)).toMatchObject({ orderChanged: false });
  await expect(prompt).toHaveCount(0);
  await api(page, (grid, order) => grid.applyTransaction({ order }), ranked);
  await prompt.click();
  await expect.poll(() => ids(page)).toEqual(["zeta", "10", "2", "alpha", "mid"]);
});

test("rows whose new order a failed total held back are shown and reported when the total succeeds", async ({ page }) => {
  await open(page, view({ rows }));
  const result = await page.evaluate(async definition => {
    let fail = false; const events = [], element = document.querySelector("[data-canopyx-host]");
    CanopyX.use({ name: "row-order-total", aggregates: { checkedTotal: values => { if (fail) throw new Error("Total unavailable"); return values.length; } } });
    element.canopyx.destroy();
    const grid = CanopyX.createDataGrid(element, { view: definition, onRowsChanged: event => { events.push(event.source); } });
    await grid.ready;
    const reversed = [...definition.rows].reverse().map(row => row.id);
    fail = true;
    const failed = await grid.applyTransaction({ order: reversed }).then(() => "", error => error.message);
    fail = false;
    await grid.flushTransactions();
    return { failed, events };
  }, view({ rows, live: {}, footers: [{ id: "all", label: "Total", scope: "all", aggregates: [{ id: "count", column: "score", operation: "checkedTotal", label: "Count" }] }] }));
  expect(result).toEqual({ failed: "Total unavailable", events: ["api"] });
  await expect.poll(() => ids(page)).toEqual([...ranked].reverse());
});

test("an order in a dataset transaction moves the rows of the grids that keep the supplied order", async ({ page }) => {
  const source = { kind: "inline", dataset: "orders" };
  await openDataset(page, html({ id: "orders", columns: COLUMNS, rows: ROWS }, [{ ...grid("listed", source), rowOrder: "supplied", live: {} }, { ...grid("byid", source), live: {} }]));
  await expect.poll(() => shown(page, "listed")).toEqual(["o0", "o1", "o2", "o3", "o4", "o5"]);
  await page.evaluate(() => CanopyX.dataset("orders").applyTransaction({ order: ["o5", "o3"] }));
  await expect.poll(() => inOrder(page, "listed")).toEqual(["o5", "o3", "o0", "o1", "o2", "o4"]);
  expect(await inOrder(page, "byid")).toEqual(["o0", "o1", "o2", "o3", "o4", "o5"]);
});

test("a host source refuses a supplied order", async ({ page }) => {
  await page.route("http://canopyx.test/ranking", route => route.fulfill({ contentType: "text/html", body: viewPage(view({ rows })).replace("data-canopyx-host", "data-manual-host") }));
  await page.goto("http://canopyx.test/ranking");
  const message = await page.evaluate(definition => {
    try { CanopyX.createDataGrid(document.body.appendChild(document.createElement("div")), { view: definition }); return ""; } catch (error) { return error.message; }
  }, view({ source: { kind: "host", url: "/rows" } }));
  expect(message).toContain("rowOrder");
});
