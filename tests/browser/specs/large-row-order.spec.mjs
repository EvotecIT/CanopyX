import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { exampleUrl, repo } from "./support.mjs";

// The order of more than 20,000 inline rows (docs/large-data.md): the large rows part must put rows exactly where the
// runtime's own comparison puts them, which still orders smaller grids and pages without the part.
const PART = fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-large-rows.js"), "utf8");
const ROWS = 24000;

/**
 * Mounts a grid whose columns cover every kind of sort key. Without the part, the page's loader answers for it as window.part
 * says ("fail", "hold" or "supply"): only Chromium lets a test see or stop the script requests of a page opened from disk.
 */
async function mount(page, withPart, options = {}) {
  await page.goto(exampleUrl("row-actions.html"));
  await page.waitForSelector("[data-cx-ready]", { state: "attached" });
  if (withPart) await page.addScriptTag({ content: PART });
  await page.evaluate(async ({ count, options, code }) => {
    window.part = "fail"; window.partRequests = 0;
    CanopyX.setPartLoader(async ({ name }) => {
      if (name !== "large-rows") return false;
      window.partRequests++;
      if (window.part === "hold") await new Promise(resolve => { window.releasePart = resolve; });
      if (window.part === "fail") throw new Error("The part is not there.");
      const script = document.createElement("script");
      script.textContent = code; document.head.append(script); script.remove();
      return true;
    });
    const host = document.querySelector("[data-canopyx-host]");
    host.canopyx.destroy(); host.replaceChildren();
    let state = 20261222;
    const next = size => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % 4294967296 / 4294967296 * size | 0, pick = values => values[next(values.length)];
    const units = ["a", "b", "A", "é", "É", "e", "ż", "Z", "9", " ", "\u0001", "\uffee", "\u{1f600}"], word = (size, from = units) => Array.from({ length: next(size) }, () => pick(from)).join("");
    const date = () => { const text = new Date(Date.UTC(1965 + next(70), next(12), 1 + next(31), next(24), next(60), next(60), next(1000))).toISOString(); return pick([text, text.slice(0, 19) + "Z", text.slice(0, 19) + "+02:00"]); };
    const cells = index => ({
      key: index, state: { value: pick(["Low", "High", "Medium", "Unknown"]) }, few: pick(["x", "X", "y", "", "é", "e", true, "true", null]),
      name: next(8) ? word(12) : null, path: next(9) ? "\\\\server" + next(3) + "\\departments\\finance\\" + word(9, ["a", "b", "c", "é"]) : null,
      number: pick([next(100) - 50, next(1e6) / 1000, -next(1e9) * 1000, 0, -0, null, { value: 1, sort: -next(40) }]),
      date: next(9) ? date() : null, mixed: { value: "m" + index, sort: next(2) ? next(9000) : word(6) },
      ordered: "Item " + String(count - index).padStart(6, "0")
    });
    const kinds = { key: "number", number: "number", date: "datetime" };
    const columns = Object.keys(cells(0)).map(id => ({ id, title: id, kind: kinds[id] || "text", sortable: true, ...(id === "state" ? { valueOrder: ["Low", "Medium", "High"] } : {}) }));
    // Identities in no order, of both kinds: canonical integers, and texts that look like them.
    const ids = new Set();
    while (ids.size < count) ids.add(pick([() => String(next(1e9)), () => "0" + next(1e9), () => "r" + next(1e9)])());
    window.grid = CanopyX.createDataGrid(host, { view: { protocol: "canopyx/2", type: "grid", id: "order", label: "Order", rowHeight: 32, pageSize: 50, selection: "none", search: true, columns,
      source: { kind: "inline" }, rows: [...ids].map((id, index) => ({ id, cells: cells(index) })), ...options } });
    await window.grid.ready;
  }, { count: ROWS, options, code: PART });
}
const requests = page => page.evaluate(() => window.partRequests);
/** The key column of every row in the query's order. */
const order = (page, query) => page.evaluate(async query => {
  await window.grid.setQuery(query);
  return (await window.grid.toCsv({ scope: "all", columns: ["key"] })).trim().split(/\r?\n/).slice(1).join(" ");
}, query);
const by = (...sorts) => ({ sort: sorts.map(text => ({ column: text.replace("-", ""), direction: text.startsWith("-") ? "desc" : "asc" })) });

const QUERIES = {
  "few values": [by("state"), by("-state"), by("few"), by("-few")],
  "different texts": [by("name"), by("-name"), by("path"), by("-path")],
  "numbers and dates": [by("number"), by("-number"), by("date"), by("-date")],
  "mixed keys and ordered text": [by("mixed"), by("ordered"), by("-ordered")],
  "several columns": [by("few", "-number"), by("-state", "name", "-date")],
  "search and filters": [{ search: "é", ...by("-name") }, { search: "departments", ...by("path") },
    { filters: [{ column: "state", operator: "in", values: ["Low", "High"] }], ...by("-date") }, { search: "item 0" }, {}]
};
for (const [name, queries] of Object.entries(QUERIES)) {
  test("large rows take the order comparison gives them: " + name, async ({ page, context }) => {
    const plain = await context.newPage();
    await mount(page, true); await mount(plain, false);
    for (const query of queries) {
      const expected = await order(plain, query);
      expect(expected.split(" ").length).toBeGreaterThan(5000);
      expect(await order(page, query) === expected, JSON.stringify(query)).toBe(true);
    }
    // The first page had the part; the second asked for it and went on without it.
    expect(await requests(page)).toBe(0);
    expect(await requests(plain)).toBeGreaterThan(0);
  });
}

// Only the one-pass comparison sorts an array of every row; the part orders them by digits.
const fullSorts = (page, query) => page.evaluate(async ({ count, query }) => {
  const sort = Array.prototype.sort;
  let sorts = 0;
  Array.prototype.sort = function (...args) { if (this.length === count) sorts++; return sort.apply(this, args); };
  try { await window.grid.setQuery(query); } finally { Array.prototype.sort = sort; }
  return sorts;
}, { count: ROWS, query });

for (const state of ["hold", "fail"]) test("queries run in one pass until a missing large rows part is there: " + state, async ({ page }) => {
  await mount(page, false);
  await page.evaluate(state => { window.part = state; }, state);
  expect(await fullSorts(page, by("-key"))).toBe(1);
  await expect(page.locator('.cx-row[data-cx-id] [role="gridcell"], .cx-row[data-cx-id] [role="rowheader"]').first()).toHaveText(/^23[,.\s\u00a0]?999$/);
  expect(await fullSorts(page, by("number"))).toBe(1);
  const expected = await order(page, by("number"));
  // The next queries go on in one pass while the part comes, then use it.
  await page.evaluate(() => { window.part = "supply"; window.releasePart?.(); });
  await expect.poll(async () => await fullSorts(page, by("-key")) + await fullSorts(page, by("number"))).toBe(0);
  expect(await order(page, by("number")) === expected).toBe(true);
});

test("rows keep their supplied order in ties", async ({ page, context }) => {
  const plain = await context.newPage();
  await mount(page, true, { rowOrder: "supplied" }); await mount(plain, false, { rowOrder: "supplied" });
  for (const query of [by("few"), by("-state")]) expect(await order(page, query) === await order(plain, query), JSON.stringify(query)).toBe(true);
});

test("a newer sort replaces one still running", async ({ page }) => {
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await mount(page, true);
  const older = await page.evaluate(async () => {
    const older = window.grid.sort([{ column: "path", direction: "asc" }]).then(() => "settled", error => error.name);
    await window.grid.sort([{ column: "key", direction: "desc" }]);
    return older;
  });
  expect(["settled", "AbortError"]).toContain(older);
  expect(await page.evaluate(() => window.grid.getQuery().sort)).toEqual([{ column: "key", direction: "desc" }]);
  await expect(page.locator('.cx-row[data-cx-id] [role="gridcell"], .cx-row[data-cx-id] [role="rowheader"]').first()).toHaveText(/^2[34][,.\s\u00a0]?\d{3}$/);
  expect(errors).toEqual([]);
});
