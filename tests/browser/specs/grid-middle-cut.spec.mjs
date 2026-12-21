// Text cut in the middle: its start and end show, and the whole text stays for hover, focus, copying and screen readers.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo, viewPage, nextFrames } from "./support.mjs";

const part = '<script data-canopyx-part="cell-formats">' + fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-cell-formats.js"), "utf8") + "</script>";
const NAMES = ["api", "checkout", "reports"].map(name => `customer-self-service-portal-preproduction.eu-west-2.${name}.example`);

async function open(page, columns = {}, width = 900, { state = {}, rows = 0, names: extra = [], after = [], values = NAMES, ...more } = {}) {
  const names = [...NAMES, "short.example", ...extra, ...Array.from({ length: rows }, (_, index) => "host-" + index + ".example")];
  const view = { protocol: "canopyx/2", type: "grid", id: "names", label: "Names", rowHeight: 34, pageSize: 100, selection: "single", search: false, source: { kind: "inline" },
    columns: [{ id: "name", title: "Name", kind: "text", width: 240, fixed: true, rowHeader: true, truncate: "middle", ...columns }, { id: "state", title: "State", kind: "text", width: 200, fixed: true, ...state }, ...after],
    rows: names.map((name, index) => ({ id: "r" + index, cells: { name, state: index < values.length && state.truncate ? values[index] : "Active " + index } })), ...more };
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage(view).replace("</head>", () => `<style>.cx-host{width:${width}px}</style>` + part + "</head>") }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await nextFrames(page);
}
const cell = (page, id) => page.locator(`.cx-row[data-cx-id="${id}"] .cx-cell`).first();
const tail = (page, id) => cell(page, id).locator(".cx-tail").getAttribute("data-cx-tail");

for (const [kind, columns] of [["plain", {}], ["linked", { linkTemplate: "/names/{state}" }], ["identifier", { presenter: { kind: "identifier" } }]]) {
  test(`long ${kind} names keep their start and their end`, async ({ page }) => {
    await open(page, columns);
    // The end starts at a separator, so every piece in it stands whole whatever the font makes of its width.
    for (const [index, name] of NAMES.entries()) {
      const end = await tail(page, "r" + index);
      expect(end).toMatch(/^[.-]/);
      expect(name.endsWith(end) && end.length < name.length).toBe(true);
    }
    await expect(cell(page, "r3").locator(".cx-tail")).toHaveCount(0);
    // The end stands inside the cell, and the cell's text is still the whole name.
    const box = await cell(page, "r0").evaluate(element => { const end = element.querySelector(".cx-tail").getBoundingClientRect(), outer = element.getBoundingClientRect(); return { inside: end.right <= outer.right + 1, text: element.textContent }; });
    expect(box).toEqual({ inside: true, text: NAMES[0] });
    await cell(page, "r0").hover();
    await expect(cell(page, "r0")).toHaveAttribute("title", NAMES[0]);
  });
}

test("selecting a cut name copies it whole", async ({ page }) => {
  await open(page);
  expect(await cell(page, "r1").evaluate(element => { getSelection().selectAllChildren(element); return getSelection().toString().trim(); })).toBe(NAMES[1]);
  await expect(page.getByRole("rowheader", { name: NAMES[1], exact: true })).toHaveCount(1);
});

test("the row with the keyboard focus shows its name whole", async ({ page }) => {
  await open(page);
  await cell(page, "r3").click();
  await page.keyboard.press("ArrowUp");
  const whole = page.locator(".cx-row:focus-visible .cx-cell").first().locator(".cx-text");
  await expect.poll(() => whole.evaluate(element => element.getBoundingClientRect().width >= element.scrollWidth - 1 && element.scrollWidth > 300)).toBe(true);
  // Drawing the row again while its name stands whole keeps the cut for when the focus leaves.
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.refresh());
  await nextFrames(page);
  expect(await tail(page, "r2")).toMatch(/reports\.example$/);
  if (process.env.CX_SHOT) await page.screenshot({ path: process.env.CX_SHOT });
});

test("a wider column shows the whole name, and a narrower one cuts it again", async ({ page }) => {
  await open(page, { fixed: false }, 1200);
  const resize = width => page.evaluate(width => document.querySelector("[data-canopyx-host]").canopyx.setColumnWidth("name", width), width);
  await resize(640);
  await expect(cell(page, "r0").locator(".cx-tail")).toHaveCount(0);
  await resize(200);
  await expect(cell(page, "r0").locator(".cx-tail")).toHaveCount(1);
});

// The focused row rises over the other rows, never over the sticky header it scrolls under.
test("a focused row with a whole name scrolls under the header", async ({ page }) => {
  await open(page, {}, 900, { rows: 40 });
  await cell(page, "r1").click();
  await page.keyboard.press("ArrowUp");
  await page.locator(".cx-grid").first().evaluate(element => { element.scrollTop = 20; });
  await nextFrames(page);
  const top = await page.evaluate(() => {
    const head = document.querySelector(".cx-head").getBoundingClientRect(), row = document.querySelector('.cx-row[data-cx-id="r0"]').getBoundingClientRect();
    const x = head.left + 300, y = Math.max(head.top + 2, row.top + 2);
    return { under: row.top < head.bottom, header: !!document.elementFromPoint(x, y)?.closest(".cx-head") };
  });
  expect(top).toEqual({ under: true, header: true });
});

// A pinned column keeps its edge while its focused name stands whole.
test("a pinned cut name stays pinned while it has the focus", async ({ page }) => {
  await open(page, { pin: "left" }, 700, { state: { width: 900 } });
  await expect(page.locator(".cx-data-grid.cx-scroll-x")).toHaveCount(1);
  await cell(page, "r3").click();
  await page.keyboard.press("ArrowUp");
  await expect(cell(page, "r2").locator(".cx-tail")).toHaveCount(1);
  await page.locator(".cx-grid").first().evaluate(element => { element.scrollLeft = 300; });
  await nextFrames(page);
  const pinned = await cell(page, "r2").evaluate(element => ({ position: getComputedStyle(element).position, left: Math.round(element.getBoundingClientRect().left - element.closest(".cx-grid").getBoundingClientRect().left) }));
  expect(pinned).toEqual({ position: "sticky", left: 0 });
});

// A focused name stays inside the row, which clips anything past it. Column widths are set from the name's own width, so
// each case holds whatever the fonts: it grows after its start, or back from its end, or over the whole row, and only a
// name longer than the row ends with an ellipsis.
const LONG = NAMES.map(name => name + "/" + name);
// "covers" says whether it covers the cells before and after its own.
for (const [kind, name, state, rest, whole, covers] of [
  ["grows after its start", 0.3, 0.3, 1.2, true, [false, true]],
  ["grows back from its end", 1.2, 0.3, 0, true, [true, false]],
  ["spans the row", 0.6, 0.3, 0.6, true, [true, true]],
  ["is longer than the row", 0.3, 0.3, 0.3, false, [true, true]]
]) test(`a focused cut name that ${kind} stays inside the row`, async ({ page }) => {
  await page.setViewportSize({ width: 3000, height: 800 });
  await open(page, {}, 2000, { values: LONG, state: { truncate: "middle", width: 300 } });
  const size = await page.locator('.cx-row[data-cx-id="r2"] .cx-cell').nth(1).locator(".cx-text").evaluate(element => element.scrollWidth);
  const px = share => Math.round(share * size);
  await open(page, { width: px(name), truncate: "end" }, px(name) + px(state) + px(rest) + 2, { values: LONG, state: { truncate: "middle", width: px(state) }, after: rest ? [{ id: "rest", title: "Rest", kind: "text", width: px(rest), fixed: true }] : [] });
  const target = page.locator('.cx-row[data-cx-id="r2"] .cx-cell').nth(1);
  await expect(target.locator(".cx-tail")).toHaveCount(1);
  await cell(page, "r3").click();
  await page.keyboard.press("ArrowUp");
  const fits = await target.evaluate(element => {
    const text = element.querySelector(".cx-text"), row = element.closest(".cx-row").getBoundingClientRect(), box = text.getBoundingClientRect(), own = element.getBoundingClientRect();
    return { whole: box.width >= text.scrollWidth - 1, inside: box.right <= row.right + 1 && box.left >= row.left - 1, ellipsis: getComputedStyle(text).textOverflow, covers: [box.left < own.left - 1, box.right > own.right + 1] };
  });
  expect(fits).toEqual({ whole, inside: true, ellipsis: "ellipsis", covers });
});

// A focused row shows one cut value whole, its first, so two whole values never cover each other; the others show on hover.
test("a focused row shows only its first cut value whole", async ({ page }) => {
  await open(page, {}, 900, { state: { truncate: "middle", width: 200 } });
  await cell(page, "r3").click();
  await page.keyboard.press("ArrowUp");
  const cells = page.locator('.cx-row[data-cx-id="r2"] .cx-cell');
  await expect(cells.nth(1).locator(".cx-tail")).toHaveCount(1);
  const standing = () => cells.evaluateAll(list => list.slice(0, 2).map(element => getComputedStyle(element.querySelector(".cx-text")).position));
  expect(await standing()).toEqual(["absolute", "static"]);
});

// A value stacked over a second line keeps its plain end cut; the tail only stands beside text directly in the cell.
test("a stacked identifier keeps no tail beside its first line", async ({ page }) => {
  await open(page, { presenter: { kind: "identifier", secondaryColumn: "state", stack: true } }, 900, { rowHeight: "auto" });
  await expect(cell(page, "r0").locator(".p-stack")).toHaveCount(1);
  await expect(cell(page, "r0").locator(".cx-tail")).toHaveCount(0);
});

// A name with no separator keeps the letter cut; a last piece longer than the cut leaves the end at the next separator.
for (const [kind, name, expected] of [
  ["a name without separators", "customerselfserviceportalpreproductioneuwesttwocheckoutexample", /^[a-z]{4,}$/],
  ["a long last piece", "customer.selfserviceportalpreproductioneuwesttwocheckout.example", /^\.example$/]
]) test(`the end of ${kind} still shows`, async ({ page }) => {
  await open(page, {}, 900, { names: [name] });
  const end = await tail(page, "r4");
  expect(end).toMatch(expected);
  expect(name.endsWith(end)).toBe(true);
});

// The cut counts letters, not UTF-16 units, so an emoji at the cut stands whole or not at all. Two names one letter apart put
// the cut on both sides of a pair's middle.
test("an emoji at the cut is never split", async ({ page }) => {
  const names = ["a", "ab"].map(end => "\u{1F600}".repeat(60) + end);
  await open(page, {}, 900, { names });
  for (const [index, name] of names.entries()) {
    const end = await tail(page, "r" + (4 + index));
    expect(end).toMatch(/^(\u{1F600})+ab?$/u);
    expect(name.endsWith(end)).toBe(true);
  }
});
