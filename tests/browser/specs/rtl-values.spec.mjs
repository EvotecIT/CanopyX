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
  // Firefox counts no overflow on the right of a right-to-left box, so the text itself is measured.
  expect(await text.evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().width - element.clientWidth; })).toBeGreaterThan(20);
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

test("printed cards keep the order of titles, fields and totals on a right-to-left page", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.parent.printed = document.documentElement.outerHTML; }; });
  const cards = view({ layout: { mode: "cards" }, reporting: { grouping: { column: "name", direction: "asc" }, aggregates: [{ id: "sum", column: "delta", operation: "sum", label: "סכום" }] } });
  cards.columns = [cards.columns[1], cards.columns[0], ...cards.columns.slice(2)];
  await serveGrid(page, cards, { runtime: "canopyx-reporting", dir: "rtl" });
  await page.evaluate(() => window.api.print({ scope: "filtered" }));
  const paper = await page.evaluate(() => {
    const doc = new DOMParser().parseFromString(window.printed, "text/html");
    return { titles: [...doc.querySelectorAll(".cx-print-card h2")].map(item => item.textContent), totals: [...doc.querySelectorAll("[data-cx-print-subtotal] bdi")].map(item => item.textContent) };
  });
  expect(paper.titles).toContain("-27.00");
  expect(paper.totals).toContain("-27.00");
});

test("printed property details keep the sign in front of the number on a right-to-left page", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {
    const value = document.querySelector("dl dd"), range = document.createRange(), text = document.createTreeWalker(value, NodeFilter.SHOW_TEXT).nextNode();
    const left = at => { range.setStart(text, at); range.setEnd(text, at + 1); return range.getBoundingClientRect().left; };
    window.parent.printed = { text: value.textContent, signFirst: left(0) < left(1) };
  }; });
  const details = view({ reporting: { detail: {} } }); details.rows[0].detail = { type: "properties", items: [{ name: "שינוי", value: "-27" }] };
  await serveGrid(page, details, { runtime: "canopyx-reporting", dir: "rtl" });
  await page.evaluate(() => window.api.print({ scope: "all" }));
  expect(await page.evaluate(() => window.printed)).toEqual({ text: "-27", signFirst: true });
});

test("a total is isolated whole when its label's first letter becomes two in upper case", async ({ page }) => {
  await serveGrid(page, view({ reporting: { groupBy: [{ column: "name", direction: "asc" }], aggregates: [{ id: "sum", column: "delta", operation: "sum", label: "Sum" }] } }),
    { runtime: "canopyx-reporting", dir: "rtl", lang: "de", options: "{labels:{gridAggregateSum:'ßumme {value}'}}" });
  await expect(page.locator(".cx-aggregate-part bdi").first()).toHaveText(/^-27\D00$/);
});

test("the first value on a phone follows its column's alignment", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const aligned = view(); aligned.columns[0].alignment = "end"; aligned.rows[0].cells.name = "Alpha";
  await serveGrid(page, aligned);
  const gaps = await cell(page, "r1", 0).evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element.querySelector(".cx-phone-primary .cx-text"));
    const text = range.getBoundingClientRect(), box = element.getBoundingClientRect(); return [text.left - box.left, box.right - text.right];
  });
  expect(gaps[1]).toBeLessThan(gaps[0]);
});

for (const dir of ["ltr", "rtl"]) for (const wrap of [false, true]) test((wrap ? "wrapped" : "plain") + " values follow their column's alignment (" + dir + ")", async ({ page }) => {
  const aligned = view({ rows: [{ id: "r1", cells: { name: "Alpha", delta: 1, size: 2, seen: "Beta" } }] });
  aligned.columns = ["start", "center", "end"].map(alignment => ({ id: alignment, title: alignment, kind: "text", width: 200, alignment, wrap }));
  aligned.rows[0].cells = { start: "Alpha", center: "Alpha", end: "Alpha" };
  await serveGrid(page, aligned, { dir });
  const places = await page.locator('.cx-row[data-cx-id="r1"]').evaluate(row => [...row.querySelectorAll(".cx-cell")].map(cell => {
    const range = document.createRange(); range.selectNodeContents(cell.querySelector(".cx-text,.cx-wrapped-text"));
    const text = range.getBoundingClientRect(), box = cell.getBoundingClientRect(), left = text.left - box.left, right = box.right - text.right;
    return Math.abs(left - right) < 8 ? "center" : left < right ? "left" : "right";
  }));
  expect(places).toEqual(dir === "rtl" ? ["right", "center", "left"] : ["left", "center", "right"]);
});

test("a wrapped name of several lines follows its column's alignment on a right-to-left page", async ({ page }) => {
  const aligned = view(); Object.assign(aligned.columns[0], { alignment: "end", wrap: true, width: 160, minWidth: 160 });
  await serveGrid(page, aligned, { dir: "rtl" });
  await expect(cell(page, "r1", 0).locator(".cx-wrapped-text")).toHaveCSS("text-align", "left");
});

test("a left-to-right page keeps its alignment and order", async ({ page }) => {
  await serveGrid(page, view(), { dir: "ltr" });
  expect(await drawn(cell(page, "r1", 1).locator(".cx-text"))).toBe("-27.00");
  expect(await cell(page, "r1", 0).locator(".cx-text").evaluate(element => [getComputedStyle(element).unicodeBidi, getComputedStyle(element).textAlign])).toEqual(["normal", "start"]);
});
