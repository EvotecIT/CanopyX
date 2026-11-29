import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { viewPage, nextFrames, settleGrid, repo } from "./support.mjs";

// A live grid that starts empty: its first rows are the starting data, so its columns fit them and they do not flash.
const columns = [{ id: "file", title: "File", kind: "text" }, { id: "status", title: "Status", kind: "text" }, { id: "size", title: "Size", kind: "number" }];
const row = index => ({ id: "r" + index, cells: { file: "engineering-drawing-final-revision-" + String(index).padStart(5, "0"), status: "Done", size: index } });
const view = extra => ({ protocol: "canopyx/2", type: "grid", id: "jobs", label: "Jobs", rowHeight: 30, pageSize: 100, selection: "none", search: false,
  source: { kind: "inline" }, live: { flash: { durationMs: 5000 } }, columns, rows: [], ...extra });
async function open(page, extra, setup = "", wrap = html => html) {
  const html = wrap(viewPage(view(extra)).replace("</head>", "<script>" + setup + "</script></head>"));
  await page.route("http://canopyx.test/live", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.goto("http://canopyx.test/live");
  await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
}
const host = page => page.locator("[data-canopyx-host]");
const setRows = (page, rows) => host(page).evaluate((element, rows) => element.canopyx.setRows(rows), rows);
const widths = page => page.locator(".cx-hcell").evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().width)));
const flashing = page => page.locator(".cx-live-flash").count();
const gridRows = page => page.locator(".cx-row[data-cx-id]");

for (const [name, extra] of [["a flat grid", {}], ["a grid with totals", { reporting: { aggregates: [{ id: "total", column: "size", operation: "sum", label: "Total" }] } }]]) {
  test(`${name} that starts empty fits its columns to the first rows without flashing them`, async ({ page }) => {
    await open(page, extra);
    const empty = await widths(page);
    await setRows(page, Array.from({ length: 20 }, (_, index) => row(index)));
    await nextFrames(page);
    const first = await widths(page);
    expect(await flashing(page)).toBe(0);
    await host(page).evaluate(element => element.canopyx.autoSizeColumns());
    await nextFrames(page);
    expect(first).toEqual(await widths(page));
    expect(first).not.toEqual(empty);

    await setRows(page, Array.from({ length: 21 }, (_, index) => row(index)));
    await nextFrames(page);
    expect(await flashing(page)).toBeGreaterThan(0);
  });
}

test("a visible empty grid sizes its first rows when its tab is shown again", async ({ page }) => {
  const tabs = '<div class="cx-tabs" data-cx-tabs><div role="tablist" aria-label="Job views">' +
    '<button role="tab" id="jobs-tab" data-tab-id="jobs" aria-controls="jobs-panel" aria-selected="true">Jobs</button>' +
    '<button role="tab" id="summary-tab" data-tab-id="summary" aria-controls="summary-panel" aria-selected="false">Summary</button></div>' +
    '<section role="tabpanel" id="jobs-panel" aria-labelledby="jobs-tab">';
  const summary = '</section><section role="tabpanel" id="summary-panel" aria-labelledby="summary-tab" hidden>Summary</section></div>';
  const parts = ["ui-picker", "ui-navigation", "ui-tabs"].map(name =>
    fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-" + name + ".js"), "utf8")).join("\n");
  await open(page, {}, parts, html => html.replace('<body class="cx-page">', '<body class="cx-page">' + tabs).replace("</body>", summary + "</body>"));
  await expect(host(page)).toBeVisible();
  await expect(gridRows(page)).toHaveCount(0);
  await settleGrid(page);
  const empty = await widths(page);

  await page.getByRole("tab", { name: "Summary" }).click();
  await expect(host(page)).toBeHidden();
  await nextFrames(page);
  expect(await host(page).evaluate(element => element.clientWidth)).toBe(0);
  await setRows(page, [row(1), row(2)]);
  await page.getByRole("tab", { name: "Jobs" }).click();
  await expect(gridRows(page)).toHaveCount(2);
  await expect(gridRows(page).first()).toBeVisible();
  await settleGrid(page);
  const first = await widths(page);
  expect(first[0]).toBeGreaterThan(empty[0]);

  await host(page).evaluate(element => element.canopyx.autoSizeColumns());
  await settleGrid(page);
  expect(await widths(page)).toEqual(first);
});

test("a grid with rows keeps its columns and flashes its first live addition", async ({ page }) => {
  await open(page, { rows: [{ id: "seed", cells: { file: "a", status: "Done", size: 1 } }] });
  const before = await widths(page);
  await host(page).evaluate((element, row) => element.canopyx.applyTransaction({ add: [row] }), row(1));
  await nextFrames(page);
  expect(await widths(page)).toEqual(before);
  expect(await flashing(page)).toBeGreaterThan(0);
});

test("rows arriving in an empty filtered result flash, since the grid already had rows", async ({ page }) => {
  await open(page, { rows: [row(1)], search: true });
  await host(page).evaluate(element => element.canopyx.setQuery({ ...element.canopyx.getQuery(), search: "missing" }));
  await host(page).evaluate(element => element.canopyx.applyTransaction({ add: [{ id: "m", cells: { file: "missing", status: "Done", size: 2 } }] }));
  await nextFrames(page);
  expect(await flashing(page)).toBeGreaterThan(0);
});

async function openHosted(page, navigation, initialRows = []) {
  const cursor = navigation === "cursor";
  const setup = `window.sourceRows = ${JSON.stringify(initialRows)}; window.revision = "r1";
    CanopyX.configure("jobs", { source: { query(query) {
      const offset = query.offset ?? 0;
      return { protocol: "canopyx/2", type: ${JSON.stringify(cursor ? "gridCursorPage" : "gridPage")}, view: query.view,
        revision: window.revision, offset, total: ${cursor ? "null" : "window.sourceRows.length"},
        matched: ${cursor ? "null" : "window.sourceRows.length"}, items: window.sourceRows.slice(offset, offset + query.limit) };
    } } });`;
  await open(page, { source: { kind: "host", navigation }, rows: undefined, ...(cursor && { presentation: "paged" }) }, setup);
}

for (const navigation of ["offset", "cursor"]) {
  test(`a hosted ${navigation} grid fits its first refreshed rows without flashing`, async ({ page }) => {
    await openHosted(page, navigation);
    const empty = await widths(page);
    const refresh = await host(page).evaluate((element, rows) => {
      window.revision = "r2"; window.sourceRows = rows;
      return element.canopyx.refreshRows();
    }, [row(1), row(2)]);
    if (navigation === "cursor") {
      expect(refresh.newData).toBe(true);
      await expect(gridRows(page)).toHaveCount(0);
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
    }
    await expect(gridRows(page)).toHaveCount(2);
    await settleGrid(page);
    const first = await widths(page);
    expect(first[0]).toBeGreaterThan(empty[0]);
    expect(await flashing(page)).toBe(0);

    await host(page).evaluate(element => element.canopyx.updateRows([{ id: "r1", cells: { status: "Changed" } }]));
    await expect(gridRows(page).first()).toContainText("Changed");
    await expect(page.locator(".cx-live-flash")).toBeVisible();
  });
}

test("a hosted grid flashes when it refills after a regular query showed an empty revision", async ({ page }) => {
  await openHosted(page, "offset", [row(1)]);
  await expect(gridRows(page)).toHaveCount(1);
  await host(page).evaluate(async element => {
    window.revision = "r2"; window.sourceRows = [];
    await element.canopyx.setQuery({ ...element.canopyx.getQuery(), revision: undefined });
  });
  await expect(gridRows(page)).toHaveCount(0);
  await host(page).evaluate((element, rows) => {
    window.revision = "r3"; window.sourceRows = rows;
    return element.canopyx.refreshRows();
  }, [row(2)]);
  await expect(gridRows(page)).toHaveCount(1);
  await nextFrames(page);
  expect(await flashing(page)).toBeGreaterThan(0);
});

test("retrying a failed first projection shows its first rows without flashing", async ({ page }) => {
  await open(page, { reporting: { aggregates: [{ id: "total", column: "size", operation: "checkedTotal", label: "Total" }] } }, `
    CanopyX.use({ name: "first-projection", aggregates: { checkedTotal: values => {
      if (window.failTotal) throw new Error("Total temporarily unavailable");
      return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
    } } });`);
  const failure = await host(page).evaluate(async (element, rows) => {
    window.failTotal = true;
    try { await element.canopyx.setRows(rows); } catch (error) { return error.message; }
  }, [row(1)]);
  expect(failure).toContain("Total temporarily unavailable");
  await expect(gridRows(page)).toHaveCount(0);
  await page.evaluate(() => { window.failTotal = false; });
  await setRows(page, [row(1)]);
  await expect(gridRows(page)).toHaveCount(1);
  await nextFrames(page);
  expect(await flashing(page)).toBe(0);
});

for (const hidden of [false, true]) test(`first rows fit and measure ${hidden ? "when shown after receiving them at zero width" : "before rowsChanged"}`, async ({ page }) => {
  await open(page, { rowHeight: "auto", columns: [
    { ...columns[0], wrap: true, maxWidth: 300 }, columns[1], { ...columns[2], width: 120, fixed: true },
    { id: "notes", title: "Notes", kind: "text", flex: 1 }
  ] });
  await host(page).evaluate(element => {
    element.canopyx.setColumnWidth("status", 200);
    element.addEventListener("canopyx:rowsChanged", () => {
      window.firstRowBoxes = [...element.querySelectorAll(".cx-row[data-cx-id]")].map(row => {
        const { top, height } = row.getBoundingClientRect();
        return { top, height };
      });
    }, { once: true });
  });
  const empty = await widths(page);
  if (hidden) {
    await host(page).evaluate(element => { element.style.display = "none"; });
    await nextFrames(page);
  }
  const rows = [row(1), row(2)];
  rows[0].cells.file = "Engineering drawing with a long description that needs space";
  rows[1].cells.file = "Ready";
  await setRows(page, rows);
  if (hidden) await host(page).evaluate(element => { element.style.display = ""; });
  await settleGrid(page);
  const first = await widths(page);
  expect(first[0]).toBeGreaterThan(empty[0]);
  expect(first.slice(1, 3)).toEqual([200, 120]);
  const boxes = hidden ? await gridRows(page).evaluateAll(rows => rows.map(row => {
    const { top, height } = row.getBoundingClientRect();
    return { top, height };
  })) : await page.evaluate(() => window.firstRowBoxes);
  expect(boxes).toHaveLength(2);
  expect(boxes[0].height).toBeGreaterThan(boxes[1].height);
  expect(boxes[1].top - boxes[0].top).toBeCloseTo(boxes[0].height, 0);
  expect(await flashing(page)).toBe(0);
});

test("first fill keeps focus in the grid if fitting hides the focused column", async ({ page }) => {
  await open(page, { columns: [
    { ...columns[0], width: 800, fixed: true }, { ...columns[1], priority: "optional", sortable: true }
  ] });
  const sort = page.getByRole("columnheader", { name: "Status" }).getByRole("button", { name: "Status", exact: true });
  await sort.focus();
  await expect(sort).toBeFocused();
  const item = row(1);
  delete item.cells.size;
  item.cells.status = "LongStatusWithoutBreaks".repeat(10);
  await setRows(page, [item]);
  await expect(sort).toHaveCount(0);
  await expect(page.getByRole("grid")).toBeFocused();
});
