import { test, expect } from "@playwright/test";
import { viewPage } from "./support.mjs";

// A host often hands every row the same history point objects, one per period. Rows the grid takes through setRows or a
// transaction keep one frozen point per shared object, so many rows over a few periods do not hold a point per cell.
test("live row intake keeps a shared history point as one frozen point", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "grid", id: "services", label: "Services", rowHeight: 34, pageSize: 100, selection: "none", search: false,
    source: { kind: "inline" }, live: { batchMs: 0 },
    columns: [{ id: "name", title: "Name", kind: "text" }, { id: "history", title: "History", kind: "text", presenter: { kind: "statusStrip" } }],
    rows: [{ id: "seed", cells: { name: "Seed", history: "Healthy" } }] };
  await page.route("http://127.0.0.1:8996/", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://127.0.0.1:8996/");
  await page.waitForFunction(() => document.querySelector("[data-canopyx-host]")?.canopyx);
  const result = await page.evaluate(async () => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    await grid.ready;
    const periods = Array.from({ length: 30 }, (_, day) => ({ period: "Day " + day, value: day, tone: day % 3 ? "success" : "danger" }));
    const rows = (count, value = "Healthy") => Array.from({ length: count }, (_, i) => ({ id: "r" + i, cells: { name: "Service " + i, history: { value, series: periods } } }));
    const points = () => grid.view.rows.map(row => row.cells.history?.series?.[4]).filter(Boolean);
    await grid.setRows(rows(500));
    const afterSet = points();
    const retained = grid.view.rows.find(row => row.id === "r1");
    const next = rows(500);
    next[0].cells.history.value = "Changed";
    const partial = await grid.setRows(next);
    const afterPartial = { updated: partial.updated, distinct: new Set(points()).size,
      retained: retained === grid.view.rows.find(row => row.id === "r1") };
    const history = (series = periods) => ({ value: "Degraded", series });
    await grid.applyTransaction({
      add: [
        { id: "x", cells: { name: "Extra", history: history(periods.map(point => ({ ...point }))) } },
        { id: "y", cells: { name: "Other", history: history() } }
      ],
      update: [{ id: "r0", cells: { history: history() } }]
    });
    const pointAt = id => grid.view.rows.find(row => row.id === id).cells.history.series[4];
    const afterTransaction = { separate: pointAt("x") !== pointAt("y"), shared: pointAt("y") === pointAt("r0"),
      frozen: Object.isFrozen(pointAt("y")) };
    const poller = await grid.poll({ intervalMs: 60000, load: () => rows(3, "Unknown") });
    try { await grid.refreshRows(); }
    finally { poller.stop(); }
    const afterLoad = points();
    return { count: afterSet.length, distinct: new Set(afterSet).size, frozen: Object.isFrozen(afterSet[0]), point: { ...afterSet[0] },
      sourceUntouched: !Object.isFrozen(periods[4]), afterPartial, afterTransaction,
      loadCount: afterLoad.length, loadDistinct: new Set(afterLoad).size, loadFrozen: Object.isFrozen(afterLoad[0]),
      strips: document.querySelectorAll(".p-strip, .p-slots, [class*='p-strip']").length };
  });
  expect(result).toMatchObject({ count: 500, distinct: 1, frozen: true, point: { period: "Day 4", value: 4, tone: "success" },
    sourceUntouched: true, afterPartial: { updated: ["r0"], distinct: 1, retained: true }, afterTransaction: { separate: true, shared: true, frozen: true },
    loadCount: 3, loadDistinct: 1, loadFrozen: true });
  // The shared points still paint as status strips.
  await expect(page.locator('.cx-row[data-cx-id="r0"]')).toContainText("Service 0");
  expect(result.strips).toBeGreaterThan(0);
});

test("hosted sparklines mark the last occurrence of a repeated point", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "grid", id: "trends", label: "Trends", rowHeight: 34, pageSize: 50,
    selection: "none", search: false, source: { kind: "host" }, live: {},
    columns: [
      { id: "line", title: "Line", kind: "number", width: 120, presenter: { kind: "sparklineLine", mark: "last" } },
      { id: "bars", title: "Bars", kind: "number", width: 120, presenter: { kind: "sparklineBars", mark: "last" } }
    ] };
  const html = viewPage(view).replace("</head>", `<script>CanopyX.configure("trends", {
    source: { query: q => ({ protocol: "canopyx/2", type: "gridPage", view: q.view, revision: "r1", offset: q.offset,
      total: 1, matched: 1, items: [{ id: "a", cells: { line: 1, bars: 1 } }] }) }
  });</script></head>`);
  await page.route("http://127.0.0.1:8996/", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://127.0.0.1:8996/");
  const host = page.locator("[data-cx-ready]");
  await host.evaluate(async element => {
    const grid = element.canopyx;
    await grid.ready;
    const repeated = { period: "Sample", value: 1 };
    const series = [repeated, { period: "Following sample", value: 2 }, repeated];
    await grid.updateRows([{ id: "a", cells: { line: { value: 1, series }, bars: { value: 1, series } } }]);
  });
  await expect(host.locator(".p-line circle")).toHaveAttribute("cx", "95");
  await expect(host.locator(".p-spark i.cx-history-mark")).toHaveCount(1);
  await expect(host.locator(".p-spark i").last()).toHaveClass(/cx-history-mark/);
});

test("live row intake preserves history values projected by a cell serializer", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "grid", id: "statuses", label: "Statuses", rowHeight: 34, pageSize: 50,
    selection: "none", search: false, source: { kind: "inline" }, live: {},
    columns: [{ id: "history", title: "History", kind: "text", presenter: { kind: "statusStrip" } }],
    rows: [{ id: "seed", cells: { history: "Healthy" } }] };
  await page.route("http://127.0.0.1:8996/", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://127.0.0.1:8996/");
  const host = page.locator("[data-cx-ready]");
  await host.evaluate(async element => {
    const grid = element.canopyx;
    await grid.ready;
    const point = { period: "Today", value: 1 };
    const cell = tone => ({ value: "Service", series: [point],
      toJSON() { return { value: this.value, series: [{ ...point, tone }] }; } });
    await grid.setRows([
      { id: "a", cells: { history: cell("success") } },
      { id: "b", cells: { history: cell("danger") } }
    ]);
  });
  await expect(host.locator('[data-cx-id="a"] .p-strip i')).toHaveClass("success");
  await expect(host.locator('[data-cx-id="b"] .p-strip i')).toHaveClass("danger");
});
