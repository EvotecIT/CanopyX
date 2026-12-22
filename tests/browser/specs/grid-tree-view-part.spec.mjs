// The grid entry points draw trees with the tree view part (canopyx-tree-view.js): a page of flat grids never loads it, a page
// that carries it creates trees at once, and otherwise createTreeGrid answers with a handle that works before and after it loads.
import { test, expect } from "@playwright/test";
import { readAsset, partFixture } from "./part-fixture-support.mjs";

const treeView = () => ({ protocol: "canopyx/2", type: "view", id: "folders", label: "Folders", rowHeight: 28, pageSize: 100, selection: "multiple",
  columns: [{ id: "name", title: "Name", kind: "text" }, { id: "size", title: "Size", kind: "number", sortable: true }], source: { kind: "inline" },
  roots: [{ id: "docs", label: "Documents", expanded: false, cells: { size: 3 }, children: [{ id: "report", label: "Report", cells: { size: 2 } }] },
    { id: "music", label: "Music", cells: { size: 1 } }] });
const gridView = { protocol: "canopyx/2", type: "grid", id: "flat", label: "Files", rowHeight: 32, pageSize: 50, selection: "none",
  columns: [{ id: "name", title: "Name", kind: "text" }], source: { kind: "inline" }, rows: [{ id: "a", cells: { name: "Atlas" } }] };
const host = (view) => `<div class="cx-host" data-canopyx-host style="height:300px"><script type="application/json" class="cx-config">${JSON.stringify(view)}</script></div>`;

/** Serves a page beside the runtime files. hold delays the part's file until release(); missing answers 404 for it. */
async function open(page, { runtime = "canopyx-grid", body = '<div id="tree" style="height:300px"></div>', inline = [], hold = false, missing = false } = {}) {
  const state = { requests: [], errors: [], missing };
  let release;
  const held = hold ? new Promise(resolve => { release = resolve; }) : Promise.resolve();
  state.release = () => release?.();
  page.on("pageerror", error => state.errors.push(error.message));
  await page.route("https://trees.test/**", async route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Trees</title>
      <link rel="stylesheet" href="${runtime}.css">${inline.length ? partFixture(...inline).payloads : ""}<script>window.seen = [];
      for (const type of ["ready", "error"]) document.addEventListener("canopyx:" + type, event => seen.push([type, String(event.detail?.error?.message ?? "")]), true);</script>
      <script src="${runtime}.js"></script></head><body>${body}</body></html>` });
    if (!/^canopyx[\w-]*\.(js|css)$/.test(name)) return route.fulfill({ status: 404, body: "" });
    if (name === "canopyx-tree-view.js") {
      state.requests.push(name);
      if (state.missing) return route.fulfill({ status: 404, body: "" });
      await held;
    }
    return route.fulfill({ contentType: name.endsWith("css") ? "text/css" : "text/javascript", body: readAsset(name) });
  });
  await page.goto("https://trees.test/");
  return state;
}

for (const runtime of ["canopyx-grid", "canopyx-reporting"]) test(`${runtime}: a flat grid never loads the tree view part`, async ({ page }) => {
  const state = await open(page, { runtime, body: host(gridView) });
  await page.locator("[data-canopyx-host]").evaluate(element => element.canopyx.ready);
  await expect(page.locator(".cx-row", { hasText: "Atlas" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(state.requests).toEqual([]);
  expect(state.errors).toEqual([]);
});

test("a tree declared in the page loads the part and becomes ready", async ({ page }) => {
  const state = await open(page, { body: host(treeView()) });
  await page.locator("[data-canopyx-host]").evaluate(element => element.canopyx.ready);
  await expect(page.getByRole("treegrid", { name: "Folders" })).toBeVisible();
  await expect(page.locator('.cx-row[data-cx-id="docs"]')).toHaveAttribute("aria-expanded", "false");
  expect(state.requests).toHaveLength(1);
  expect(await page.evaluate(() => seen.filter(([type]) => type === "error"))).toEqual([]);
  expect(state.errors).toEqual([]);
});

test("a page that carries the part creates the tree at once, with the same methods as the handle", async ({ page, context }) => {
  const state = await open(page, { inline: ["tree-view", "tree-tools"] });
  const own = await page.evaluate(view => {
    const element = document.getElementById("tree"), api = CanopyX.createTreeGrid(element, { view });
    return { keys: Object.keys(api).sort(), rows: element.querySelectorAll(".cx-row").length > 0 || !!element.querySelector(".cx-grid"), frozen: Object.isFrozen(api) };
  }, treeView());
  expect(own.rows).toBe(true);
  expect(state.requests).toEqual([]);

  const other = await context.newPage();
  await open(other);
  const handle = await other.evaluate(async view => {
    const api = CanopyX.createTreeGrid(document.getElementById("tree"), { view });
    const before = Object.keys(api).sort(), frozen = Object.isFrozen(api);
    await api.ready;
    return { before, frozen };
  }, treeView());
  expect(handle.before).toEqual(own.keys);
  expect(handle.frozen && own.frozen).toBe(true);
});

test("the handle queues calls made before the part is in and stays the tree's API", async ({ page }) => {
  const state = await open(page, { hold: true });
  const early = await page.evaluate(view => {
    const element = document.getElementById("tree"), api = window.api = CanopyX.createTreeGrid(element, { view });
    window.expanded = api.expandPath(["docs", "report"]);
    let tools = "";
    try { api.getSavedViews(); } catch (error) { tools = error.message; }
    return { same: CanopyX.createTreeGrid(element, { view }) === api && element.canopyx === api, view: api.view.id, selected: api.getSelected(), rows: api.visibleRows(),
      state: api.getState(), zone: api.getTimeZone(), layout: api.getLayout().mode, interactions: [api.cancelInteraction(), api.beginEdit("docs", "name"), api.openActions("docs")], mounted: element.hasAttribute("data-canopyx-mounted"), tools };
  }, treeView());
  expect(early).toEqual({ same: true, view: "folders", selected: [], rows: [], state: null, zone: "utc", layout: "fit", interactions: [false, false, false], mounted: true,
    tools: "CanopyX: getSavedViews needs the tree tools part." });
  state.release();
  const late = await page.evaluate(async () => {
    await api.ready; await expanded;
    const element = document.getElementById("tree");
    return { same: element.canopyx === api, selected: api.getSelected().map(node => node.id), views: Array.isArray(api.getSavedViews()) || typeof api.getSavedViews() === "object", state: !!api.getState() };
  });
  expect(late).toEqual({ same: true, selected: ["report"], views: true, state: true });
  await expect(page.locator('.cx-row[data-cx-id="docs"]')).toHaveAttribute("aria-expanded", "true");
  await page.evaluate(() => api.destroy());
  expect(await page.evaluate(() => ({ api: "canopyx" in document.getElementById("tree"), mounted: document.getElementById("tree").hasAttribute("data-canopyx-mounted") })))
    .toEqual({ api: false, mounted: false });
  expect(state.errors).toEqual([]);
});

test("a tree destroyed before the part arrives draws nothing and leaves the host free", async ({ page }) => {
  const state = await open(page, { hold: true });
  await page.evaluate(view => {
    const element = document.getElementById("tree");
    window.first = CanopyX.createTreeGrid(element, { view });
    window.outcome = Promise.all([first.ready, first.setSelection(["docs"])].map(result => result.then(() => "done", error => error.name)));
    first.destroy();
    window.second = CanopyX.createTreeGrid(element, { view });
  }, treeView());
  // The part is still on its way: destroying settles ready and the waiting call without it.
  expect(await page.evaluate(() => outcome)).toEqual(["AbortError", "AbortError"]);
  state.release();
  await page.evaluate(() => second.ready);
  expect(await page.evaluate(() => ({ current: document.getElementById("tree").canopyx === second, trees: document.querySelectorAll("#tree .cx-grid").length })))
    .toEqual({ current: true, trees: 1 });
  expect(await page.evaluate(() => seen.filter(([type]) => type === "error"))).toEqual([]);
  expect(state.errors).toEqual([]);
});

test("a part that does not load rejects ready, reports a named error and can be tried again", async ({ page }) => {
  const state = await open(page, { missing: true });
  const failed = await page.evaluate(async view => {
    const api = window.api = CanopyX.createTreeGrid(document.getElementById("tree"), { view });
    const message = await api.ready.then(() => "", error => error.message);
    return { message, seen };
  }, treeView());
  expect(failed.message).toMatch(/tree view/);
  expect(failed.seen.filter(([type]) => type === "error")).toEqual([["error", failed.message]]);
  state.missing = false;
  await page.evaluate(view => CanopyX.createTreeGrid(document.getElementById("tree"), { view }).ready, treeView());
  await expect(page.getByRole("treegrid", { name: "Folders" })).toBeVisible();
  expect(state.errors).toEqual([]);
});

test("parts that extend trees apply when they load before the tree view part", async ({ page }) => {
  const state = await open(page, { hold: true, body: host({ ...gridView, searchHighlight: true }) + '<div id="tree" style="height:300px"></div>' });
  await page.evaluate(async view => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    await grid.ready;
    await grid.setHighlight(["a"]);
    await grid.setSearchHighlight(true);
    window.api = CanopyX.createTreeGrid(document.getElementById("tree"), { view: { ...view, searchHighlight: true } });
  }, treeView());
  state.release();
  const result = await page.evaluate(async () => {
    await api.ready;
    await api.setSearchHighlight(true);
    await api.setExternalFilter("chart", { field: "name", values: ["Music"] });
    return { enabled: api.getMatches().enabled, filters: api.getExternalFilters().length };
  });
  expect(result).toEqual({ enabled: true, filters: 1 });
  expect(state.errors).toEqual([]);
});

test("a view that cannot be created frees its host for the next tree", async ({ page }) => {
  const state = await open(page);
  const result = await page.evaluate(async view => {
    const element = document.getElementById("tree");
    const bad = CanopyX.createTreeGrid(element, { view: { ...view, protocol: "canopyx/99" } });
    const refused = await bad.ready.then(() => "", error => error.message);
    const free = !("canopyx" in element) && !element.hasAttribute("data-canopyx-mounted");
    const good = CanopyX.createTreeGrid(element, { view });
    bad.destroy();
    await good.ready;
    return { refused: !!refused, free, own: good !== bad && element.canopyx === good, mounted: element.hasAttribute("data-canopyx-mounted"),
      errors: seen.filter(([type]) => type === "error").length };
  }, treeView());
  expect(result).toEqual({ refused: true, free: true, own: true, mounted: true, errors: 1 });
  await expect(page.locator('#tree .cx-row[data-cx-id="docs"]')).toBeVisible();
  expect(state.errors).toEqual([]);
});

for (const [name, view, missing] of [["a part that does not load", treeView(), true], ["an invalid view", { ...treeView(), protocol: "canopyx/99" }, false]])
  test(`a mounted tree shows the mount error for ${name}`, async ({ page }) => {
    await open(page, { body: host(view), missing });
    await expect(page.locator("[data-canopyx-host] > .cx-mount-error")).toHaveCount(1);
    await expect(page.locator("[data-canopyx-host]")).toHaveAttribute("data-cx-error", /./);
    expect(await page.evaluate(() => seen.filter(([type]) => type === "error").length)).toBe(1);
  });

/** Prints and returns what the element holds while the page is on paper, and after it. */
async function print(page, browserName, selector) {
  await page.evaluate(target => {
    const read = () => {
      const outline = document.querySelector(target + " > .cx-outline")?.cloneNode(true);
      // Engines write a style set through the CSSOM at different places among the attributes, so their order is evened out.
      for (const element of outline?.querySelectorAll("*") ?? []) {
        const attributes = [...element.attributes].map(({ name, value }) => [name, value]).sort(([left], [right]) => left < right ? -1 : 1);
        for (const [name] of attributes) element.removeAttribute(name);
        for (const [name, value] of attributes) element.setAttribute(name, value);
      }
      return outline && { html: outline.innerHTML };
    };
    addEventListener("afterprint", () => { window.paper = read(); }, { once: true });
  }, selector);
  if (browserName === "chromium") await page.pdf();
  else {
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => { dispatchEvent(new Event("beforeprint")); dispatchEvent(new Event("afterprint")); });
    await page.emulateMedia({ media: "screen" });
  }
  return page.evaluate(() => window.paper);
}

const printedView = () => {
  const view = treeView();
  view.pageSize = 2;
  view.columns.push({ id: "hidden", title: "Hidden", kind: "text", hidden: true });
  view.roots[0].expanded = true;
  view.roots[0].children.push({ id: "table", label: "Rows", detail: { type: "table", columns: ["Key"], rows: [["Printed detail"]] } }, { id: "third", label: "Next page" });
  view.roots.push({ id: "last", label: "Next root" });
  return view;
};

test("a tree waiting below the fold prints its first rows although its part is not in", async ({ page, context, browserName }) => {
  const below = '<div style="height:4000px"></div>' + host(printedView()).replace("data-canopyx-host", 'data-canopyx-host data-cx-mount="visible"');
  const state = await open(page, { hold: true, body: below });
  await expect(page.locator("[data-canopyx-host]")).not.toHaveAttribute("data-canopyx-mounted");
  const paper = await print(page, browserName, "[data-canopyx-host]");
  // The tree entry point draws the same outline for a tree created while the page prints.
  const other = await context.newPage();
  await open(other, { runtime: "canopyx", body: below });
  const own = await print(other, browserName, "[data-canopyx-host]");
  expect(paper.html).toContain("Printed detail");
  expect(paper.html).not.toMatch(/Next page|Next root|Hidden/);
  expect(paper.html).toBe(own.html);

  state.release();
  await page.locator("[data-canopyx-host]").evaluate(element => element.canopyx.ready);
  await expect(page.locator("[data-canopyx-host] > .cx-outline")).toHaveCount(1);
  await expect(page.locator('.cx-row[data-cx-id="docs"]')).toBeAttached();
  expect(state.errors).toEqual([]);
});

test("a tree whose part is still downloading prints its rows, and prints as the tree once it is in", async ({ page, browserName }) => {
  const state = await open(page, { hold: true });
  await page.evaluate(view => {
    window.api = CanopyX.createTreeGrid(document.getElementById("tree"), { view, renderers: { size: (node, element) => { element.textContent = "drawn " + node.id; return true; } } });
  }, printedView());
  const paper = await print(page, browserName, "#tree");
  expect(paper.html).toContain("drawn docs");
  expect(paper.html).toContain("Documents");
  await expect(page.locator("#tree > .cx-outline")).toBeHidden();
  // A second printout replaces the outline.
  await print(page, browserName, "#tree");
  await expect(page.locator("#tree > .cx-outline")).toHaveCount(1);
  state.release();
  await page.evaluate(() => api.ready);
  await expect(page.locator("#tree > .cx-outline")).toHaveCount(1);
  expect((await print(page, browserName, "#tree")).html).toContain("drawn report");
  await page.evaluate(() => api.destroy());
  await page.evaluate(() => { dispatchEvent(new Event("beforeprint")); dispatchEvent(new Event("afterprint")); });
  await expect(page.locator("#tree .cx-outline-table")).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

test("a tree with details brings its pane when the tree itself loads later", async ({ page }) => {
  const state = await open(page, { hold: true });
  const early = await page.evaluate(view => {
    window.tree = CanopyX.createTreeGrid(document.getElementById("tree"), { view });
    const answers = [];
    for (const call of [() => tree.getDetails(), () => tree.setDetails({ size: 40 })]) try { answers.push(call()); } catch (error) { answers.push(error.message); }
    return answers;
  }, { ...treeView(), selection: "single", details: { size: 40 } });
  expect(early).toEqual(["CanopyX: getDetails needs the tree tools part.", "CanopyX: setDetails needs the tree tools part."]);
  state.release();
  await page.evaluate(() => tree.ready);
  expect(await page.evaluate(() => tree.getDetails())).toEqual({ open: true, size: 40 });
  await page.locator('.cx-row[data-cx-id="music"]').click();
  await expect(page.locator("section.cx-details h4").first()).toHaveText("Music");
  expect(state.errors).toEqual([]);
});
