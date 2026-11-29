import { test, expect } from "@playwright/test";
import { viewPage } from "./support.mjs";

// A host often hands every row the same history point objects, one per period. Rows the grid takes through setRows or a
// transaction keep one frozen point per shared object, so many rows over a few periods do not hold a point per cell.
test("setRows and transactions keep a shared history point as one frozen point", async ({ page }) => {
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
    const rows = count => Array.from({ length: count }, (_, i) => ({ id: "r" + i, cells: { name: "Service " + i, history: { value: "Healthy", series: periods } } }));
    const points = () => grid.view.rows.map(row => row.cells.history?.series?.[4]).filter(Boolean);
    await grid.setRows(rows(500));
    const afterSet = points();
    // An equal point the host created on its own stays its own point.
    await grid.applyTransaction({ add: [{ id: "x", cells: { name: "Extra", history: { value: "Healthy", series: periods.map(point => ({ ...point })) } } },
      { id: "y", cells: { name: "Other", history: { value: "Healthy", series: periods } } }] });
    const added = id => grid.view.rows.find(row => row.id === id).cells.history.series[4];
    return { count: afterSet.length, distinct: new Set(afterSet).size, frozen: Object.isFrozen(afterSet[0]), point: { ...afterSet[0] },
      sourceUntouched: !Object.isFrozen(periods[4]), separate: added("x") !== added("y"), addedFrozen: Object.isFrozen(added("y")),
      strips: document.querySelectorAll(".p-strip, .p-slots, [class*='p-strip']").length };
  });
  expect(result).toMatchObject({ count: 500, distinct: 1, frozen: true, point: { period: "Day 4", value: 4, tone: "success" },
    sourceUntouched: true, separate: true, addedFrozen: true });
  // The shared points still paint as status strips.
  await expect(page.locator('.cx-row[data-cx-id="r0"]')).toContainText("Service 0");
  expect(result.strips).toBeGreaterThan(0);
});
