// Drawer start benchmark: a page with many closed drawers, from mountUi until every controller is ready and painted.
// It reports the main-thread time, its script, style and layout shares, and how often start-up asked the document for part
// stylesheets, measured a box or read a computed style. Two pages: "page" carries the overlay part with its stylesheet
// template, and "host" supplies the part and its stylesheet through setPartLoader, as a hosted page does.
//
//   node bench/drawer-start-benchmark.mjs --drawers 5000 --runs 3 --cpu 1,4
//
// Options: --assets <folder> measures another build of the runtime for a before/after comparison, --channel msedge uses an
// installed browser, --out <file> writes the raw samples as JSON, --nested puts each drawer in an element of its own.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf("--" + name); return i < 0 ? fallback : args[i + 1]; };
const drawers = Number(option("drawers", "5000")), runs = Number(option("runs", "3")), cpus = option("cpu", "1,4").split(",").map(Number);
const assets = path.resolve(option("assets", path.join(here, "../../../CanopyX.Html/Assets"))), out = option("out", null), nested = args.includes("--nested");
const asset = name => fs.readFileSync(path.join(assets, name), "utf8");
const parts = JSON.parse(asset("canopyx-parts.json")).parts, entries = Array.isArray(parts) ? parts : Object.values(parts);
const { version, script, style } = entries.find(part => part.name === "ui-overlays");

const drawer = n => {
  const markup = `<dialog class="cx-drawer" id="drawer-${n}" data-cx-drawer data-side="end" data-state="closed" aria-labelledby="title-${n}">
    <header data-cx-part="header"><h2 data-cx-part="title" id="title-${n}">Record ${n}</h2><button type="button" class="cx-overlay-close" data-cx-close></button></header>
    <div data-cx-part="body"><p>Details of record ${n}</p></div></dialog>`;
  return nested ? `<div><p>Record ${n}</p>${markup}</div>` : markup;
};
const page = mode => {
  const part = mode === "page" ? `<style data-canopyx-part="ui-overlays" data-cx-version="${version}" media="not all" data-canopyx-template>${asset(style)}</style>
    <script data-canopyx-part="ui-overlays" data-cx-version="${version}">${asset(script)}</script>` :
    `<script>CanopyX.setPartLoader(async ({ name }) => {
      const load = element => new Promise((resolve, reject) => { element.onload = resolve; element.onerror = reject; document.head.append(element); });
      await load(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/part/canopyx-" + name + ".css" }));
      await load(Object.assign(document.createElement("script"), { src: "/part/canopyx-" + name + ".js" }));
      return true;
    });</script>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Drawers</title><style>${asset("canopyx.css")}</style><script>${asset("canopyx-ui.js")}</script></head>
    <body><main id="page"><h1>Records</h1><template id="drawers">${Array.from({ length: drawers }, (_, n) => drawer(n)).join("")}</template></main>${part}</body></html>`;
};

const browser = await chromium.launch({ channel: option("channel", undefined) });
const samples = [];
try {
  for (const mode of ["page", "host"]) for (const cpu of cpus) for (let run = 0; run < runs; run++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }), tab = await context.newPage();
    await tab.route("http://canopyx.test/**", route => {
      const { pathname } = new URL(route.request().url());
      return pathname === "/" ? route.fulfill({ contentType: "text/html", body: page(mode) }) :
        route.fulfill({ contentType: pathname.endsWith(".css") ? "text/css" : "text/javascript", body: asset(path.basename(pathname)) });
    });
    await tab.goto("http://canopyx.test/");
    const cdp = await context.newCDPSession(tab);
    await cdp.send("Performance.enable");
    const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    // The drawers are laid out before the measurement starts, so it covers their start alone.
    await tab.evaluate(async () => {
      document.getElementById("page").append(document.getElementById("drawers").content);
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
      const counts = window.counts = { searches: 0, boxes: 0, styles: 0 };
      const count = (owner, name, key, when = () => true) => { const native = owner[name]; owner[name] = function (...values) { if (when(...values)) counts[key]++; return native.apply(this, values); }; };
      count(Document.prototype, "querySelectorAll", "searches", selector => selector.includes("data-canopyx-part"));
      count(Element.prototype, "getBoundingClientRect", "boxes"); count(window, "getComputedStyle", "styles");
    });
    const before = await metrics();
    const wall = await tab.evaluate(async () => {
      const started = performance.now();
      await Promise.all(CanopyX.mountUi(document).map(api => api.ready));
      const ready = performance.now() - started;
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
      return ready;
    });
    const after = await metrics(), spent = name => Math.round((after[name] - before[name]) * 1000);
    samples.push({ mode, cpu, run, ready: Math.round(wall), main: spent("TaskDuration"), script: spent("ScriptDuration"), style: spent("RecalcStyleDuration"), layout: spent("LayoutDuration"),
      layouts: after.LayoutCount - before.LayoutCount, recalcs: after.RecalcStyleCount - before.RecalcStyleCount, ...await tab.evaluate(() => window.counts) });
    await context.close();
  }
} finally { await browser.close(); }
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
console.log(`${drawers} closed drawers, medians of ${runs}, milliseconds`);
console.table(["page", "host"].flatMap(mode => cpus.map(cpu => {
  const group = samples.filter(sample => sample.mode === mode && sample.cpu === cpu);
  return Object.fromEntries(Object.keys(group[0]).filter(key => key !== "run").map(key => [key, typeof group[0][key] === "number" ? median(group.map(sample => sample[key])) : group[0][key]]));
})));
if (out) fs.writeFileSync(out, JSON.stringify(samples, null, 2));
