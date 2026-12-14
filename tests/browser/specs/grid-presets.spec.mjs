import { test, expect } from "@playwright/test";
import path from "node:path";
import { viewPage, nextFrames, openGridControl, repo } from "./support.mjs";
import { serveGrid } from "./editing-support.mjs";

// Declared views and quick filters (docs/data-protocol.md, "Declared views and quick filters"): the default declared view
// decides the first query, the Views menu lists declared views above the reader's own, and quick filter chips are
// ordinary predicates of the reader's query. A column can export its display text while the others export raw values.
const api = "document.querySelector('[data-canopyx-host]').canopyx";
const rows = Array.from({ length: 60 }, (_, i) => ({ id: "u" + String(i).padStart(2, "0"),
  cells: { name: "User " + i, enabled: i % 3 ? "yes" : "no", age: i * 3, score: { value: 90 + i / 10, text: (90 + i / 10).toFixed(1) + " %" } } }));
const definition = (extra = {}) => ({ protocol: "canopyx/2", type: "grid", id: "users", label: "Users", source: { kind: "inline" },
  rowHeight: 28, pageSize: 100, selection: "single", search: true,
  columns: [{ id: "name", title: "Name", kind: "text", width: 160, sortable: true }, { id: "enabled", title: "Enabled", kind: "text", width: 100 },
    { id: "age", title: "Password age", kind: "number", width: 120, sortable: true }, { id: "score", title: "Score", kind: "number", width: 100, sortable: true }],
  rows, ...extra });
const disabled = { id: "disabled", label: "Disabled accounts", columns: ["name", "age"], filters: [{ column: "enabled", operator: "eq", values: ["no"] }],
  sort: [{ column: "age", direction: "desc" }], default: true };
const stale = { id: "stale", label: "Stale passwords", filter: { column: "age", operator: "gt", values: [90] }, showCount: true };
const off = { id: "off", label: "Disabled", filter: { column: "enabled", operator: "eq", values: ["no"] }, showCount: true };

async function open(page, view) {
  const assets = path.join(repo, "CanopyX.Html/Assets");
  await page.route(/http:\/\/canopyx.test\/canopyx-(presets|buckets|row-actions|live|facets|cell-range|filter-editor)\.(js|css)$/, route => route.fulfill({ path: path.join(assets, path.basename(new URL(route.request().url()).pathname)) }));
  await page.route("http://canopyx.test/presets", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/presets", { waitUntil: "domcontentloaded" });
  await page.evaluate(code => eval(code).ready, api);
  await nextFrames(page);
}
const visibleHeaders = page => page.locator(".cx-data-grid [role=columnheader]").evaluateAll(cells => cells.filter(cell => cell.getClientRects().length).map(cell => cell.textContent.trim()));
// The grid's aria-rowcount counts the matching rows and the header row.
const matched = page => page.locator(".cx-data-grid [role=grid]").getAttribute("aria-rowcount").then(count => Number(count) - 1);

test("view scope survives clearing reader filters, exporting, and restoring a saved view", async ({ page }) => {
  const { filters: scope, ...preset } = disabled;
  const scopeLabel = "Disabled accounts under review";
  await open(page, definition({ selection: "multiple", reporting: { selectionControls: true }, quickFilters: [stale], viewPresets: [
    { ...preset, scope, scopeLabel },
    { id: "enabled", label: "Enabled accounts", scope: [{ ...scope[0], values: ["yes"] }] },
    { id: "all", label: "All accounts" }
  ] }));
  const button = page.getByRole("button", { name: "View scope: " + scopeLabel, exact: true });
  const chips = page.locator(".cx-grid-chip");
  const counts = page.locator(".cx-grid-query-summary");
  const query = () => page.evaluate(code => eval(code).getQuery(), api);
  const addReaderFilter = () => page.evaluate(code => eval(code).setQuery({
    filters: [{ column: "age", operator: "gt", values: [90] }]
  }), api);

  expect(await page.evaluate(() => [CanopyX.labels.presetScope, CanopyX.labels.presetScopeNamed])).toEqual(["View scope", "View scope: {label}"]);
  await expect(counts).toContainText("20 of 20 rows");
  await expect(page.getByRole("button", { name: "Stale passwords (9)", exact: true })).toBeVisible();
  await expect(chips).toHaveCount(0);
  await button.focus();
  await expect(page.getByRole("dialog", { name: "View scope: " + scopeLabel })).toContainText("Enabled = no");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await addReaderFilter();
  await expect(counts).toContainText("9 of 20 rows");
  await expect(chips).toHaveCount(1);
  const selectedIds = await page.evaluate(async code => {
    const grid = eval(code), ids = [];
    grid.selectAllMatching();
    for await (const row of grid.prepareExport({ scope: "selected" }).rows()) ids.push(row.id);
    return ids;
  }, api);
  expect(selectedIds.sort()).toEqual(rows.filter(row => row.cells.enabled === "no" && row.cells.age > 90).map(row => row.id));
  const allIds = await page.evaluate(async code => {
    const ids = [];
    for await (const row of eval(code).prepareExport({ scope: "all" }).rows()) ids.push(row.id);
    return ids;
  }, api);
  expect(allIds.sort()).toEqual(rows.filter(row => row.cells.enabled === "no").map(row => row.id));
  await page.getByRole("button", { name: /^Clear all/ }).click();
  await expect(counts).toContainText("20 of 20 rows");
  await expect(chips).toHaveCount(0);
  await addReaderFilter();
  await openGridControl(page, "filters");
  await page.getByRole("button", { name: "Clear all filters", exact: true }).click();
  await expect(counts).toContainText("20 of 20 rows");
  await page.keyboard.press("Escape");
  const saved = await page.evaluate(code => eval(code).getState(), api);
  expect(saved.viewPreset).toBe("disabled");
  expect(saved.query.filters).toEqual([]);
  await page.evaluate(code => eval(code).applyViewPreset("enabled"), api);
  await expect(page.getByRole("button", { name: "View scope", exact: true })).toBeVisible();
  await expect(counts).toContainText("40 of 40 rows");
  await expect(page.getByRole("button", { name: "Stale passwords (20)", exact: true })).toBeVisible();
  await page.evaluate(code => eval(code).applyViewPreset("all"), api);
  await expect(counts).toBeHidden();
  expect(await matched(page)).toBe(60);
  await page.evaluate(({ code, saved }) => eval(code).setState(saved), { code: api, saved });
  await expect(counts).toContainText("20 of 20 rows");
  expect((await query()).filters).toEqual([]);
});

test("switching scope retires an open values list and keeps the new scope during selection callbacks", async ({ page }) => {
  const scope = disabled.filters;
  await open(page, definition({ viewPresets: [
    { id: disabled.id, label: disabled.label, default: true, scope },
    { id: "enabled", label: "Enabled accounts", scope: [{ ...scope[0], values: ["yes"] }] }
  ] }));
  const openValues = async () => {
    await page.locator('[data-cx-column-menu="enabled"]').click();
    await page.getByRole("menuitem", { name: "Filter…", exact: true }).click();
  };
  await openValues();
  const menu = page.locator(".cx-column-filter"), values = menu.locator(".cx-facet-value");
  await expect(values).toHaveText(["no"]);
  const accepted = await page.evaluate(async code => {
    const grid = eval(code);
    grid.setSelection(["u00"]);
    let update; const searches = [];
    grid.element.addEventListener("canopyx:query", event => searches.push(event.detail.query.search));
    grid.element.addEventListener("canopyx:select", () => { update = grid.setQuery({ search: "User 1" }); }, { once: true });
    try { await grid.applyViewPreset("enabled"); }
    catch (error) { if (error.name !== "AbortError") throw error; }
    await update;
    return { preset: grid.getState().viewPreset, searches };
  }, api);
  expect(accepted).toEqual({ preset: "enabled", searches: ["", "User 1"] });
  await expect(menu).toBeHidden();
  await expect(page.locator(".cx-grid-query-summary")).toContainText("8 of 40 rows");
  await openValues();
  await expect(values).toHaveText(["yes"]);
});

test("live scoped rows keep their order and refresh membership and counts", async ({ page }) => {
  const { filters: scope, ...preset } = disabled;
  await open(page, definition({ live: { stableOrder: true }, selection: "multiple", viewPresets: [{ ...preset, scope, search: "Monitor" }],
    rows: [
      { id: "alpha", cells: { name: "Monitor A", age: 30, enabled: "no" } },
      { id: "beta", cells: { name: "Monitor B", age: 20, enabled: "no" } },
      { id: "gamma", cells: { name: "Service C", age: 10, enabled: "no" } }
    ] }));
  const visible = page.locator(".cx-row[data-cx-id]"), summary = page.locator(".cx-grid-query-summary");
  await expect(visible).toHaveCount(2);
  await expect(summary).toContainText("2 of 3 rows");
  await page.evaluate(code => eval(code).updateRows([{ id: "alpha", cells: { age: 15 } }]), api);
  expect(await visible.evaluateAll(items => items.map(row => row.dataset.cxId))).toEqual(["alpha", "beta"]);
  await page.getByRole("button", { name: "Re-sort" }).click();
  await expect(visible.first()).toHaveAttribute("data-cx-id", "beta");
  const selection = await page.evaluate(async code => {
    const grid = eval(code);
    grid.setSelection(["alpha", "gamma"]);
    const saved = grid.getState();
    await grid.updateRows([{ id: "alpha", cells: { enabled: "yes" } }]);
    const live = grid.getSelection();
    await grid.setState(saved);
    return { live, restored: grid.getSelection() };
  }, api);
  await expect(summary).toContainText("1 of 2 rows");
  await expect(visible).toHaveCount(1);
  expect(selection).toEqual({ live: ["gamma"], restored: ["gamma"] });
});

test("a new reference time retires a selection outside the relative view scope", async ({ page }) => {
  await open(page, definition({
    referenceTime: "2026-01-02T12:00:00Z",
    columns: [{ id: "seen", title: "Seen", kind: "datetime" }],
    rows: [
      { id: "old", cells: { seen: "2026-01-01T12:00:00Z" } },
      { id: "recent", cells: { seen: "2026-01-04T12:00:00Z" } }
    ],
    viewPresets: [{ id: "recent", label: "Recent accounts", default: true,
      scope: [{ column: "seen", operator: "withinLast", values: [2] }] }]
  }));
  const visible = page.locator(".cx-row[data-cx-id]");
  await expect(visible.first()).toHaveAttribute("data-cx-id", "old");
  const result = await page.evaluate(async code => {
    const grid = eval(code), revision = grid.getQuery().revision;
    grid.setSelection(["old"]);
    await grid.setQuery({ referenceTime: "2026-01-05T12:00:00Z" });
    return { sameRevision: revision === grid.getQuery().revision, selection: grid.getSelection() };
  }, api);
  expect(result).toEqual({ sameRevision: true, selection: [] });
  await expect(visible.first()).toHaveAttribute("data-cx-id", "recent");
});

test("hosted live scope keeps a pending sort and accepts new membership on refresh", async ({ page }) => {
  const { filters: scope, ...preset } = disabled;
  await serveGrid(page, { view: definition({ live: true, rows: undefined, selection: "multiple", source: { kind: "host" },
    viewPresets: [{ ...preset, scope, search: "Monitor" },
      { id: "enabled", label: "Enabled accounts", scope: [{ ...scope[0], values: ["yes"] }] }] }), script: `
      window.revision = "r1";
      window.records = [
        { id: "alpha", cells: { name: "Monitor A", age: 30, enabled: "no" } },
        { id: "beta", cells: { name: "Monitor B", age: 20, enabled: "no" } },
        { id: "gamma", cells: { name: "Service C", age: 10, enabled: "no" } }
      ];
      CanopyX.configure("users", { source: {
        query(query) {
          if (query.search === "unavailable") throw new Error("Source unavailable");
          const matches = records.filter(row => row.cells.name.includes(query.search) &&
            query.filters.every(filter => row.cells[filter.column] === filter.values[0]));
          if (query.sort.length) matches.sort((a, b) => b.cells.age - a.cells.age);
          return { protocol: "canopyx/2", type: "gridPage", view: query.view, revision, offset: query.offset,
            total: records.length, matched: matches.length, items: matches.slice(query.offset, query.offset + query.limit) };
        }
      } });
    ` });
  const visible = page.locator(".cx-row[data-cx-id]"), summary = page.locator(".cx-grid-query-summary");
  await expect(summary).toContainText("2 of 3 rows");
  await page.evaluate(async code => {
    window.records[0].cells.age = 15; window.revision = "r2";
    await eval(code).refreshRows();
  }, api);
  await expect(visible.first()).toHaveAttribute("data-cx-id", "alpha");
  await page.getByRole("button", { name: "Re-sort" }).click();
  await expect(visible.first()).toHaveAttribute("data-cx-id", "beta");
  const selected = await page.evaluate(async code => {
    const grid = eval(code);
    grid.setSelection(["alpha", "gamma"]);
    window.records[0].cells.enabled = "yes"; window.revision = "r3";
    await grid.refreshRows();
    const exported = [];
    for await (const row of grid.prepareExport({ scope: "selected" }).rows()) exported.push(row.id);
    return { selection: grid.getSelection(), exported };
  }, api);
  await expect(visible).toHaveCount(1);
  await expect(summary).toContainText("1 of 2 rows");
  expect(selected).toEqual({ selection: ["gamma"], exported: ["gamma"] });
  const pending = await page.evaluate(async code => {
    const grid = eval(code);
    window.records.push({ id: "delta", cells: { name: "Monitor D", age: 10, enabled: "no" } }); window.revision = "r4";
    await grid.refreshRows();
    window.records[3].cells.age = 100; window.revision = "r5";
    await grid.refreshRows();
    const orderChanged = grid.getLiveState().orderChanged;
    let update;
    grid.element.addEventListener("canopyx:select", () => { update = grid.setQuery({ search: "unavailable" }).catch(error => error.message); }, { once: true });
    try { await grid.applyViewPreset("enabled"); }
    catch (error) { if (error.name !== "AbortError") throw error; }
    const error = await update;
    await grid.resort();
    return { orderChanged, error, preset: grid.getState().viewPreset };
  }, api);
  expect(pending).toEqual({ orderChanged: true, error: "Source unavailable", preset: "enabled" });
  await expect(visible).toHaveCount(1);
  await expect(visible.first()).toHaveAttribute("data-cx-id", "alpha");
  await expect(summary).toContainText("1 of 1 rows");
});

test("declared filters and counts share null and UTC window semantics", async ({ page }) => {
  const amounts = [
    ["ALPHA", "2026-12-08T21:59:59.999Z"], ["Beta", "2026-12-08T17:00:00-05:00"],
    ["AlphaDelta", "2026-12-09T22:00:00Z"], ["Gamma", "2026-12-09T22:00:00.001Z"],
    ["", "2026-12-10T22:00:00Z"], ["Other", "2026-12-10T22:00:00.001Z"], [null, null]
  ];
  const rules = [
    ["name", "notIn", ["alpha", "BETA"], 4], ["name", "notContains", ["ALPHA"], 4], ["name", "endsWith", ["TA"], 2],
    ["seen", "olderThan", [1], 1], ["seen", "withinLast", [1], 2], ["seen", "withinNext", [1], 3]
  ];
  await open(page, definition({
    referenceTime: "2026-12-10T00:00:00+02:00",
    columns: [{ id: "name", title: "Name", kind: "text" }, { id: "seen", title: "Seen", kind: "datetime" }],
    rows: amounts.map(([name, seen], index) => ({ id: String(index), cells: { name, seen } })),
    quickFilters: rules.map(([column, operator, values]) => ({ id: operator, label: operator, filter: { column, operator, values }, showCount: true }))
  }));
  for (const [, operator, , count] of rules) {
    const chip = page.getByRole("button", { name: operator + " (" + count + ")", exact: true });
    await chip.click();
    await expect.poll(() => matched(page)).toBe(count);
    await chip.click();
    await expect.poll(() => matched(page)).toBe(amounts.length);
  }
  for (const time of [null, { value: "2026-12-10T00:00:00+02:00" }, "2026-02-30T00:00:00Z"])
    await expect(page.evaluate(({ code, time }) => eval(code).setQuery({ referenceTime: time }), { code: api, time })).rejects.toThrow(/reference time/);
  await page.evaluate(code => eval(code).setQuery({ referenceTime: "2026-12-14T00:00:00+02:00",
    filters: [{ column: "seen", operator: "withinLast", values: [1] }] }), api);
  await expect(page.getByRole("button", { name: "withinLast (0)", exact: true })).toBeVisible();
  expect(await matched(page)).toBe(0);
  await openGridControl(page, "filters");
  await page.locator(".cx-condition-column select").selectOption("name");
  await expect(page.locator(".cx-condition-operator select")).toHaveValue("eq");
});

test("reloading a live relative-date view captures a fresh reference instant", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-10T12:00:00Z"));
  const filter = { column: "seen", operator: "withinLast", values: [1] };
  await open(page, definition({
    columns: [{ id: "seen", title: "Seen", kind: "datetime" }, { id: "name", title: "Name", kind: "text" }],
    rows: [{ id: "one", cells: { seen: "2026-12-10T00:00:00Z", name: "First" } }],
    facets: { columns: ["name"] }, rangeSelection: true,
    viewPresets: [{ id: "recent", label: "Recent", filters: [filter], default: true }],
    quickFilters: [{ id: "recent", label: "Recent", filter, showCount: true }]
  }));
  expect(await matched(page)).toBe(1);
  const chip = page.locator(".cx-grid-quick button");
  const facet = page.getByRole("checkbox", { name: /^First,/ });
  await expect(chip).toHaveText("Recent (1)");
  await expect(facet).toBeVisible();
  await page.evaluate(code => eval(code).setCellRanges([{ startRow: 0, startColumn: "name" }]), api);
  expect(await page.evaluate(code => eval(code).getCellRanges().length, api)).toBe(1);
  expect(await page.evaluate(code => eval(code).getQuery().referenceTime, api)).toBe("2026-12-10T12:00:00.000Z");
  await page.clock.setFixedTime(new Date("2026-12-12T12:00:00Z"));
  await openGridControl(page, "filters");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  expect(await matched(page)).toBe(1);
  expect(await page.evaluate(code => eval(code).getQuery().referenceTime, api)).toBe("2026-12-10T12:00:00.000Z");
  await page.evaluate(code => eval(code).reload(), api);
  expect(await matched(page)).toBe(0);
  await expect(chip).toHaveText("Recent (0)");
  await expect(facet).toHaveCount(0);
  expect(await page.evaluate(code => eval(code).getCellRanges(), api)).toEqual([]);
  expect(await page.evaluate(code => eval(code).getQuery().referenceTime, api)).toBe("2026-12-12T12:00:00.000Z");
});

for (const defaultPreset of [false, true]) test(`opening and resetting declared views refresh their clock with ${defaultPreset ? "a default preset" : "an initial query"}`, async ({ page }) => {
  const filter = { column: "seen", operator: "withinLast", values: [1] };
  await page.clock.setFixedTime(new Date("2026-12-10T12:00:00Z"));
  await open(page, definition({
    columns: [{ id: "seen", title: "Seen", kind: "datetime" }],
    rows: [{ id: "one", cells: { seen: "2026-12-10T00:00:00Z" } }, { id: "two", cells: { seen: "2026-12-12T00:00:00Z" } }],
    ...(defaultPreset ? {} : { query: { filters: [filter] } }),
    viewPresets: [
      { id: "recent", label: "Recent", filters: [filter], exportFileName: "Recent devices", default: defaultPreset },
      { id: "review", label: "Review", filters: [filter] }
    ]
  }));
  expect(await matched(page)).toBe(1);
  await page.clock.setFixedTime(new Date("2026-12-12T12:00:00Z"));
  await page.evaluate(code => eval(code).applyViewPreset("review"), api);
  await expect(page.locator(".cx-row[data-cx-id]")).toHaveAttribute("data-cx-id", "two");
  await page.clock.setFixedTime(new Date("2026-12-14T12:00:00Z"));
  await page.evaluate(code => eval(code).resetView(), api);
  expect(await matched(page)).toBe(0);
  if (defaultPreset)
    expect(await page.evaluate(code => eval(code).prepareExport({ scope: "all" }).request.fileName, api)).toBe("Recent devices");
});

test("Reset restores the declared query clock", async ({ page }) => {
  const referenceTime = "2026-12-10T12:00:00.000Z";
  const filters = [{ column: "seen", operator: "withinLast", values: [1] }];
  await page.clock.setFixedTime(new Date("2026-12-12T12:00:00Z"));
  await open(page, definition({
    columns: [{ id: "seen", title: "Seen", kind: "datetime" }],
    rows: [{ id: "one", cells: { seen: "2026-12-10T00:00:00Z" } }],
    query: { referenceTime, filters }
  }));
  expect(await matched(page)).toBe(1);
  await page.evaluate(({ code, filters }) => eval(code).setQuery({ filters }), { code: api, filters });
  expect(await matched(page)).toBe(0);
  await page.evaluate(code => eval(code).resetView(), api);
  expect(await page.evaluate(code => eval(code).getQuery().referenceTime, api)).toBe(referenceTime);
  expect(await matched(page)).toBe(1);
});

test("the default declared view opens the grid, the Views menu lists it, and Reset view returns to it", async ({ page }) => {
  await open(page, definition({ stateKey: "presets", viewPresets: [disabled, { id: "everyone", label: "Everyone", search: "User 1" }],
    rowActions: { actions: [{ id: "open", label: "Open account" }] } }));
  expect(await matched(page)).toBe(20);
  expect(await visibleHeaders(page)).toEqual(expect.arrayContaining(["Name", "Password age"]));
  expect(await visibleHeaders(page)).not.toContain("Enabled");
  expect(await page.evaluate(code => eval(code).getViewPresets(), api)).toEqual([
    { id: "disabled", label: "Disabled accounts", default: true }, { id: "everyone", label: "Everyone", default: false }]);

  await expect(page.getByRole("button", { name: "Open account" }).first()).toBeVisible();
  await openGridControl(page, "views");
  const choice = page.locator(".cx-grid-views select");
  expect(await choice.locator("optgroup").first().getAttribute("label")).toBe("Suggested views");
  expect(await choice.locator("optgroup").first().locator("option").allTextContents()).toEqual(["Disabled accounts", "Everyone"]);
  await expect(choice.locator("option:checked")).toHaveText("Disabled accounts");
  await choice.selectOption({ label: "Everyone" });
  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Apply" }).click();
  await expect.poll(() => matched(page)).toBe(11);
  expect(await visibleHeaders(page)).toContain("Enabled");

  // A declared view can't be removed; the reader's own copy can.
  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Remove view" }).click();
  await expect(page.locator(".cx-grid-views .cx-grid-control-error")).toHaveText("This view comes with the grid. Save it under a new name to change it.");
  await page.locator(".cx-grid-views input[type=text]").fill("Mine");
  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Save view" }).click();
  await expect(choice.locator("optgroup").nth(1)).toHaveAttribute("label", "My views");
  expect(await choice.locator("optgroup").nth(1).locator("option").allTextContents()).toEqual(["Mine"]);

  await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: "Reset view" }).click();
  await expect.poll(() => matched(page)).toBe(20);
  expect(await visibleHeaders(page)).not.toContain("Enabled");
  await expect(choice.locator("option:checked")).toHaveText("Disabled accounts");
  await page.evaluate(code => eval(code).applyViewPreset("everyone"), api);
  await expect(choice.locator("option:checked")).toHaveText("Everyone");
});

test("quick filter chips toggle their predicate, combine with the reader's filters and show counts", async ({ page }) => {
  await open(page, definition({ quickFilters: [stale, off] }));
  const chips = page.locator(".cx-grid-quick button");
  await expect(chips).toHaveText(["Stale passwords (29)", "Disabled (20)"]);
  await expect(page.locator(".cx-grid-quick")).toHaveAttribute("role", "group");
  await expect(chips.first()).toHaveAttribute("aria-pressed", "false");

  await chips.first().click();
  await expect(chips.first()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => matched(page)).toBe(29);
  await chips.nth(1).click();
  await expect.poll(() => matched(page)).toBe(9);
  expect(await page.evaluate(code => eval(code).getQuickFilters().map(item => [item.id, item.active, item.count]), api)).toEqual([["stale", true, 29], ["off", true, 20]]);

  // A chip follows the query, whoever changed it: the query summary's chip removes the predicate and turns it off.
  await page.evaluate(code => eval(code).setQuery({ ...eval(code).getQuery(), filters: [{ column: "enabled", operator: "eq", values: ["no"] }], offset: 0 }), api);
  await expect(chips.first()).toHaveAttribute("aria-pressed", "false");
  await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "true");
  await chips.nth(1).press("Enter");
  await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => matched(page)).toBe(60);
});

test("a column that exports its display text writes it while the other columns keep raw values", async ({ page }) => {
  const view = definition();
  view.columns[1].export = "text";
  view.columns[1].valueLabels = { yes: "Enabled", no: "Disabled" };
  view.columns[2].format = { prefix: "$", minimumFractionDigits: 2 };
  view.columns[3].export = "text";
  view.columns[3].format = { minimumFractionDigits: 1, suffix: " %" };
  view.rows = rows.map(row => ({ ...row, cells: { ...row.cells, score: row.cells.score.value } }));
  await open(page, view);
  const csv = await page.evaluate(code => eval(code).toCsv({ scope: "filtered", values: "raw", columns: ["name", "enabled", "age", "score"] }), api);
  const lines = csv.trim().split(/\r?\n/);
  expect(lines[0]).toBe("Name,Enabled,Password age,Score");
  expect(lines[2]).toBe("User 1,Enabled,3,90.1 %");
  const request = await page.evaluate(code => JSON.parse(JSON.stringify(eval(code).prepareExport({ scope: "filtered", values: "raw" }).request.columns)), api);
  expect(request.find(column => column.id === "score")).toEqual({ id: "score", title: "Score", kind: "text", export: "text" });
  expect(request.find(column => column.id === "age").kind).toBe("number");
});

test("a second grid mounts after the first grid loads declared views", async ({ page }) => {
  await open(page, definition({ viewPresets: [disabled] }));
  const result = await page.evaluate(async view => {
    const host = document.body.appendChild(document.createElement("div"));
    const grid = CanopyX.createDataGrid(host, { view: { ...view, id: "users2" } });
    await grid.ready;
    return { filters: grid.getQuery().filters, views: [...host.querySelectorAll(".cx-grid-views optgroup option")].map(option => option.textContent) };
  }, definition({ viewPresets: [disabled] }));
  expect(result).toEqual({ filters: disabled.filters, views: [disabled.label] });
});

function hostedPresetPage(view, failures) {
  return viewPage(view).replace("</body>", `<script>
    window.presetQueries = [];
    const rows = ${JSON.stringify(rows)};
    CanopyX.configure("users", { searchDelayMs: 0, source: { async query(query) {
      window.presetQueries.push(query);
      if (window.presetQueries.length <= ${failures}) throw new Error("Source unavailable");
      const matched = query.filters.length ? rows.filter(row => row.cells.enabled === "no") : rows;
      return { protocol: "canopyx/2", type: "gridPage", view: "users", revision: "hosted", offset: query.offset,
        total: rows.length, matched: matched.length, items: matched.slice(query.offset, query.offset + query.limit) };
    } } });
    </script></body>`);
}

test("Search and Reset keep the source unqueried when the default declared view fails to load", async ({ page }) => {
  const view = definition({ source: { kind: "host" }, rows: undefined, viewPresets: [disabled] });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("http://canopyx.test/canopyx-presets.css", route =>
    route.fulfill({ path: path.join(repo, "CanopyX.Html/Assets/canopyx-presets.css") }));
  await page.route("http://canopyx.test/canopyx-presets.js", async route => { await gate; await route.abort(); });
  await page.route("http://canopyx.test/presets", route => route.fulfill({ contentType: "text/html", body: hostedPresetPage(view, 0) }));
  await page.goto("http://canopyx.test/presets", { waitUntil: "domcontentloaded" });
  const search = page.getByRole("searchbox");
  try {
    await search.fill("User");
    await search.press("Enter");
    await openGridControl(page, "views");
    await page.getByRole("button", { name: "Reset view" }).click();
    expect(await page.evaluate(() => window.presetQueries)).toEqual([]);
  } finally { release(); }
  const result = await page.evaluate(async code => {
    const grid = eval(code);
    return { rejected: await grid.ready.then(() => false, () => true), query: grid.getQuery() };
  }, api);
  expect(result).toEqual({ rejected: true, query: null });
  await search.press("Enter");
  await openGridControl(page, "views");
  await page.getByRole("button", { name: "Reset view" }).click();
  expect(await page.evaluate(() => window.presetQueries)).toEqual([]);
});

test("Retry restores the preset layout and controls after the first hosted query fails", async ({ page }) => {
  const view = definition({ source: { kind: "host" }, rows: undefined, viewPresets: [disabled],
    quickFilters: [{ ...off, count: 20 }] });
  const assets = path.join(repo, "CanopyX.Html/Assets");
  await page.route("http://canopyx.test/canopyx-presets.*", route => route.fulfill({ path: path.join(assets, path.basename(new URL(route.request().url()).pathname)) }));
  await page.route("http://canopyx.test/presets", route => route.fulfill({ contentType: "text/html", body: hostedPresetPage(view, 1) }));
  await page.goto("http://canopyx.test/presets", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: "Disabled (20)" })).toHaveAttribute("aria-pressed", "true");
  expect(await visibleHeaders(page)).not.toContain("Enabled");
  await openGridControl(page, "views");
  await expect(page.locator(".cx-grid-views option:checked")).toHaveText(disabled.label);
  expect(await page.evaluate(() => window.presetQueries.map(query => query.filters))).toEqual([disabled.filters, disabled.filters]);
  await page.evaluate(code => eval(code).setQuickFilter("off", false), api);
  expect(await matched(page)).toBe(60);
});

test("quick-filter counts wait for compact rows and use bucket and plugin predicates", async ({ page }) => {
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    CanopyX.use({ name: "age-multiple", filterOperators: { multipleOf: (value, [divisor]) => value !== null && value % divisor === 0 } });
  }));
  const quickFilters = [
    { id: "bucket", label: "Age 10–19", showCount: true, filter: { column: "age", operator: "eq", values: [1], bucket: { kind: "width", width: 10 } } },
    { id: "plugin", label: "Multiple of five", showCount: true, filter: { column: "age", operator: "multipleOf", values: [5] } }
  ];
  const view = definition({ rows: undefined, pageSize: 1, rowData: { version: 1, columns: ["name", "age"], count: 3, ordered: true, base: "/data/", chunks: 2 }, quickFilters });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(/http:\/\/canopyx.test\/data\/rows\/[01]\.js$/, async route => {
    const second = route.request().url().endsWith("/1.js");
    if (second) await gate;
    const chunk = second ? [["b", "Second", 10], ["c", "Third", 15]] : [["a", "First", 3]];
    await route.fulfill({ contentType: "text/javascript",
      body: '(self.CanopyXSidecar=self.CanopyXSidecar||[]).push(["users","rows/' + (second ? 1 : 0) + '",' + JSON.stringify(chunk) + "]);" });
  });
  const chips = page.locator(".cx-grid-quick button");
  try {
    await open(page, view);
    await expect(chips).toHaveText(["Age 10–19", "Multiple of five"]);
  } finally { release(); }
  await expect(chips).toHaveText(["Age 10–19 (2)", "Multiple of five (2)"]);
  await chips.first().click();
  await expect.poll(() => matched(page)).toBe(2);
});

test("reporting grids keep declared views out of rename and default, and capture a display-text column as text", async ({ page }) => {
  const view = definition({ reporting: { viewStorage: "local" }, stateKey: "report-presets", viewPresets: [disabled] });
  view.columns[3].export = "text";
  view.columns[3].format = { minimumFractionDigits: 1, suffix: " %" };
  view.rows = rows.map(row => ({ ...row, cells: { ...row.cells, score: row.cells.score.value } }));
  await open(page, view);
  await openGridControl(page, "views");
  const choice = page.locator(".cx-grid-views select");
  await choice.selectOption({ label: "Disabled accounts" });
  for (const name of ["Rename view", "Make default"]) {
    await page.locator(".cx-grid-views .cx-grid-panel button", { hasText: name }).click();
    await expect(page.locator(".cx-grid-views .cx-grid-control-error")).toHaveText("This view comes with the grid. Save it under a new name to change it.");
  }
  const name = page.locator(".cx-grid-views input[type=text]");
  await expect(name).toHaveValue("");
  await name.fill("Mine");
  await page.getByRole("button", { name: "Save view" }).click();
  await choice.selectOption({ label: "Disabled accounts" });
  await choice.selectOption({ label: "Mine" });
  await expect(name).toHaveValue("Mine");
  await page.getByRole("button", { name: "Reset view" }).click();
  await expect(choice.locator("option:checked")).toHaveText(disabled.label);
  await expect(name).toHaveValue("");
  const capture = await page.evaluate(async code => {
    const exported = eval(code).prepareExport({ scope: "filtered", values: "raw", columns: ["name", "score"] }), rows = [];
    for await (const row of exported.rows()) rows.push(row);
    return { column: exported.request.columns.find(column => column.id === "score"), cell: rows[0].cells.score };
  }, api);
  expect(capture.column).toMatchObject({ id: "score", kind: "text", export: "text" });
  expect(capture.column.format).toBeUndefined();
  expect(capture.cell).toMatchObject({ value: capture.cell.text });
  expect(capture.cell.text).toMatch(/ %$/);
});

for (const reporting of [false, true]) {
  test(`a ${reporting ? "reporting" : "plain"} grid keeps the reader's named time zone in declared views and display-text exports`, async ({ page }) => {
    const view = definition({
      timeZoneName: "Europe/Warsaw",
      reporting: reporting ? {} : undefined,
      viewPresets: [{ id: "recent", label: "Recent" }],
      columns: [{ id: "when", title: "When", kind: "datetime", width: 250, export: "text" }],
      rows: [{ id: "one", cells: { when: "2026-01-15T12:00:00Z" } }]
    });
    await open(page, view);
    const result = await page.evaluate(async code => {
      const grid = eval(code);
      grid.setTimeZone("America/New_York");
      await grid.applyViewPreset("recent");
      const zone = grid.getTimeZoneName();
      const exported = grid.prepareExport({ scope: "filtered", values: "raw" });
      grid.setTimeZone("utc");
      for await (const row of exported.rows()) return { zone, cell: row.cells.when };
    }, api);
    expect(result.zone).toBe("America/New_York");
    expect(result.cell).toMatchObject({ value: "2026-01-15 07:00 UTC-5", text: "2026-01-15 07:00 UTC-5" });
  });
}

test("quick filter counts follow the rows of an inline grid that mounts empty and changes later", async ({ page }) => {
  await open(page, definition({ rows: [], live: {}, quickFilters: [stale, off] }));
  const chips = page.locator(".cx-grid-quick button");
  await expect(chips).toHaveText(["Stale passwords (0)", "Disabled (0)"]);
  await page.evaluate(([code, replacement]) => eval(code).setRows(replacement), [api, rows]);
  await expect(chips).toHaveText(["Stale passwords (29)", "Disabled (20)"]);
  await page.evaluate(code => eval(code).applyTransaction({ remove: ["u00", "u03"], update: [{ id: "u59", cells: { name: "User 59", enabled: "no", age: 1, score: 1 } }] }), api);
  await expect(chips).toHaveText(["Stale passwords (28)", "Disabled (19)"]);
});

test("quick filter counts follow saved values and inserted rows in an editable inline grid", async ({ page }) => {
  const view = definition({ rows: [rows[0]], quickFilters: [stale] });
  view.columns[2].editable = true;
  await serveGrid(page, { view, script: `CanopyX.configure("users", { editing: {
    commit: batch => ({ protocol: "canopyx/2", type: "gridCommitResult", view: batch.view,
      rows: batch.rows.map(row => ({ id: row.id, status: "saved" })) })
  } });` });
  const chip = page.locator(".cx-grid-quick button");
  await expect(chip).toHaveText("Stale passwords (0)");
  await page.evaluate(async code => {
    const grid = eval(code);
    await grid.setCellValue("u00", "age", 120);
    await grid.commitChanges();
  }, api);
  await expect(chip).toHaveText("Stale passwords (1)");
  await page.evaluate(code => eval(code).insertRow({ cells: { name: "New user", enabled: "yes", age: 120, score: 0 } }), api);
  await expect(chip).toHaveText("Stale passwords (2)");
  await page.evaluate(code => eval(code).undo(), api);
  await expect(chip).toHaveText("Stale passwords (1)");
});

test("inline inserts and undo recalculate the scope baseline under a reader filter", async ({ page }) => {
  const view = definition({ rows: [rows[0]], viewPresets: [{ ...disabled, filters: [{ column: "name", operator: "contains", values: ["User"] }],
    scope: disabled.filters }] });
  view.columns[2].editable = true;
  await serveGrid(page, { view, script: 'CanopyX.configure("users", { editing: {} });' });
  const summary = page.locator(".cx-grid-query-summary");
  await expect(summary).toContainText("1 of 1 rows");
  await page.evaluate(async code => {
    const grid = eval(code);
    await grid.insertRow({ cells: { name: "Synthetic account", enabled: "no", age: 120, score: 0 } });
    await grid.reload();
  }, api);
  await expect(summary).toContainText("1 of 2 rows");
  const added = await page.evaluate(async code => {
    const ids = [];
    for await (const row of eval(code).prepareExport({ scope: "all" }).rows()) ids.push(row.id);
    return ids;
  }, api);
  expect(added).toEqual(["new-1", "u00"]);
  await page.evaluate(async code => {
    const grid = eval(code);
    await grid.undo();
    await grid.reload();
  }, api);
  await expect(summary).toContainText("1 of 1 rows");
});

test("search match counts and navigation follow the scoped row order", async ({ page }) => {
  const excluded = { ...rows[1], cells: { ...rows[1].cells, name: "Match Match Match" } };
  const included = { ...rows[0], cells: { ...rows[0].cells, name: "Match once" } };
  await open(page, definition({ rows: [excluded, included], searchHighlight: true,
    viewPresets: [{ ...disabled, filters: [], search: "Match", scope: disabled.filters }] }));
  await expect.poll(() => page.evaluate(code => eval(code).getMatches().total, api)).toBe(1);
  await page.getByRole("button", { name: "Next match" }).click();
  await expect(page.locator('.cx-row[data-cx-id="u00"] mark.cx-hit-current')).toHaveText("Match");
});

test("a declared view regroups the grid or shows it ungrouped, and one without grouping keeps the grid's", async ({ page }) => {
  const grouped = definition();
  grouped.columns = grouped.columns.map(column => column.id === "enabled" ? { ...column, sortable: true } : column);
  await open(page, { ...grouped, reporting: { groupBy: [{ column: "enabled", direction: "asc" }], groupable: true }, viewPresets: [
    { id: "flat", label: "Ungrouped", groupBy: [] },
    { id: "by-age", label: "By password age", groupBy: [{ column: "age", direction: "desc" }] },
    { id: "sorted", label: "By name", sort: [{ column: "name", direction: "asc" }] }
  ] });
  const groupBy = () => page.evaluate(code => eval(code).getGroupBy().map(level => level.column), api);
  const apply = id => page.evaluate(([code, id]) => eval(code).applyViewPreset(id), [api, id]);
  expect(await groupBy()).toEqual(["enabled"]);
  await apply("flat");
  expect(await groupBy()).toEqual([]);
  await expect(page.locator(".cx-data-grid [role=row][aria-level]")).toHaveCount(0);
  await apply("by-age");
  expect(await groupBy()).toEqual(["age"]);
  await apply("sorted");
  expect(await groupBy()).toEqual(["enabled"]);
  await expect(page.evaluate(code => eval(code).applyViewPreset("missing"), api)).rejects.toThrow();
});

test("a grid without runtime grouping refuses a declared view that groups", async ({ page }) => {
  const assets = path.join(repo, "CanopyX.Html/Assets");
  await page.route(/http:\/\/canopyx.test\/canopyx-presets\.(js|css)$/, route => route.fulfill({ path: path.join(assets, path.basename(new URL(route.request().url()).pathname)) }));
  await page.route("http://canopyx.test/presets", route => route.fulfill({ contentType: "text/html", body: viewPage(definition({
    viewPresets: [{ id: "by-age", label: "By age", groupBy: [{ column: "age", direction: "asc" }], default: true }] })) }));
  await page.goto("http://canopyx.test/presets", { waitUntil: "domcontentloaded" });
  expect(await page.evaluate(code => eval(code).ready.then(() => "ready", error => error.message), api)).toContain("groups only a grid with runtime grouping");
});
