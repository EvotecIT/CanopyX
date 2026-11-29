import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo } from "./support.mjs";

// data-cx-mount="visible" hosts inside a scroll container (a drawer body, a scrolling panel) mount once they come within the
// margin of the container's visible area, not only of the viewport, and the ones far below wait until the reader scrolls.
const assets = path.join(repo, "CanopyX.Html/Assets");
const columns = [{ id: "name", title: "Name", kind: "text", width: 180 }];
const rows = Array.from({ length: 20 }, (_, i) => ({ id: "r" + i, cells: { name: "Record " + i } }));
const grid = id => ({ protocol: "canopyx/2", type: "grid", id, label: "Records", source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single", columns, rows });
const tree = id => ({ protocol: "canopyx/2", type: "view", id, label: "Folders", source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single", columns,
  roots: rows.slice(0, 4).map(({ id, cells }) => ({ id, label: cells.name, cells })) });
const flow = id => Object.assign(JSON.parse(fs.readFileSync(path.join(repo, "tests/fixtures/flow-document-host.json"), "utf8")), { id });
const host = (id, view) => `<div id="${id}" class="cx-host" data-canopyx-host data-cx-mount="visible" data-cx-height="200px"><script type="application/json" class="cx-config">${JSON.stringify(view).replace(/</g, "\\u003c")}</script></div>`;
const mounted = (page, id) => page.evaluate(id => document.getElementById(id).hasAttribute("data-canopyx-mounted"), id);

async function open(page, entry, body, script = "", withoutScrollMargin = false) {
  // Browsers without scrollMargin watch the host against its nearest scrolling ancestor instead.
  if (withoutScrollMargin) await page.addInitScript(() => { delete IntersectionObserver.prototype.scrollMargin; });
  await page.route("http://canopyx.test/assets/**", route => {
    const file = path.join(assets, path.basename(new URL(route.request().url()).pathname));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(file) });
  });
  await page.route("http://canopyx.test/page", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>Visible mount</title><link rel="stylesheet" href="assets/${entry}.css"><script src="assets/${entry}.js"></script></head>
    <body class="cx-page" style="margin:0">${body}<script>${script}</script></body></html>` }));
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto("http://canopyx.test/page");
}

// The near host starts 100 px below the container's visible bottom, inside every margin; the far one 4,000 px below.
const below = (container, near, far) => `<div style="height:${container}px" data-gap></div>${near}<div style="height:4000px"></div>${far}`;

for (const without of [false, true]) test(`visible hosts in an open drawer's scrolling body mount near its visible area${without ? " without scrollMargin" : ""}`, async ({ page }) => {
  await open(page, "canopyx-grid", `<dialog id="panel" class="cx-drawer" data-side="end" aria-labelledby="panel-title">
      <header data-cx-part="header"><h2 id="panel-title">Target</h2><button class="cx-overlay-close" data-cx-close>Close</button></header>
      <div data-cx-part="body" id="body">${below(0, host("near", grid("near")), host("far", grid("far")))}</div></dialog>`, "", without);
  await page.evaluate(async () => {
    const drawer = CanopyX.drawer("#panel"); await drawer.ready; drawer.open();
    const body = document.getElementById("body"); await new Promise(requestAnimationFrame);
    body.querySelector("[data-gap]").style.height = body.clientHeight + 100 + "px";
  });
  await expect.poll(() => mounted(page, "near")).toBe(true);
  expect(await mounted(page, "far")).toBe(false);
  await page.evaluate(() => { const body = document.getElementById("body"); body.scrollTop = body.scrollHeight; });
  await expect.poll(() => mounted(page, "far")).toBe(true);
});

// On the page itself the margin stays half a viewport (450 px here): a host 50 px past it waits until the page scrolls 100 px.
for (const without of [false, true]) test(`visible hosts on the page keep half a viewport of margin${without ? " without scrollMargin" : ""}`, async ({ page }) => {
  await open(page, "canopyx", `<div style="height:1400px"></div>${host("near", tree("near"))}<div style="height:50px"></div>${host("far", tree("far"))}<div style="height:3000px"></div>`, "", without);
  await page.waitForTimeout(300);
  expect(await mounted(page, "near")).toBe(false);
  await page.evaluate(() => scrollTo(0, 100));
  await expect.poll(() => mounted(page, "near")).toBe(true);
  expect(await mounted(page, "far")).toBe(false);
});

for (const without of [false, true]) for (const [entry, view] of [["canopyx", tree], ["canopyx-flow-entry", flow]]) test(`visible hosts in a scrolling panel mount near its visible area (${entry}${without ? ", without scrollMargin" : ""})`, async ({ page }) => {
  await open(page, entry, `<div id="scroller" style="height:300px;overflow-y:auto">${below(400, host("near", view("near")), host("far", view("far")))}</div>`, "", without);
  await expect.poll(() => mounted(page, "near")).toBe(true);
  expect(await mounted(page, "far")).toBe(false);
  await page.evaluate(() => { const scroller = document.getElementById("scroller"); scroller.scrollTop = scroller.scrollHeight; });
  await expect.poll(() => mounted(page, "far")).toBe(true);
});
