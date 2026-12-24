import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

// The order a desktop grid fits in: optional columns hide, plain text narrows (full value on hover), normal columns hide,
// and only then the grid scrolls. Essential, pinned and fixed columns, and pills, always keep their place and width.
// A short result (eight rows or fewer) is shown whole whatever height bound its host has.
const long = "A long value that would push the grid sideways";

async function open(page, view, { width, height } = {}) {
  await page.route("http://canopyx.test/order", route => route.fulfill({ contentType: "text/html", body: viewPage(view)
    .replace('<div class="cx-host"', '<div style="' + (width ? "width:" + width + "px;" : "") + (height ? "height:" + height + "px;" : "") + '" class="cx-host"') }));
  await page.goto("http://canopyx.test/order"); await page.waitForSelector("[data-cx-ready]"); await nextFrames(page); await nextFrames(page);
  return page.evaluate(() => {
    const grid = document.querySelector(".cx-grid");
    return { overflow: grid.scrollWidth - grid.clientWidth, shown: [...grid.querySelectorAll(".cx-hcell")].map(cell => cell.dataset.cxColumn),
      widths: Object.fromEntries([...grid.querySelectorAll(".cx-hcell")].map(cell => [cell.dataset.cxColumn, Math.round(cell.getBoundingClientRect().width)])) };
  });
}

function grid(columns, rows = 3) {
  return { protocol: "canopyx/2", type: "grid", id: "order", label: "Order", pageSize: 100, selection: "none", search: false, source: { kind: "inline" }, columns,
    rows: Array.from({ length: rows }, (_, i) => ({ id: "r" + i, cells: Object.fromEntries(columns.map(column => [column.id,
      column.presenter?.kind === "enum" ? { value: "Degraded and waiting for review", tone: "warning" } : column.id + " " + i + " " + long])) })) };
}

test("essential, pinned and fixed columns stay at their width, and only then the grid scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const columns = [{ id: "name", title: "Name", kind: "text", rowHeader: true },
    { id: "key", title: "Key", kind: "text", priority: 1 },
    { id: "pinned", title: "Pinned", kind: "text", pinned: "right", width: 220, minWidth: 220 },
    { id: "fixed", title: "Fixed", kind: "text", width: 260, fixed: true },
    { id: "state", title: "State", kind: "text", priority: 1, presenter: { kind: "enum" } },
    { id: "normal", title: "Normal", kind: "text" }];
  const fitted = await open(page, grid(columns), { width: 800 });
  // The normal column gives way; what must stay stays, and the grid scrolls for it.
  expect(fitted.shown).not.toContain("normal");
  for (const id of ["name", "key", "pinned", "fixed", "state"]) expect(fitted.shown).toContain(id);
  expect(fitted.widths.fixed).toBe(260);
  expect(fitted.overflow).toBeGreaterThan(1);
  // A pill keeps its whole label rather than being cut to fit.
  const pill = page.locator('.cx-row [data-cx-column="state"] .p-pill, .cx-row .p-pill').first();
  expect(await pill.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
});

test("normal text narrows before a normal column hides", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const columns = ["name", "first", "second", "third"].map(id => ({ id, title: id, kind: "text", ...(id === "name" ? { rowHeader: true } : {}) }));
  // A short identity keeps the contract about the three long text columns on every platform's fonts.
  const view = () => { const view = grid(columns); view.rows.forEach((row, i) => row.cells.name = "Item " + i); return view; };
  const roomy = await open(page, view(), { width: 1150 });
  expect(roomy.shown).toEqual(["name", "first", "second", "third"]);
  // Narrow enough that whole values cannot fit, wide enough that eleven characters of each can: nothing hides or scrolls.
  const narrowed = await open(page, view(), { width: 680 });
  expect(narrowed.shown).toEqual(["name", "first", "second", "third"]);
  expect(narrowed.overflow).toBeLessThanOrEqual(1);
  expect(narrowed.widths.third).toBeLessThan(roomy.widths.third);
});

for (const phone of [false, true]) test(`a short list is shown whole under a smaller height bound${phone ? " on a phone" : ""}`, async ({ page }) => {
  await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1200, height: 800 });
  const columns = [{ id: "name", title: "Name", kind: "text", rowHeader: true }, { id: "site", title: "Site", kind: "text" }, { id: "owner", title: "Owner", kind: "text" }];
  const rows = page => page.evaluate(() => {
    const grid = document.querySelector(".cx-grid");
    return { cut: grid.scrollHeight > grid.clientHeight + 1, count: grid.querySelectorAll(".cx-row[data-cx-id]").length };
  });
  await open(page, grid(columns, 8), { height: 240 });
  expect(await rows(page)).toEqual({ cut: false, count: 8 });
  // A longer result keeps the bound and scrolls inside it.
  await page.unrouteAll();
  await open(page, grid(columns, 30), { height: 240 });
  expect((await rows(page)).cut).toBe(true);
  // A phone keeps its usual minimum of the header and three rows; a desktop keeps the bound.
  if (!phone) expect(await page.locator("[data-canopyx-host]").evaluate(host => host.getBoundingClientRect().height)).toBeLessThanOrEqual(241);
});

test("a paged grid reserves the rows of its page, not every match", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const view = grid([{ id: "name", title: "Name", kind: "text", rowHeader: true }, { id: "site", title: "Site", kind: "text" }], 8);
  // A fixed host height that holds the page's three rows but not all eight matches.
  Object.assign(view, { presentation: "paged", pageLength: 3, pageSize: 3, autoHeight: false });
  await open(page, view, { height: 300 });
  expect(await page.locator(".cx-row[data-cx-id]").count()).toBe(3);
  expect(await page.locator("[data-canopyx-host]").evaluate(host => host.getBoundingClientRect().height)).toBeLessThanOrEqual(301);
});

test("a short list shrinks back when a filter leaves fewer rows", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const view = grid([{ id: "name", title: "Name", kind: "text", rowHeader: true }, { id: "site", title: "Site", kind: "text" }], 8);
  view.search = true;
  await open(page, view, { height: 240 });
  const host = page.locator("[data-canopyx-host]");
  const tall = await host.evaluate(element => element.getBoundingClientRect().height);
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.setQuery({ search: "name 1 " }));
  await expect.poll(() => page.locator(".cx-row[data-cx-id]").count()).toBe(1);
  await nextFrames(page);
  expect(await host.evaluate(element => element.getBoundingClientRect().height)).toBeLessThan(tall - 100);
});

test("a wrapping change column keeps its before and after values whole", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  // A before and after pair stays on one line in its cell, so wrapping never cuts it.
  const before = "Review before the change", after = "Review after the change";
  // Fixed neighbours leave the change column too little room, so it must stop at its own floor and let the grid scroll.
  const view = grid([{ id: "name", title: "Name", kind: "text", rowHeader: true, width: 220, fixed: true }, { id: "site", title: "Site", kind: "text", width: 220, fixed: true }]);
  view.columns.push({ id: "owner", title: "Owner", kind: "text", wrap: true, priority: 1, presenter: { kind: "change", beforeAfter: true } });
  view.rows.forEach(row => { row.cells.owner = { value: after, changes: [{ name: "Owner", before, after, kind: "text" }] }; });
  await open(page, view, { width: 600 });
  // Each value's glyphs stay inside the cell that holds it.
  const values = await page.evaluate(() => [...document.querySelectorAll(".cx-row del, .cx-row ins")].map(element => {
    const cell = element.closest(".cx-cell").getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(element);
    return [...range.getClientRects()].every(rect => rect.right <= cell.right + 1 && rect.left >= cell.left - 1);
  }));
  expect(values.length).toBeGreaterThanOrEqual(6);
  expect(values.filter(fits => !fits)).toEqual([]);
});

test("a one-line change column is never cut: it keeps both values whole or moves behind +N columns", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const before = "Review before the change", after = "Review after the change";
  const view = grid([{ id: "name", title: "Name", kind: "text", rowHeader: true, width: 220, fixed: true }, { id: "site", title: "Site", kind: "text", width: 220, fixed: true }]);
  view.columns.push({ id: "owner", title: "Owner", kind: "text", presenter: { kind: "change", beforeAfter: true } });
  view.rows.forEach(row => { row.cells.owner = { value: after, changes: [{ name: "Owner", before, after, kind: "text" }] }; });
  // Too narrow for the whole pair beside the fixed columns, wide enough for eleven characters of it.
  const fitted = await open(page, view, { width: 700 });
  expect(fitted.shown).not.toContain("owner");
  await expect(page.locator(".cx-hidden-fields").first()).toBeVisible();
  // With room for the pair it shows, and each value stays inside its cell.
  await page.unrouteAll();
  const roomy = await open(page, view, { width: 1100 });
  expect(roomy.shown).toContain("owner");
  const values = await page.evaluate(() => [...document.querySelectorAll(".cx-row del, .cx-row ins")].map(element => {
    const cell = element.closest(".cx-cell").getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(element);
    return [...range.getClientRects()].every(rect => rect.right <= cell.right + 1 && rect.left >= cell.left - 1);
  }));
  expect(values.length).toBeGreaterThanOrEqual(6);
  expect(values.filter(fits => !fits)).toEqual([]);
});

test("short labels stay whole while a longer text beside them has more room", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const columns = ["name", "role", "zone", "note"].map(id => ({ id, title: id, kind: "text" })), view = grid(columns);
  for (const row of view.rows) row.cells = { name: "srv01", role: "Domain controller", zone: { value: "Low", badges: [{ text: "Production west", tone: "info" }] }, note: long + " and further" };
  await open(page, view, { width: 660 });
  const cut = id => page.locator('.cx-row[data-cx-id="r0"] .cx-cell').nth(columns.findIndex(column => column.id === id)).evaluate(cell => {
    const end = Math.max(...[...cell.querySelectorAll(".cx-text,.cx-badge")].map(item => item.getBoundingClientRect().left + item.scrollWidth));
    return end > cell.getBoundingClientRect().right - parseFloat(getComputedStyle(cell).paddingRight) + 1;
  });
  expect([await cut("name"), await cut("role"), await cut("zone"), await cut("note")]).toEqual([false, false, false, true]);
});
