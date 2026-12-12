// Row order (docs/data-protocol.md, "Row identity order"): rowOrder "supplied" keeps the order of an inline grid's rows
// wherever identity order would otherwise decide.
import { expect, test } from "@playwright/test";
import { viewPage } from "./support.mjs";

const columns = [{ id: "name", title: "Name", kind: "text", sortable: true }, { id: "team", title: "Team", kind: "text", sortable: true }, { id: "score", title: "Score", kind: "number", sortable: true }];
// A ranking whose ids order differently from its places.
const ranked = ["zeta", "alpha", "10", "mid", "2"];
const rows = ranked.map((id, index) => ({ id, cells: { name: "Entry " + id, team: index % 2 ? "B" : "A", score: 1 } }));
const view = extra => ({ protocol: "canopyx/2", type: "grid", id: "ranking", label: "Ranking", rowHeight: 32, pageSize: 50, selection: "none", search: true,
  columns, source: { kind: "inline" }, rowOrder: "supplied", ...extra });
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

test("a host source refuses a supplied order", async ({ page }) => {
  await page.route("http://canopyx.test/ranking", route => route.fulfill({ contentType: "text/html", body: viewPage(view({ rows })).replace("data-canopyx-host", "data-manual-host") }));
  await page.goto("http://canopyx.test/ranking");
  const message = await page.evaluate(definition => {
    try { CanopyX.createDataGrid(document.body.appendChild(document.createElement("div")), { view: definition }); return ""; } catch (error) { return error.message; }
  }, view({ source: { kind: "host", url: "/rows" } }));
  expect(message).toContain("rowOrder");
});
