import { test, expect } from "@playwright/test";
import { COLUMNS, ROWS, grid, html, open, ids } from "./shared-dataset-fixture.mjs";

test("removal guards pending readers and isolates old handles and loads from a reused id", async ({ page }) => {
  await open(page, html(null, [], { script: `
    window.old = CanopyX.defineDataset({ id: "orders", columns: ${JSON.stringify(COLUMNS)}, load: () =>
      new Promise(resolve => window.finishOld = resolve) });
  ` }));
  const refusal = await page.evaluate(async view => {
    const host = document.createElement("div"); document.body.append(host);
    window.reader = CanopyX.createDataGrid(host, { view });
    window.initial = window.old.ready().then(() => "ready", error => error.name);
    return window.old.remove().then(() => "removed", error => error.message);
  }, grid("reader"));
  expect(refusal).toContain("mounted views");
  await expect.poll(() => page.evaluate(() => typeof window.finishOld)).toBe("function");

  const outcome = await page.evaluate(async ({ columns, rows }) => {
    window.reader.destroy();
    await window.old.remove();
    const replacement = CanopyX.defineDataset({ id: "orders", columns, rows, owned: true });
    window.finishOld([{ id: "old", cells: { amount: 99 } }]);
    await replacement.ready();
    const staleWrite = await window.old.setRows([]).then(() => "written", error => error.name);
    return { initial: await window.initial, staleWrite, oldRows: window.old.getRows(), oldViews: window.old.views().length,
      sameHandle: replacement === CanopyX.dataset("orders"), sameRows: replacement.getRows() === rows };
  }, { columns: COLUMNS, rows: ROWS });
  expect(outcome).toEqual({ initial: "AbortError", staleWrite: "AbortError", oldRows: null, oldViews: 0, sameHandle: true, sameRows: true });
  expect(await page.evaluate(() => CanopyX.dataset("orders").getRows().map(row => row.id))).toEqual(ROWS.map(row => row.id));
});

test("replacing JS rows drops the original registry payload", async ({ page }) => {
  await open(page, html(null, []));
  const result = await page.evaluate(async ({ columns, rows }) => {
    const dataset = CanopyX.defineDataset({ id: "orders", columns, rows });
    rows[0].cells.amount = -1;
    await dataset.ready();
    const original = dataset.getRows();
    await dataset.setRows([{ id: "current", cells: { amount: 16 } }]);
    // The page registry was the root that kept the original cloned rows alive.
    const registered = window[Symbol.for("canopyx.page")].datasets.get("orders");
    return { original: original[0].cells.amount, hasInitialPayload: Object.hasOwn(registered.definition ?? registered, "rows"),
      current: dataset.getRows().map(row => row.id) };
  }, { columns: COLUMNS, rows: ROWS });
  expect(result).toEqual({ original: 0, hasInitialPayload: false, current: ["current"] });
});

test("removing markup withdraws its definition before any reader loads it", async ({ page }) => {
  await open(page, html({ id: "orders", columns: COLUMNS, rows: ROWS }, []));
  const result = await page.evaluate(async columns => {
    const markup = CanopyX.dataset("orders");
    await markup.remove();
    const replacement = CanopyX.defineDataset({ id: "orders", columns, rows: [{ id: "new", cells: { amount: 5 } }] });
    await replacement.ready();
    return { markup: document.querySelector(".cx-dataset"), current: replacement.getRows().map(row => row.id) };
  }, COLUMNS);
  expect(result).toEqual({ markup: null, current: ["new"] });
});

for (const owned of [false, true]) test(`a failed loader is retried by a view and by dataset refresh (owned=${owned})`, async ({ page }) => {
  await open(page, html(null, [grid("reader")], { script: `
    window.loads = 0;
    window.loadedRows = ${JSON.stringify(ROWS)};
    window.orders = CanopyX.defineDataset({ id: "orders", columns: ${JSON.stringify(COLUMNS)}, owned: ${owned}, load: async () => {
      if (++window.loads === 1) throw new Error("source offline");
      if (window.loads === 2) return [{ id: "invalid", cells: { amount: "wrong type" } }];
      return window.loadedRows;
    } });` }));
  const reader = page.locator("#reader");
  await expect(reader).toContainText("source offline");
  await reader.getByRole("button", { name: "Retry" }).click();
  await expect(reader).toContainText(/numeric grid cells/i);
  expect(await page.evaluate(() => [window.loads, window.orders.getRows()])).toEqual([2, null]);
  await page.evaluate(() => window.orders.refresh());
  await expect.poll(() => ids(page, "reader")).toHaveLength(6);
  expect(await page.evaluate(() => [window.loads, window.orders.getRows() === window.loadedRows])).toEqual([3, owned]);
});

test("a replacement during the first sliced query keeps the mounting reader ready", async ({ page }) => {
  await open(page, html(null, []));
  await page.evaluate(async ({ columns, view }) => {
    window.orders = CanopyX.defineDataset({ id: "orders", columns, owned: true,
      rows: Array.from({ length: 50000 }, (_, i) => ({ id: "o" + i, cells: { region: "North " + i, amount: i } })) });
    await window.orders.ready();
    // Spend the first slice's time budget deterministically and pause at its real browser yield.
    const now = performance.now, origin = now.call(performance);
    let elapsed = 0;
    performance.now = () => origin + (elapsed += 16);
    Object.defineProperty(window, "scheduler", { configurable: true, value: { yield: () =>
      window.releaseQuery ? Promise.resolve() : new Promise(resolve => {
        performance.now = now;
        window.releaseQuery = resolve;
      }) } });
    const host = Object.assign(document.createElement("div"), { id: view.id }); document.body.append(host);
    const reader = CanopyX.createDataGrid(host, { view });
    window.mounted = reader.ready.then(() => "ready", error => error.name);
  }, { columns: COLUMNS, view: { ...grid("slice"), query: { search: "north" } } });
  await expect.poll(() => page.evaluate(() => typeof window.releaseQuery)).toBe("function");
  await page.evaluate(() => {
    window.replaced = window.orders.setRows([{ id: "next", cells: { region: "North changed", amount: 1 } }]);
  });
  await expect.poll(() => page.evaluate(() => window.orders.getRows().length)).toBe(1);
  const ready = await page.evaluate(async () => {
    window.releaseQuery();
    await window.replaced;
    return window.mounted;
  });
  expect(ready).toBe("ready");
  await expect.poll(() => ids(page, "slice")).toEqual(["next"]);
});
