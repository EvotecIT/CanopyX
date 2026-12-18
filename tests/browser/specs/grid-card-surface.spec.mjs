import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";
import { serveGrid } from "./editing-support.mjs";

// A grid in a host's own panel: pinned cells match the rows around them, and a short host on a phone still shows rows.
const columns = [{ id: "name", title: "Name", kind: "text", rowHeader: true, pin: "left", width: 160 }, ...["site", "state", "started", "note"].map(id => ({ id, title: id, kind: "text", width: 150 }))];
const rows = Array.from({ length: 12 }, (_, i) => ({ id: "r" + i, cells: { name: "Windows Update " + i, site: "EMEA-London", state: "Degraded", started: "2026-11-15", note: "Pending reboot after update " + i } }));
const view = { protocol: "canopyx/2", type: "grid", id: "g", label: "Incidents", rowHeight: 40, pageSize: 100, selection: "single", search: true, source: { kind: "inline" }, columns, rows };
// Fixed widths keep the columns from narrowing or hiding, so a narrow host scrolls under the pinned column.
const fixedView = { ...view, columns: columns.map(column => column.pin ? column : { ...column, fixed: true }) };
async function open(page, width, style = "", scheme = "light", definition = view) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width, height: 800 });
  const html = viewPage(definition, "auto").replace('<div class="cx-host" data-canopyx-host', '<div class="cx-host" data-canopyx-host data-cx-chrome="embedded" style="' + style + '"').replace('<body class="cx-page">', '<body class="cx-page" style="background:rgb(120,130,140)">');
  await page.route("http://canopyx.test/card", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/card"); await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
}
const background = (page, selector) => page.locator(selector).first().evaluate(element => getComputedStyle(element).backgroundColor);

for (const scheme of ["light", "dark"]) test(`embedded pins match the row when fitted and cover scrolling columns (${scheme})`, async ({ page }) => {
  await open(page, 1400, "", scheme);
  const pinned = ".cx-row [data-cx-pin]";
  await expect(page.locator(".cx-data-grid")).not.toHaveClass(/cx-scroll-x/);
  expect(await background(page, pinned)).toBe("rgba(0, 0, 0, 0)");
  await page.locator(pinned).nth(1).hover();
  expect(await background(page, ".cx-row:hover [data-cx-pin]")).toBe("rgba(0, 0, 0, 0)");
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.setSelection(["r3"]));
  expect(await background(page, '.cx-row[aria-selected="true"] [data-cx-pin]')).toBe("rgba(0, 0, 0, 0)");

  await open(page, 700, "--cx-embedded-surface:rgb(120,130,140)", scheme, fixedView);
  await expect(page.locator(".cx-data-grid")).toHaveClass(/cx-scroll-x/);
  expect(await background(page, pinned)).toBe("rgb(120, 130, 140)");
  await open(page, 700, "", scheme, fixedView);
  expect(await background(page, pinned)).not.toBe("rgba(0, 0, 0, 0)");
});

test("fitted embedded pins keep formatting, edit marks and range selection", async ({ page }) => {
  await serveGrid(page, { view: { ...view, rangeSelection: true,
    columns: [{ ...columns[0], editable: true }, ...columns.slice(1)],
    formatRules: [{ id: "attention", label: "Needs attention", column: "name",
      when: { operator: "and", filters: [{ column: "name", operator: "eq", values: ["Windows Update 1"] }] },
      style: { tone: "warning" } }]
  } });
  const host = page.locator(".cx-data-grid");
  await host.evaluate(element => element.setAttribute("data-cx-chrome", "embedded"));
  await expect(host).not.toHaveClass(/cx-scroll-x/);
  const pinned = id => host.locator('.cx-row[data-cx-id="' + id + '"] > [data-cx-pin]');
  await expect(pinned("r1")).toHaveClass(/cx-fmt-fill/);
  await expect.soft(pinned("r1")).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)", { timeout: 1000 });

  const edited = pinned("r0");
  await edited.click();
  await page.keyboard.press("F2");
  await edited.getByRole("textbox").fill("Restart required");
  await page.keyboard.press("Enter");
  await expect(edited).toHaveClass(/cx-dirty/);
  await expect.soft(edited).toHaveCSS("background-image", /^linear-gradient\(135deg/, { timeout: 1000 });

  await host.evaluate(element => element.canopyx.setCellRanges([{ startRow: 1, endRow: 2, startColumn: "name" }]));
  const rangeEdge = host.locator(".cx-row > [data-cx-pin].cx-range-t");
  await expect(rangeEdge).toHaveCSS("background-size", /^100% 2px/, { timeout: 1000 });
});

for (const autoHeight of [true, false]) test(`a short phone grid follows measured rows with autoHeight ${autoHeight}`, async ({ page }) => {
  await open(page, 390, "height:200px", "light", { ...view, autoHeight });
  const room = () => page.evaluate(() => {
    const grid = document.querySelector(".cx-grid"), header = grid.querySelector(".cx-head").offsetHeight;
    const rows = [...grid.querySelectorAll(".cx-row[data-cx-id]")].slice(0, 3).map(row => row.offsetHeight);
    return { available: grid.clientHeight - header, needed: Math.min(240, rows.reduce((sum, height) => sum + height, 0)) };
  });
  await expect.poll(async () => { const { available, needed } = await room(); return available - needed; }).toBeGreaterThanOrEqual(-1);
  const before = await room();
  await page.addStyleTag({ content: '.cx-row[data-cx-id="r0"] .cx-phone-fields { padding-block-end: 24px; }' });
  await expect.poll(async () => (await room()).needed).toBeGreaterThan(before.needed);
  await expect.poll(async () => { const { available, needed } = await room(); return available - needed; }).toBeGreaterThanOrEqual(-1);
  const settled = await page.locator(".cx-data-grid").evaluate(host => host.offsetHeight);
  await nextFrames(page);
  expect(await page.locator(".cx-data-grid").evaluate(host => host.offsetHeight)).toBe(settled);

  await page.setViewportSize({ width: 1400, height: 800 });
  const host = page.locator(".cx-data-grid");
  await expect(host).not.toHaveClass(/cx-phone/);
  await expect.poll(() => host.evaluate(element => element.offsetHeight)).toBeLessThan(settled);
});

// A grid that scrolls sideways fades the edge that hides more columns, so a cut-off cell reads as more to scroll. A pinned
// side keeps its shadow instead. The first column is too wide to stay in place while the grid scrolls.
test("sideways scrolling fades only the edge with more columns", async ({ page }) => {
  const unpinned = { ...fixedView, columns: fixedView.columns.map(({ pin, ...column }, index) => ({ ...column, fixed: true, width: index ? column.width : 600 })) };
  await open(page, 700, "", "light", unpinned);
  const host = page.locator(".cx-data-grid"), grid = host.locator(".cx-grid");
  await expect(host).toHaveClass(/cx-fade-end/);
  await expect(host).not.toHaveClass(/cx-fade-start/);
  const mask = await grid.evaluate(element => getComputedStyle(element).maskImage);
  expect(mask).toContain("linear-gradient");
  // A translucent text colour leaves the interior opaque: the mask uses only the colour's hue.
  const interior = await grid.evaluate(element => {
    element.style.setProperty("--hfx-color-text", "rgb(0 0 0 / 50%)");
    const stops = getComputedStyle(element).maskImage; element.style.removeProperty("--hfx-color-text"); return stops;
  });
  expect(interior).not.toMatch(/0\.5\)/);
  expect(interior).toContain("linear-gradient");
  await grid.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await expect(host).toHaveClass(/cx-fade-start/);
  await expect(host).not.toHaveClass(/cx-fade-end/);

  await open(page, 700, "", "light", fixedView);
  await expect(host).toHaveClass(/cx-fade-end/);
  await grid.evaluate(element => { element.scrollLeft = 40; });
  await expect(host).toHaveClass(/cx-scroll-left/);
  await expect(host).not.toHaveClass(/cx-fade-start/);

  // Right to left, the hidden columns start on the left: scrollLeft runs negative and the mask runs from the right.
  await open(page, 700, "", "light", unpinned);
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  await grid.evaluate(element => { element.scrollLeft = -element.scrollWidth; });
  await expect(host).toHaveClass(/cx-fade-start/);
  await expect(host).not.toHaveClass(/cx-fade-end/);
  expect(await grid.evaluate(element => getComputedStyle(element).maskImage)).toContain("to left");
  await grid.evaluate(element => { element.scrollLeft = 0; });
  await expect(host).toHaveClass(/cx-fade-end/);
  await expect(host).not.toHaveClass(/cx-fade-start/);
  await page.evaluate(() => { document.documentElement.dir = ""; });

  await open(page, 1400, "", "light", unpinned);
  await expect(host).not.toHaveClass(/cx-fade-start|cx-fade-end/);
  expect(await grid.evaluate(element => getComputedStyle(element).maskImage)).toBe("none");
});
