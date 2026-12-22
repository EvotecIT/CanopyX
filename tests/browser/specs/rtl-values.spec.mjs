// Numbers, sizes, dates and names on a right-to-left page keep their own order ("-27", not "27-") while staying at their
// side of the cell. rtl.spec.mjs, rtl-reporting.spec.mjs and rtl-controls.spec.mjs cover the layout around them.
import { test, expect } from "@playwright/test";
import { serveGrid } from "./column-groups-support.mjs";

test.use({ viewport: { width: 1200, height: 700 } });

const NAME = "Alpha storage server with a name longer than its column.example.com";
const view = (extra = {}) => ({ protocol: "canopyx/2", type: "grid", id: "values", label: "ערכים", pageSize: 20, selection: "multiple", rowHeight: 34, source: { kind: "inline" },
  columns: [{ id: "name", title: "שם", kind: "text", width: 220, sortable: true }, { id: "delta", title: "שינוי", kind: "number", width: 140, aggregatable: true, format: { minimumFractionDigits: 2 } },
    { id: "size", title: "גודל", kind: "number", width: 140, format: { suffix: " GB" } }, { id: "seen", title: "נראה", kind: "datetime", width: 220 }],
  rows: [{ id: "r1", cells: { name: NAME, delta: -27, size: 1.7, seen: "2026-01-01T12:00:00Z" } }, { id: "r2", cells: { name: "שרת", delta: -3, size: 2, seen: "2026-01-02T12:00:00Z" } }], ...extra });

/** The characters of an element's text as they stand on the page, left to right. */
const drawn = locator => locator.evaluate(element => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT), range = document.createRange(), marks = [];
  for (let node; (node = walker.nextNode());) for (let at = 0; at < node.data.length; at++) {
    if (/\s/.test(node.data[at])) continue;
    range.setStart(node, at); range.setEnd(node, at + 1); const box = range.getBoundingClientRect();
    if (box.width) marks.push([box.left, node.data[at]]);
  }
  return marks.sort((a, b) => a[0] - b[0]).map(mark => mark[1]).join("");
});
const cell = (page, row, column) => page.locator('.cx-row[data-cx-id="' + row + '"] .cx-cell').nth(column);

for (const lang of ["en", "he"]) test("signed numbers, sizes and dates read as written on a right-to-left page (" + lang + ")", async ({ page }) => {
  await serveGrid(page, view(), { dir: "rtl", lang });
  for (const [column, text] of [[1, "-27.00"], [2, "1.7GB"], [3, "2026-01-0112:00UTC"]])
    expect((await drawn(cell(page, "r1", column).locator(".cx-text"))).replace(/[\u200e\u200f]/g, "")).toBe(text);
  // A right-to-left name still reads from the right, and every text column starts at the right edge.
  expect(await drawn(cell(page, "r2", 0).locator(".cx-text"))).toBe("תרש");
  const edges = await cell(page, "r2", 0).evaluate(element => [element.getBoundingClientRect().right, element.querySelector(".cx-text").getBoundingClientRect().right]);
  expect(edges[0] - edges[1]).toBeLessThan(16);
});

test("a long name that is cut keeps its beginning on a right-to-left page", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit puts the ellipsis at the left edge of a right-to-left box.");
  await page.setViewportSize({ width: 800, height: 700 });
  await serveGrid(page, view(), { dir: "rtl" });
  const text = cell(page, "r1", 0).locator(".cx-text"), box = await text.boundingBox();
  expect(await text.evaluate(element => element.scrollWidth - element.clientWidth)).toBeGreaterThan(20);
  const first = await text.evaluate(element => { const range = document.createRange(); range.setStart(element.firstChild, 0); range.setEnd(element.firstChild, 1); return range.getBoundingClientRect().left; });
  expect(first).toBeGreaterThanOrEqual(box.x - 1);
  expect(first).toBeLessThan(box.x + 20);
});

test("group totals keep the sign in front of the number beside a right-to-left label", async ({ page }) => {
  await serveGrid(page, view({ statusBar: true, reporting: { groupBy: [{ column: "name", direction: "asc" }], aggregates: [{ id: "sum", column: "delta", operation: "sum", label: "סכום" }] } }),
    { runtime: "canopyx-reporting", dir: "rtl", options: "{labels:{gridAggregateSum:'סכום {value}'}}" });
  const total = page.locator(".cx-aggregate-part").first();
  await expect(total).toContainText("-27.00");
  expect(await drawn(total)).toBe("-27.00םוכס");
  await page.evaluate(() => window.api.setSelection(["r1", "r2"]));
  const selected = page.locator(".cx-grid-status .agg span").first();
  await expect(selected).toHaveText("שינוי: -30.00");
  expect(await drawn(selected)).toBe("-30.00:יוניש");
});

test("the printed table follows the page's direction and keeps the order of its values", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {
    window.parent.paper = { dir: document.documentElement.dir, cells: [...document.querySelectorAll("tbody td")].map(cell => { const style = getComputedStyle(cell); return [style.textAlign, style.unicodeBidi]; }) };
  }; });
  await serveGrid(page, view({ rows: view().rows.slice(0, 1) }), { dir: "rtl" });
  await page.evaluate(() => window.api.print({ scope: "all" }));
  const paper = await page.evaluate(() => window.paper);
  expect(paper.dir).toBe("rtl");
  expect(paper.cells).toEqual([["right", "plaintext"], ["left", "plaintext"], ["left", "plaintext"], ["right", "plaintext"]]);
});

test("a left-to-right page keeps its alignment and order", async ({ page }) => {
  await serveGrid(page, view(), { dir: "ltr" });
  expect(await drawn(cell(page, "r1", 1).locator(".cx-text"))).toBe("-27.00");
  expect(await cell(page, "r1", 0).locator(".cx-text").evaluate(element => [getComputedStyle(element).unicodeBidi, getComputedStyle(element).textAlign])).toEqual(["normal", "start"]);
});
