import { test, expect } from "@playwright/test";
import { runtimeAssets } from "./support.mjs";
import { POLICIES } from "./csp-support.mjs";
import { COLUMNS, ROWS, grid, html, open, ids, holdQuerySlice } from "./shared-dataset-fixture.mjs";

const dataset = { id: "orders", columns: COLUMNS, rows: ROWS };
const sort = { sort: [{ column: "amount", direction: "asc" }] };

test("one transaction keeps each grid's live order, selection, focus, drawer, and event", async ({ page }) => {
  const view = { ...grid("stable"), selection: "multiple", query: sort, live: { flash: { durationMs: 5000 } } };
  const realTime = { ...view, id: "sorted", label: "Sorted",
    query: { ...sort, filters: [{ column: "amount", operator: "ge", values: [0] }] }, live: { stableOrder: false } };
  const nonce = "shared-dataset-test";
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener("securitypolicyviolation", event => window.violations.push(event.effectiveDirective));
  });
  await open(page, html(dataset, [view, realTime], { theme: "dark", nonce }), { "content-security-policy": POLICIES["nonce only"](nonce) });
  await expect.poll(() => ids(page, "stable")).toHaveLength(6);
  await expect.poll(() => ids(page, "sorted")).toHaveLength(6);
  const stableRow = page.locator('#stable [data-cx-id="o1"]');
  await page.evaluate(async () => {
    const stable = document.getElementById("stable"), sorted = document.getElementById("sorted");
    stable.canopyx.setSelection(["o1", "o5"]);
    await sorted.canopyx.openDetails("o1");
    window.changes = [];
    for (const host of [stable, sorted]) host.addEventListener("canopyx:rowsChanged", event => window.changes.push([host.id, event.detail]));
  });
  const drawer = page.locator(".cx-drawer[data-cx-record=o1]");
  const close = drawer.getByRole("button", { name: "Close" });
  await close.focus();
  const result = await page.evaluate(() => CanopyX.dataset("orders").applyTransaction({
    add: [{ id: "new", cells: { region: "West", amount: 5 } }],
    update: [{ id: "o1", cells: { amount: 99 } }],
    remove: ["o5", "absent"]
  }));
  expect(result).toEqual({ added: ["new"], updated: ["o1"], removed: ["o5"], missing: ["absent"], revision: "dataset-2" });
  await expect.poll(() => ids(page, "stable")).toEqual(["o0", "new", "o1", "o2", "o3", "o4"]);
  await expect.poll(() => ids(page, "sorted")).toEqual(["o0", "new", "o2", "o3", "o4", "o1"]);
  await expect(stableRow).toHaveAttribute("aria-selected", "true");
  await expect(stableRow.locator(".cx-cell.cx-live-flash")).toHaveCount(1);
  await expect(drawer).toContainText("99");
  await expect(close).toBeFocused();
  expect(await page.evaluate(() => document.getElementById("stable").canopyx.getSelection())).toEqual(["o1"]);
  expect(await page.evaluate(() => window.changes)).toEqual([
    ["stable", { ...result, orderChanged: true, newData: false, source: "api" }],
    ["sorted", { ...result, orderChanged: false, newData: false, source: "api" }]
  ]);
  const refusal = await page.evaluate(async () => {
    const dataset = CanopyX.dataset("orders"), previous = dataset.getRows();
    const message = await dataset.applyTransaction({
      update: [{ id: "o0", cells: { amount: -100 } }, { id: "o4", cells: { amount: "bad" } }]
    }).then(() => null, error => error.message);
    return { message, same: dataset.getRows() === previous, events: window.changes.length };
  });
  expect(refusal).toEqual({ message: expect.stringMatching(/numeric grid cells/i), same: true, events: 2 });
  await expect(page.locator('#stable [data-cx-id=o0]')).not.toContainText("-100");
  await page.evaluate(() => CanopyX.dataset("orders").applyTransaction({ update: [{ id: "o1", cells: { amount: -4 } }] }));
  await expect.poll(() => ids(page, "sorted")).toEqual(["o0", "new", "o2", "o3", "o4"]);
  await expect(drawer).toContainText("-4");
  await expect(drawer.getByRole("button", { name: "Next record" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.locator("#stable").getByRole("button", { name: "Re-sort" }).click();
  await expect.poll(() => ids(page, "stable")).toEqual(["o1", "o0", "new", "o2", "o3", "o4"]);
  expect(await page.evaluate(() => window.violations)).toEqual([]);
  expect(page.errors).toEqual([]);
});

test("queued patches wait for initial rows and run in order across mounts and replacements", async ({ page }) => {
  await open(page, html(null, [], { script: `
    window.loads = 0;
    window.orders = CanopyX.defineDataset({ id: "orders", columns: ${JSON.stringify(COLUMNS)}, load: () => {
      window.loads++;
      return new Promise(resolve => window.answer = resolve);
    } });` }));
  expect(await page.evaluate(() => [window.loads, window.orders.getRows()])).toEqual([0, null]);
  await page.evaluate(() => {
    window.early = window.orders.applyTransaction({ add: [{ id: "new", cells: { region: "North", amount: 10 } }] });
    const update = [{ id: "new", cells: { amount: 11 } }];
    window.later = window.orders.applyTransaction({ update });
    update[0].cells.amount = -1;
    update.length = 0;
  });
  await expect.poll(() => page.evaluate(() => window.loads)).toBe(1);
  await page.evaluate(view => {
    const host = Object.assign(document.createElement("div"), { id: view.id });
    document.body.append(host);
    window.mounted = CanopyX.createDataGrid(host, { view });
  }, grid("midway"));
  const [early, later] = await page.evaluate(async rows => {
    window.answer(rows);
    return Promise.all([window.early, window.later, window.mounted.ready]).then(values => values.slice(0, 2));
  }, ROWS);
  expect(early.added).toEqual(["new"]);
  expect(later.updated).toEqual(["new"]);
  expect(await page.evaluate(() => window.loads)).toBe(1);
  await expect(page.locator('#midway [data-cx-id="new"]')).toContainText("11");
  const after = await page.evaluate(async () => {
    const replacement = window.orders.setRows([{ id: "fresh", cells: { region: "West", amount: 20 } }]);
    const patch = window.orders.applyTransaction({ update: [{ id: "fresh", cells: { amount: 21 } }] });
    const [, result] = await Promise.all([replacement, patch]);
    return result;
  });
  expect(after.updated).toEqual(["fresh"]);
  await expect(page.locator('#midway [data-cx-id="fresh"]')).toContainText("21");
  await expect.poll(() => ids(page, "midway")).toEqual(["fresh"]);

  await page.evaluate(() => { window.refreshing = window.orders.refresh(); });
  await expect.poll(() => page.evaluate(() => window.loads)).toBe(2);
  await page.evaluate(() => window.orders.applyTransaction({ update: [{ id: "fresh", cells: { amount: 22 } }] }));
  await page.evaluate(async rows => { window.answer(rows); await window.refreshing; }, ROWS);
  await expect(page.locator('#midway [data-cx-id="fresh"]')).toContainText("22");
  expect(await page.evaluate(() => window.orders.getRows().map(row => row.id))).toEqual(["fresh"]);
});

test("a captured revision rejects newer values and record navigation follows the kept order", async ({ page }) => {
  const rows = Array.from({ length: 500 }, (_, i) => ({ id: "o" + i, cells: { region: "North", amount: i } }));
  await open(page, html({ ...dataset, rows }, [{ ...grid("list"), query: sort }]));
  await expect(page.locator("#list")).toHaveAttribute("data-cx-ready", "true");
  const revisions = await page.evaluate(async () => {
    const list = document.getElementById("list").canopyx, dataset = CanopyX.dataset("orders");
    await dataset.applyTransaction({ update: [{ id: "o300", cells: { amount: 10000 } }] });
    const captured = list.prepareExport({ scope: "filtered" });
    await dataset.applyTransaction({ update: [{ id: "o300", cells: { amount: 11000 } }] });
    let exportError;
    try { for await (const row of captured.rows()) { void row; } }
    catch (error) { exportError = error.message; }
    await list.reload();
    await list.openRecord("o300");
    return { captured: captured.request.revision, current: list.getQuery().revision, exportError };
  });
  expect(revisions).toEqual({ captured: "dataset-2", current: "dataset-3", exportError: expect.stringMatching(/dataset|snapshot|revision/i) });
  const drawer = page.locator(".cx-drawer");
  await expect(drawer).toHaveAttribute("data-cx-record", "o300");
  await expect(drawer).toContainText("11,000");
  await drawer.getByRole("button", { name: "Next record" }).click();
  await expect(drawer).toHaveAttribute("data-cx-record", "o301");
});

test("the original dataset handle updates readers across a runtime upgrade", async ({ page }) => {
  await open(page, html(dataset, [grid("original")], { runtime: "grid", script: `
    window.originalRuntime = CanopyX;
    window.orders = CanopyX.dataset("orders");
  ` }));
  await expect.poll(() => ids(page, "original")).toHaveLength(6);
  await page.addScriptTag({ content: runtimeAssets("reporting").script });
  const result = await page.evaluate(async view => {
    const host = Object.assign(document.createElement("div"), { id: view.id }); document.body.append(host);
    const later = CanopyX.createDataGrid(host, { view });
    await later.ready;
    const touched = [];
    for (const reader of window.orders.views())
      reader.element.addEventListener("canopyx:rowsChanged", () => touched.push(reader.view.id));
    await window.orders.applyTransaction({ add: [{ id: "joined", cells: { region: "West", amount: 10 } }] });
    return { changedRuntime: window.originalRuntime !== CanopyX, touched: touched.sort() };
  }, grid("later"));
  expect(result).toEqual({ changedRuntime: true, touched: ["later", "original"] });
  await expect.poll(() => ids(page, "original")).toContain("joined");
  await expect.poll(() => ids(page, "later")).toContain("joined");
});

test("an export reads its own revision while a newer search keeps the reader busy", async ({ page }) => {
  await open(page, html(null, [grid("list")], { script: `
    CanopyX.defineDataset({ id: "orders", columns: ${JSON.stringify(COLUMNS)}, owned: true,
      rows: Array.from({ length: 22000 }, (_, i) => ({ id: "o" + i, cells: { region: "North", amount: i } })) });
  ` }));
  await expect(page.locator("#list")).toHaveAttribute("data-cx-ready", "true");
  await page.evaluate(async () => {
    const list = document.getElementById("list").canopyx, orders = CanopyX.dataset("orders");
    await orders.applyTransaction({ update: [{ id: "o0", cells: { amount: -1 } }] });
    window.capture = list.prepareExport({ scope: "filtered", values: "raw" });
  });
  await holdQuerySlice(page);
  await page.evaluate(() => { window.searching = document.getElementById("list").canopyx.setQuery({ search: "North" }); });
  await expect.poll(() => page.evaluate(() => typeof window.releaseQuery)).toBe("function");
  await page.evaluate(() => {
    window.applying = CanopyX.dataset("orders").applyTransaction({ update: [{ id: "o0", cells: { amount: -2 } }] });
  });
  await expect.poll(() => page.evaluate(() => CanopyX.dataset("orders").getRows()[0].cells.amount)).toBe(-2);
  const value = await page.evaluate(async () => {
    const rows = window.capture.rows();
    try {
      const row = (await rows.next()).value;
      return { id: row.id, amount: row.cells.amount.value };
    } finally {
      await rows.return();
      window.releaseQuery();
      await Promise.all([window.searching, window.applying]);
    }
  });
  expect(value).toEqual({ id: "o0", amount: -1 });
  await expect(page.locator('#list [data-cx-id=o0]')).toContainText("-2");
});

test("a filtered live drawer moves when another row leaves the result", async ({ page }) => {
  const filtered = { ...grid("filtered"), query: { ...sort, filters: [{ column: "amount", operator: "ge", values: [0] }] } };
  await open(page, html({ ...dataset, rows: ROWS.slice(0, 3) }, [filtered]));
  await expect.poll(() => ids(page, "filtered")).toEqual(["o0", "o1", "o2"]);
  await page.evaluate(() => document.getElementById("filtered").canopyx.openRecord("o1"));
  const drawer = page.locator(".cx-drawer");
  const previous = drawer.getByRole("button", { name: "Previous record" });
  await expect(previous).toBeEnabled();

  await page.evaluate(() => CanopyX.dataset("orders").applyTransaction({
    update: [{ id: "o0", cells: { amount: -1 } }]
  }));
  await expect.poll(() => ids(page, "filtered")).toEqual(["o1", "o2"]);
  await expect(previous).toBeDisabled();
  await drawer.getByRole("button", { name: "Next record" }).click();
  await expect(drawer).toHaveAttribute("data-cx-record", "o2");
});
