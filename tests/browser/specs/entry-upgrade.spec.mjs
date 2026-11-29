import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo } from "./support.mjs";

// A page loads one entry point, chosen from what it shows when it loads. A later entry point from the same build that contains
// it takes the page over, so views arriving in a refreshed region or a drawer can mount (docs/architecture.md#upgrading-the-entry-point).
const assets = path.join(repo, "CanopyX.Html/Assets");
const policy = "default-src 'self'; script-src 'self' 'nonce-cx'; style-src 'self' 'nonce-cx'; require-trusted-types-for 'script'; trusted-types canopyx test";
const records = Array.from({ length: 30 }, (_, i) => ({ id: "r" + i, cells: { name: "Record " + i, state: i % 2 ? "Ready" : "Late" } }));
const columns = [{ id: "name", title: "Name", kind: "text", width: 180 }, { id: "state", title: "State", kind: "text", width: 100 }];
const grid = id => ({ protocol: "canopyx/2", type: "grid", id, label: "Records", source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single", columns, rows: records });
const tree = { protocol: "canopyx/2", type: "view", id: "folders", label: "Folders", source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single", columns,
  roots: records.slice(0, 5).map(({ id, cells }) => ({ id: "t" + id, label: cells.name, cells })) };
const matrix = () => JSON.parse(fs.readFileSync(path.join(repo, "tests/fixtures/matrix-small.json"), "utf8"));
const fragment = view => `<div class="cx-host" data-canopyx-host data-cx-height="240px"><script type="application/json" class="cx-config">${JSON.stringify(view).replace(/</g, "\\u003c")}</script></div>`;

/** Serves the shipped assets beside the page, so parts load from files as on a hosted page. */
async function serve(page, entry, body, script = "", files = {}) {
  await page.route("http://canopyx.test/assets/**", route => {
    const name = new URL(route.request().url()).pathname.replace("/assets/", "");
    if (Object.hasOwn(files, name)) return route.fulfill({ contentType: "text/javascript", body: files[name] });
    const file = path.join(assets, path.basename(name));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: name.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(file) });
  });
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Entry upgrade</title>
    <link rel="stylesheet" href="assets/${entry}.css"><script src="assets/${entry}.js" nonce="cx"></script></head>
    <body class="cx-page"><main>${body}</main><script nonce="cx">
      window.trusted = trustedTypes.createPolicy("test", { createHTML: text => text, createScriptURL: text => text });
      window.load = (entry, style = entry) => new Promise((resolve, reject) => {
        const link = document.createElement("link"); link.rel = "stylesheet"; link.href = "assets/" + style + ".css"; document.head.append(link);
        const element = document.createElement("script"); element.nonce = "cx"; element.src = trusted.createScriptURL("assets/" + entry + ".js");
        element.onload = resolve; element.onerror = reject; document.head.append(element);
      });
      window.first = CanopyX; ${script}</script></body></html>`;
  await page.route("http://canopyx.test/page", route => route.fulfill({ contentType: "text/html", headers: { "content-security-policy": policy }, body: html }));
  const errors = [];
  page.on("console", message => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("http://canopyx.test/page");
  return errors;
}

const drawer = `<dialog id="panel" class="cx-drawer" data-side="end" aria-labelledby="panel-title">
    <header data-cx-part="header"><h2 id="panel-title">Panel</h2><button class="cx-overlay-close" data-cx-close>Close</button></header>
    <div data-cx-part="body" id="region"></div></dialog>
  <dialog id="confirm" class="cx-dialog" aria-label="Confirm"><p>Confirm</p></dialog>`;

test("the grid entry point takes over a UI page and mounts a grid, a tree and a matrix in an open drawer", async ({ page }) => {
  const errors = await serve(page, "canopyx-ui", drawer, "window.panel = CanopyX.drawer('#panel');");
  expect(await page.evaluate(() => [typeof CanopyX.mount, typeof CanopyX.createDataGrid])).toEqual(["undefined", "undefined"]);
  await page.evaluate(async () => { await panel.ready; panel.open(); });
  await expect(page.locator("#panel")).toBeVisible();

  await page.evaluate(() => load("canopyx-grid"));
  // The new API replaces the global; the UI components the page created stay the same objects, and the drawer stays open.
  expect(await page.evaluate(() => [CanopyX !== first, typeof CanopyX.mount, CanopyX.drawer("#panel") === panel, Object.isFrozen(CanopyX)]))
    .toEqual([true, "function", true, true]);
  await expect(page.locator("#panel")).toBeVisible();

  await page.evaluate(([markup]) => {
    document.getElementById("region").insertAdjacentHTML("beforeend", trusted.createHTML(markup));
    return Promise.all(CanopyX.mount(document.getElementById("region")).map(api => api.ready));
  }, [fragment(grid("records")) + fragment(tree) + fragment(matrix())]);
  const region = page.locator("#region");
  await expect(region.locator("[data-canopyx-mounted]")).toHaveCount(3);
  await expect(region.getByText("Record 1", { exact: true }).first()).toBeVisible();
  await expect(region.getByText("Record 4", { exact: true }).last()).toBeVisible();
  await expect(region.locator(".cx-mx-grand")).toHaveText("4");
  expect(await region.locator("[data-cx-error]").count()).toBe(0);

  // One overlay stack serves both runtimes' components: Escape closes the dialog on top and leaves the drawer under it open.
  await page.evaluate(async () => { const confirm = CanopyX.dialog("#confirm"); await confirm.ready; confirm.open(); });
  await expect(page.locator("#confirm")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#confirm")).not.toBeVisible();
  await expect(page.locator("#panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#panel")).not.toBeVisible();
  expect(errors).toEqual([]);
});

test("the grid entry point takes over a tree page and keeps the options the host configured", async ({ page }) => {
  const errors = await serve(page, "canopyx", fragment(tree) + `<section id="region"></section>`,
    "CanopyX.configure('later', { renderers: { name(row, element) { element.textContent = 'Configured ' + row.cells.name; return true; } } });");
  await page.waitForSelector("[data-cx-ready]");
  expect(await page.evaluate(() => typeof CanopyX.createMatrix)).toBe("undefined");
  await page.evaluate(() => load("canopyx-grid"));
  await page.evaluate(([markup]) => {
    document.getElementById("region").innerHTML = trusted.createHTML(markup);
    return Promise.all(CanopyX.mount(document.getElementById("region")).map(api => api.ready));
  }, [fragment(grid("later")) + fragment(matrix())]);
  await expect(page.locator("#region").getByText("Configured Record 2", { exact: true })).toBeVisible();
  await expect(page.locator("#region .cx-mx-grand")).toHaveText("4");
  // The tree the first runtime mounted keeps working.
  expect(await page.evaluate(() => document.querySelector("main > [data-canopyx-host]").canopyx.getSelected())).toEqual([]);
  await expect(page.locator("main > [data-canopyx-host]").getByText("Record 3", { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("an entry point keeps a page that another build or a larger entry point already took", async ({ page }) => {
  const other = fs.readFileSync(path.join(assets, "canopyx-grid.js"), "utf8").replace(/build:"[0-9a-f]{16}"/, 'build:"0000000000000000"');
  const errors = await serve(page, "canopyx-ui", "", "", { "other-grid.js": other });
  await page.evaluate(() => load("other-grid", "canopyx-grid"));
  expect(await page.evaluate(() => [CanopyX === first, typeof CanopyX.mount])).toEqual([true, "undefined"]);
  await page.evaluate(() => load("canopyx-grid"));
  await page.evaluate(() => { window.second = CanopyX; return Promise.all([load("canopyx-ui"), load("canopyx"), load("canopyx-grid")]); });
  expect(await page.evaluate(() => [CanopyX === second, CanopyX !== first, typeof CanopyX.createMatrix])).toEqual([true, true, "function"]);
  expect(errors).toEqual([]);
});

test("the grid module takes over a UI page", async ({ page }) => {
  const errors = await serve(page, "canopyx-ui", `<section id="region">${fragment(grid("records"))}</section>`);
  const result = await page.evaluate(async () => {
    const module = await import("./assets/canopyx-grid-module.mjs");
    await Promise.all(CanopyX.mount(document.getElementById("region")).map(api => api.ready));
    return [module.default === CanopyX, CanopyX !== first, typeof module.createDataGrid];
  });
  expect(result).toEqual([true, true, "function"]);
  await expect(page.locator("#region").getByText("Record 1", { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
