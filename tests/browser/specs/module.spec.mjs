import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { repo, row, nextFrames } from "./support.mjs";
import { partFixture } from "./part-fixture-support.mjs";

const assets = path.join(repo, "CanopyX.Html/Assets");
const runtime = fs.readFileSync(path.join(assets, "canopyx-module.mjs"), "utf8");
const flowRuntime = fs.readFileSync(path.join(assets, "canopyx-flow-module.mjs"), "utf8");
const uiRuntime = fs.readFileSync(path.join(assets, "canopyx-ui-module.mjs"), "utf8");
const style = fs.readFileSync(path.join(assets, "canopyx-interactive.css"), "utf8");
const parts = partFixture("tree-tools", "ui-menu");
const view = { protocol: "canopyx/2", type: "view", id: "module", label: "Module files", rowHeight: 28,
  pageSize: 100, selection: "multiple", checkboxes: "hierarchical", columns: [{ id: "name", title: "Name", kind: "text", width: 320, editable: true },
    { id: "size", title: "Size", kind: "number", width: 120 }],
  source: { kind: "inline" }, roots: [{ id: "a", label: "Atlas" }, { id: "b", label: "Beacon" }] };

async function serve(page, script, body = '<div id="tree" class="cx-host"></div>', classic = "", inlineClassic = false) {
  await page.route("https://module.test/**", route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/runtime.mjs" || pathname === "/other/runtime.mjs") return route.fulfill({ contentType: "text/javascript", body: runtime });
    if (pathname === "/flow/runtime.mjs") return route.fulfill({ contentType: "text/javascript", body: flowRuntime });
    if (pathname === "/ui/runtime.mjs") return route.fulfill({ contentType: "text/javascript", body: uiRuntime });
    if (pathname === "/classic.js") return route.fulfill({ contentType: "text/javascript", body: classic });
    // Serve each requested tool and shared dependency from the shipped manifest.
    const asset = parts.files.get(pathname.replace(/^\/(?:parts\/)?/, ""));
    if (asset) return route.fulfill(asset);
    if (pathname !== "/") return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Module host</title><style>'
      + style + '</style>' + (inlineClassic ? '<script>' + classic.replace(/<\/script/gi, "<\\/script") + '</script>' :
        classic ? '<script src="/classic.js"></script>' : "")
      + '</head><body class="cx-page">' + body + '<script type="module">' + script + '</script></body></html>' });
  });
  await page.goto("https://module.test/");
}

test("module exports mount a complete interactive tree and reuse its host", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await serve(page, `import CanopyX, {createTreeGrid,protocol,labels,setNonce} from '/runtime.mjs';
    window.api=createTreeGrid(document.getElementById('tree'),{view:${JSON.stringify(view)},
      renderers:{name(node,element,context){window.rendererColumn=context.column;return false}},
      onEdit(proposal,context){window.editContext={query:context.query,revision:context.revision};return true}});
    await api.ready;
    window.moduleState={same:api===CanopyX.createTreeGrid(api.element,{view:api.view}),global:CanopyX===window.CanopyX,protocol,save:labels.saveEdit,nonce:setNonce===CanopyX.setNonce};`);
  await expect.poll(() => page.evaluate(() => window.moduleState)).toEqual({ same: true, global: true, protocol: "canopyx/2", save: "Save", nonce: true });
  await row(page, "a").press("Space");
  expect(await page.evaluate(() => api.getCheckState("a"))).toBe(true);
  await row(page, "a").press("Alt+Enter");
  await expect(page.getByRole("dialog", { name: "Edit Name" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(row(page, "a")).toBeFocused();
  expect(await page.evaluate(() => window.rendererColumn)).toBe("name");
  expect(await page.evaluate(() => { api.toOutline(); return window.rendererColumn; })).toBe("name");
  expect(await page.evaluate(() => api.requestEdit("a", "name", "Updated"))).toBe(true);
  expect(await page.evaluate(() => window.editContext)).toEqual({ query: null, revision: null });
  expect(errors).toEqual([]);
});

test("module hosts configure automatic fragments before the document mount", async ({ page }) => {
  const body = `<div class="cx-host" data-canopyx-host><script type="application/json" class="cx-config">${JSON.stringify(view)}</script></div>`;
  await serve(page, `import CanopyX from '/runtime.mjs'; CanopyX.configure('module',{labels:{columns:'Choose fields'}});`, body);
  await page.waitForSelector("[data-cx-ready]");
  await expect(page.getByText("Choose fields", { exact: true })).toBeVisible();
  await expect(page.getByRole("treegrid", { name: "Module files" })).toBeVisible();
});

// In a new tab Firefox sometimes reports the parse time of its initial blank page until this document's own DOMContentLoaded.
const staleTiming = () => {
  const entries = performance.getEntriesByType.bind(performance);
  let parsed = false;
  document.addEventListener("DOMContentLoaded", () => { parsed = true; }, { capture: true, once: true });
  performance.getEntriesByType = type => type === "navigation" && !parsed ? [{ domContentLoadedEventStart: 1, domInteractive: 47 }] : entries(type);
};
for (const [name, runtimePath, id, config] of [["tree", "/runtime.mjs", "module", view],
  ["flow", "/flow/runtime.mjs", "ask", { kind: "flow", version: 1, id: "ask", title: "Ask", steps: [{ id: "review", type: "review" }] }]])
  test(`a ${name} module waits for the host's configure when the browser still reports an earlier page's parse time`, async ({ page }) => {
    const body = `<div class="cx-host" data-canopyx-host><script type="application/json" class="cx-config">${JSON.stringify(config)}</script></div>`;
    await page.addInitScript(staleTiming);
    await serve(page, `import CanopyX from '${runtimePath}'; const host = document.querySelector('[data-canopyx-host]');
      window.early = host.matches('[data-canopyx-mounted]'); CanopyX.configure('${id}', { labels: { columns: 'Choose fields' } }); window.configured = true;`, body);
    await expect(page.locator("[data-canopyx-mounted]")).toHaveCount(1);
    expect(await page.evaluate(() => [window.early, window.configured])).toEqual([false, true]);
    if (name === "tree") await expect(page.getByText("Choose fields", { exact: true })).toBeVisible();
  });

test("module reuse retains the complete classic runtime and its existing mounted grid", async ({ page }) => {
  const classic = fs.readFileSync(path.join(assets, "canopyx-interactive.js"), "utf8");
  await serve(page, `const original=CanopyX;
    const first=original.createTreeGrid(document.getElementById('tree'),{view:${JSON.stringify(view)}}); await first.ready;
    const imported=await import('/runtime.mjs');
    window.identity={runtime:imported.default===original,grid:imported.createTreeGrid(first.element,{view:first.view})===first};`, undefined, classic);
  await expect.poll(() => page.evaluate(() => window.identity)).toEqual({ runtime: true, grid: true });
  await nextFrames(page);
  await expect(page.locator(".cx-grid")).toHaveCount(1);
});

test("the module takes over an earlier core script of its build and keeps its grid", async ({ page }) => {
  const classic = fs.readFileSync(path.join(assets, "canopyx.js"), "utf8");
  await serve(page, `const original=CanopyX;
    const first=original.createTreeGrid(document.getElementById('tree'),{view:${JSON.stringify(view)}}); await first.ready;
    const imported=await import('/runtime.mjs');
    window.result={replaced:CanopyX!==original,exported:imported.default===CanopyX,actions:!!CanopyX.labels.actions,grid:CanopyX.createTreeGrid(first.element,{view:first.view})===first};`, undefined, classic);
  await expect.poll(() => page.evaluate(() => window.result)).toEqual({ replaced: true, exported: true, actions: true, grid: true });
  await expect(page.locator(".cx-grid")).toHaveCount(1);
});

test("a module from another build leaves an inline core runtime and its part directory intact", async ({ page }) => {
  const requests = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  const classic = fs.readFileSync(path.join(assets, "canopyx.js"), "utf8").replace(/build:"[0-9a-f]{16}"/, 'build:"0000000000000000"');
  await serve(page, `const original=CanopyX;
    window.CanopyXFilterEditorBase=new URL('/parts/', document.baseURI).href;
    try { await import('/other/runtime.mjs'); window.imported=true; }
    catch(error) { window.failure={message:error.message,same:CanopyX===original}; }
    const api=CanopyX.createTreeGrid(document.getElementById('tree'),{view:${JSON.stringify(view)}});
    await api.ready;`, undefined, classic, true);
  await expect.poll(() => page.evaluate(() => window.failure)).toEqual({ same: true,
    message: "CanopyX: load the interactive runtime or module before the core script." });
  expect(await page.evaluate(() => window.imported)).toBeUndefined();
  await expect(page.getByRole("treegrid", { name: "Module files" })).toBeVisible();
  await expect.poll(() => requests.filter(name => name.endsWith("/canopyx-tree-tools.js"))).toEqual(["/parts/canopyx-tree-tools.js"]);
});

test("the UI module cannot export another build's API even when it includes the UI factories", async ({ page }) => {
  const classic = fs.readFileSync(path.join(assets, "canopyx-interactive.js"), "utf8").replace(/build:"[0-9a-f]{16}"/, 'build:"0000000000000000"');
  await serve(page, `const original=CanopyX;
    try { await import('/ui/runtime.mjs'); window.result={imported:true}; }
    catch(error) { window.result={message:error.message,same:CanopyX===original,hasUi:typeof CanopyX.mountUi==='function'}; }`, undefined, classic);
  await expect.poll(() => page.evaluate(() => window.result)).toEqual({ same: true, hasUi: true,
    message: "CanopyX: load the UI, tree or grid runtime, or this module, before the core script." });
});

test("the module and complete stylesheet retain the interactive asset budget", () => {
  // The interactive budget of the combined roadmap integration (RuntimeAssetTests): 69.5 KiB, plus 640 bytes for
  // right-to-left trees, the loading placeholder rows and the retried part loads of the review changes, and 400 for
  // reading a remote search hit's pages at once and reloading rows whose revision is gone, beside values that keep their order on right-to-left pages. Tooltips that join an automatic one add 160.
  // 64 bytes cover the tree class growing from the base that flat grids keep, which moved the tree out of their entry points.
  // The names of the details pane part and its two methods add 64.
  // Starting many components with one stylesheet search and one theme observer, and column widths that count badges, add 380.
  // The content hashes of the build and its parts compress to a few bytes more or less with every change, so the measure
  // gives each a fixed stand-in of the same length, as SharedTokenAssets.Gzip does.
  const hashes = new Map(), measured = runtime.replace(/\b[0-9a-f]{16}\b/g, hash => {
    if (!hashes.has(hash)) hashes.set(hash, createHash("sha256").update("hash " + hashes.size).digest("hex").slice(0, 16));
    return hashes.get(hash);
  });
  // The appearance styles add 951 bytes, and the parts that follow them 167. Checking that a typed number keeps its digits adds 282.
  // The later paste, print and layout corrections add about 60, which brings the two to 74,339 bytes on Linux x64.
  // Accent fills in forced colours and Safari's select boxes add 329.
  expect(gzipSync(measured).length + gzipSync(style).length).toBeLessThanOrEqual(71168 + 1200 + 64 + 64 + 380 + 960 + 170 + 290 + 64 + 400);
});

test("grid module loads the shipped presenter part for record-only fields", async ({ page }) => {
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message)); page.on('request', request => requests.push(new URL(request.url()).pathname));
  const definition = { protocol: 'canopyx/2', type: 'grid', id: 'record-module', label: 'Record fields', rowHeight: 28, pageSize: 100,
    source: { kind: 'inline' }, selection: 'none', columns: [{ id: 'name', title: 'Name', kind: 'text' }],
    record: { fields: [{ id: 'identifier', title: 'Identifier', kind: 'text', presenter: { kind: 'identifier', mono: true } },
      { id: 'notes', title: 'Notes', kind: 'text', wrap: true, maxLines: 2 }] },
    rows: [{ id: 'one', cells: { name: 'Record one' }, fields: { identifier: 'record-only-id', notes: 'Complete record-only observation with supporting evidence.' } }] };
  await page.route('https://module.test/**', route => {
    const pathname = new URL(route.request().url()).pathname, file = path.join(assets, pathname.slice(1));
    if (/^\/canopyx-[a-z-]+\.(?:mjs|js|css)$/.test(pathname) && fs.existsSync(file))
      return route.fulfill({ contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: fs.readFileSync(file, 'utf8') });
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><head><title>Record module</title>
      <link rel="stylesheet" href="/canopyx-grid.css"></head><body><div id="host" class="cx-host" style="height:500px"></div>
      <script type="module">import {createDataGrid} from '/canopyx-grid-module.mjs';
      window.api=createDataGrid(document.querySelector('#host'),{view:${JSON.stringify(definition)}});await api.ready;window.ready=true;</script></body></html>` });
  });
  await page.goto('https://module.test/'); await page.waitForFunction(() => window.ready);
  await page.evaluate(() => api.openDetails('one'));
  await expect(page.locator('.cx-drawer dd[data-cx-field="identifier"] .p-mono')).toHaveText('record-only-id');
  await expect(page.locator('.cx-drawer dd[data-cx-field="notes"] .cx-wrapped-text')).toContainText('Complete record-only observation');
  expect(requests.filter(name => name === '/canopyx-presenters.js')).toHaveLength(1);
  expect(errors).toEqual([]);
});
