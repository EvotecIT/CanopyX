import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

// A live grid that starts empty: its first rows are the starting data, so its columns fit them and they do not flash.
const columns = [{ id: "file", title: "File", kind: "text" }, { id: "status", title: "Status", kind: "text" }, { id: "size", title: "Size", kind: "number" }];
const row = index => ({ id: "r" + index, cells: { file: "engineering-drawing-final-revision-" + String(index).padStart(5, "0"), status: "Done", size: index } });
const view = extra => ({ protocol: "canopyx/2", type: "grid", id: "jobs", label: "Jobs", rowHeight: 30, pageSize: 100, selection: "none", search: false,
  source: { kind: "inline" }, live: { flash: { durationMs: 5000 } }, columns, rows: [], ...extra });
async function open(page, extra) {
  await page.route("http://canopyx.test/live", route => route.fulfill({ contentType: "text/html", body: viewPage(view(extra)) }));
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.goto("http://canopyx.test/live");
  await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
}
const grid = "document.querySelector('[data-canopyx-host]').canopyx";
const setRows = (page, rows) => page.evaluate(async ({ grid, rows }) => { await eval(grid).setRows(rows); }, { grid, rows });
const widths = page => page.locator(".cx-hcell").evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().width)));
const flashing = page => page.locator(".cx-live-flash").count();

for (const [name, extra] of [["a flat grid", {}], ["a grid with totals", { reporting: { aggregates: [{ id: "total", column: "size", operation: "sum", label: "Total" }] } }]]) {
  test(`${name} that starts empty fits its columns to the first rows without flashing them`, async ({ page }) => {
    await open(page, extra);
    const empty = await widths(page);
    await setRows(page, Array.from({ length: 20 }, (_, index) => row(index)));
    await nextFrames(page);
    const first = await widths(page);
    expect(await flashing(page)).toBe(0);
    await page.evaluate(grid => eval(grid).autoSizeColumns(), grid);
    await nextFrames(page);
    expect(first).toEqual(await widths(page));
    expect(first).not.toEqual(empty);

    await setRows(page, Array.from({ length: 21 }, (_, index) => row(index)));
    await nextFrames(page);
    expect(await flashing(page)).toBeGreaterThan(0);
  });
}

test("a grid with rows keeps its columns and flashes its first live addition", async ({ page }) => {
  await open(page, { rows: [{ id: "seed", cells: { file: "a", status: "Done", size: 1 } }] });
  const before = await widths(page);
  await page.evaluate(async ({ grid, rows }) => { await eval(grid).applyTransaction({ add: rows }); }, { grid, rows: [row(1)] });
  await nextFrames(page);
  expect(await widths(page)).toEqual(before);
  expect(await flashing(page)).toBeGreaterThan(0);
});

test("rows arriving in an empty filtered result flash, since the grid already had rows", async ({ page }) => {
  await open(page, { rows: [row(1)], search: true });
  await page.evaluate(grid => eval(grid).setQuery({ ...eval(grid).getQuery(), search: "missing" }), grid);
  await page.evaluate(async ({ grid, rows }) => { await eval(grid).applyTransaction({ add: rows }); }, { grid, rows: [{ id: "m", cells: { file: "missing", status: "Done", size: 2 } }] });
  await nextFrames(page);
  expect(await flashing(page)).toBeGreaterThan(0);
});
