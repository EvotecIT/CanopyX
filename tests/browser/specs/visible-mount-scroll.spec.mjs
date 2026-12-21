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

async function open(page, entry, body, { withoutScrollMargin = false, height = 900 } = {}) {
  // Browsers without scrollMargin watch the host against its nearest scrolling ancestor instead.
  if (withoutScrollMargin) await page.addInitScript(() => { delete IntersectionObserver.prototype.scrollMargin; });
  await page.route("http://canopyx.test/assets/**", route => {
    const file = path.join(assets, path.basename(new URL(route.request().url()).pathname));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(file) });
  });
  await page.route("http://canopyx.test/page", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>Visible mount</title><link rel="stylesheet" href="assets/${entry}.css"><script src="assets/${entry}.js"></script></head>
    <body class="cx-page" style="margin:0">${body}</body></html>` }));
  await page.setViewportSize({ width: 1000, height });
  await page.goto("http://canopyx.test/page");
}

// The near host starts 100 px below the container's visible bottom, inside every margin; the far one 4,000 px below.
const below = (container, near, far) => `<div style="height:${container}px" data-gap></div>${near}<div style="height:4000px"></div>${far}`;

for (const without of [false, true]) test(`visible hosts in an open drawer's scrolling body mount near its visible area${without ? " without scrollMargin" : ""}`, async ({ page }) => {
  await open(page, "canopyx-grid", `<dialog id="panel" class="cx-drawer" data-side="end" aria-labelledby="panel-title">
      <header data-cx-part="header"><h2 id="panel-title">Target</h2><button class="cx-overlay-close" data-cx-close>Close</button></header>
      <div data-cx-part="body" id="body">${below(0, host("near", grid("near")), host("far", grid("far")))}</div></dialog>`, { withoutScrollMargin: without });
  await page.evaluate(async () => {
    const drawer = CanopyX.drawer("#panel"); await drawer.ready; drawer.open();
    const body = document.getElementById("body"); await new Promise(requestAnimationFrame);
    body.querySelector("[data-gap]").style.height = body.clientHeight + 100 + "px";
  });
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
  expect(await mounted(page, "far")).toBe(false);
  await page.evaluate(() => { const body = document.getElementById("body"); body.scrollTop = body.scrollHeight; });
  await expect(page.locator("#far[data-cx-ready]")).toBeAttached();
});

// On the page itself the margin stays half a viewport (450 px here): a host 50 px past it waits until the page scrolls 100 px.
for (const without of [false, true]) test(`visible hosts on the page keep half a viewport of margin${without ? " without scrollMargin" : ""}`, async ({ page }) => {
  await open(page, "canopyx", `<div style="height:1400px"></div>${host("near", tree("near"))}<div style="height:50px"></div>${host("far", tree("far"))}<div style="height:3000px"></div>`, { withoutScrollMargin: without });
  await page.waitForTimeout(300);
  expect(await mounted(page, "near")).toBe(false);
  await page.evaluate(() => scrollTo(0, 100));
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
  expect(await mounted(page, "far")).toBe(false);
});

test("enlarging the window updates the page preload margin", async ({ page }) => {
  await open(page, "canopyx", `<div style="height:1100px"></div>${host("near", tree("near"))}`, { height: 300 });
  expect(await mounted(page, "near")).toBe(false);
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
});

for (const without of [false, true]) for (const [entry, view] of [["canopyx", tree], ["canopyx-flow-entry", flow]]) test(`visible hosts in a scrolling panel mount near its visible area (${entry}${without ? ", without scrollMargin" : ""})`, async ({ page }) => {
  await open(page, entry, `<div id="scroller" style="height:300px;overflow-y:auto">${below(400, host("near", view("near")), host("far", view("far")))}</div>`, { withoutScrollMargin: without });
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
  expect(await mounted(page, "far")).toBe(false);
  await page.evaluate(() => { const scroller = document.getElementById("scroller"); scroller.scrollTop = scroller.scrollHeight; });
  await expect(page.locator("#far[data-cx-ready]")).toBeAttached();
});

test("the larger entry point mounts a deferred host moved between scrolling panels at the same size", async ({ page }) => {
  const panel = 'style="width:600px;height:300px;overflow:auto"';
  await open(page, "canopyx", `<div ${panel}><div style="height:2000px"></div>${host("moved", grid("moved"))}</div>
    <div id="destination" ${panel}><div style="height:400px"></div></div>`, { withoutScrollMargin: true });
  await page.addStyleTag({ url: "http://canopyx.test/assets/canopyx-grid.css" });
  await page.addScriptTag({ url: "http://canopyx.test/assets/canopyx-grid.js" });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await mounted(page, "moved")).toBe(false);
  await page.evaluate(() => document.getElementById("destination").append(document.getElementById("moved")));
  await expect(page.locator("#moved").getByText("Record 0", { exact: true })).toBeAttached();
});

for (const [change, initial] of [["padding", "box-sizing:content-box;height:200px"], ["border", "box-sizing:border-box;height:300px;border-bottom:100px solid"]])
test(`the fallback updates the preload margin when a ${change} change grows the scrollport`, async ({ page }) => {
  await open(page, "canopyx", `<div id="panel" style="${initial};width:120px;overflow:auto"><div style="height:420px"></div>
    ${host("near", tree("near"))}<div style="height:500px"></div>${host("far", tree("far"))}</div>`, { withoutScrollMargin: true });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await mounted(page, "near")).toBe(false);
  await page.locator("#panel").evaluate((panel, change) => {
    if (change === "padding") panel.style.paddingBottom = "100px";
    else panel.style.borderBottomWidth = "0";
  }, change);
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
  expect(await mounted(page, "far")).toBe(false);
});

for (const update of ["inline style", "embedded stylesheet", "external stylesheet", "sibling attribute", "CSSOM with mount", "focus", "hover"])
test(`the fallback observes a panel that starts scrolling after a change to ${update}`, async ({ page }) => {
  const hover = update === "hover" ? "#panel:hover { overflow: auto; }" : "";
  await open(page, "canopyx", `<style id="panel-css">
    #panel { overflow: clip; } #panel:focus-within { overflow: auto; } [data-scrolling] + #panel { overflow: auto; } ${hover}</style>
    <span id="switch"></span>
    <div id="panel" tabindex="0" style="width:600px;height:300px;margin-left:40px">
    <div style="height:400px"></div><div style="width:300px">${host("near", tree("near"))}</div></div>`, { withoutScrollMargin: true });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await mounted(page, "near")).toBe(false);
  const css = "#panel { overflow: auto !important; }";
  if (update === "inline style") await page.locator("#panel").evaluate(panel => { panel.style.overflow = "auto"; });
  else if (update === "focus") await page.locator("#panel").focus();
  else if (update === "hover") await page.locator("#panel").hover();
  else if (update === "sibling attribute") await page.locator("#switch").evaluate(toggle => toggle.toggleAttribute("data-scrolling", true));
  else if (update === "CSSOM with mount") await page.locator("#panel").evaluate((panel, css) => {
    document.getElementById("panel-css").sheet.insertRule(css);
    CanopyX.mount(panel);
  }, css);
  else if (update === "embedded stylesheet") await page.locator("body").evaluate((body, css) => {
    const region = document.createElement("section");
    const style = document.createElement("style");
    style.textContent = css;
    region.append(style);
    body.append(region);
  }, css);
  else {
    await page.route("http://canopyx.test/panel.css", route => route.fulfill({ contentType: "text/css", body: css }));
    await page.addStyleTag({ url: "http://canopyx.test/panel.css" });
  }
  await expect(page.locator("#panel")).toHaveCSS("overflow-y", "auto");
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
});

test("removing a panel stylesheet lets the fallback observe the host in the viewport", async ({ page }) => {
  await page.route("http://canopyx.test/panel.css", route => route.fulfill({ contentType: "text/css", body: "#panel { overflow: auto; }" }));
  // A script waits for the stylesheets before it. Without one, Firefox can build the grid before the panel scrolls.
  await open(page, "canopyx", `<section id="stylesheet-region"><link rel="stylesheet" href="panel.css"></section><script>/* holds the parser */</script><div id="panel" style="width:600px;height:200px">
    <div style="height:500px"></div><div style="width:300px">${host("near", tree("near"))}</div></div>`, { withoutScrollMargin: true });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await mounted(page, "near")).toBe(false);
  await page.locator("#stylesheet-region").evaluate(region => region.remove());
  await expect(page.locator("#panel")).toHaveCSS("overflow-y", "visible");
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
});

test("the fallback preloads a host in a body that scrolls inside the viewport", async ({ page }) => {
  await open(page, "canopyx", `<style>html { overflow: hidden; } body { height: 300px; overflow: auto; }</style>
    <div style="height:400px"></div>${host("near", tree("near"))}`, { withoutScrollMargin: true });
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
});

test("the fallback waits for an offscreen panel before preloading its hosts", async ({ page }) => {
  await open(page, "canopyx", `<div style="height:3000px"></div><div id="panel" style="height:300px;overflow:auto">
    <div style="height:400px"></div>${host("near", tree("near"))}</div>`, { withoutScrollMargin: true });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await mounted(page, "near")).toBe(false);
  await page.locator("#panel").scrollIntoViewIfNeeded();
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
});

test("the fallback mounts a visible fixed fragment inside an offscreen scrolling panel", async ({ page }) => {
  await open(page, "canopyx", `<style>#fixed { position:fixed;top:100px;left:0;width:300px; }</style>
    <div style="height:3000px"></div><div style="height:300px;overflow:auto">
    <div style="height:600px"></div>${host("fixed", tree("fixed"))}</div>`, { withoutScrollMargin: true });
  await expect(page.locator("#fixed[data-cx-ready]")).toBeAttached();
});

test("the fallback finds the scrolling panel through a boxless wrapper", async ({ page }) => {
  await open(page, "canopyx", `<div style="height:300px;overflow:auto"><div style="height:400px"></div>
    <div style="display:contents;overflow-y:auto">${host("near", tree("near"))}</div></div>`, { withoutScrollMargin: true });
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
});

for (const without of [false, true])
test(`a deferred fragment releases its observation on removal and resumes it on reinsertion${without ? " without scrollMargin" : ""}`, async ({ page }) => {
  await page.addInitScript(() => {
    const intersection = IntersectionObserver.prototype, mutation = MutationObserver.prototype;
    const { observe, unobserve } = intersection;
    const observeMutations = mutation.observe, disconnectMutations = mutation.disconnect;
    window.observedHosts = new Set();
    window.documentObservers = new Set();
    intersection.observe = function(target) {
      if (target.matches('[data-cx-mount="visible"]')) observedHosts.add(target.id);
      return observe.call(this, target);
    };
    intersection.unobserve = function(target) {
      observedHosts.delete(target.id);
      return unobserve.call(this, target);
    };
    mutation.observe = function(target, options) {
      if (target === document && options.childList && options.subtree) documentObservers.add(this);
      return observeMutations.call(this, target, options);
    };
    mutation.disconnect = function() {
      documentObservers.delete(this);
      return disconnectMutations.call(this);
    };
  });
  await open(page, "canopyx", '<section id="destination" style="height:300px;overflow:auto"><div style="height:400px"></div></section><div style="height:3000px"></div><section id="container"></section>', { withoutScrollMargin: without });
  await page.locator("#container").evaluate((container, markup) => {
    container.innerHTML = "<section>" + markup + "</section>";
    CanopyX.mount(container);
  }, host("returned", tree("returned")));
  await expect.poll(() => page.evaluate(() => [...observedHosts])).toEqual(["returned"]);
  await page.locator("#container").evaluate(container => {
    window.detachedFragment = container.firstElementChild;
    detachedFragment.remove();
  });
  await expect.poll(() => page.evaluate(() => [...observedHosts])).toEqual([]);
  expect(await page.evaluate(() => documentObservers.size)).toBe(1);
  await page.locator("#destination").evaluate(destination => destination.append(detachedFragment));
  await expect(page.locator("#returned[data-cx-ready]")).toBeAttached();
  await expect.poll(() => page.evaluate(() => documentObservers.size)).toBe(0);
});

test("the scroll margin reaches through both levels of a nested scrolling panel", async ({ page }) => {
  await open(page, "canopyx-grid", `<div style="height:200px;overflow:auto"><div style="height:300px"></div>
    <div id="inner" style="height:200px;overflow:auto">${below(300, host("near", grid("near")), host("far", grid("far")))}</div></div>`);
  await expect(page.locator("#near[data-cx-ready]")).toBeAttached();
  expect(await mounted(page, "far")).toBe(false);
  await page.locator("#inner").evaluate(inner => { inner.scrollTop = inner.scrollHeight; });
  await expect(page.locator("#far[data-cx-ready]")).toBeAttached();
});
