// Query benchmark for large inline grids: the first sort and first search over complete rows, on the pages
// load-fixture.mjs writes. Every sample opens a fresh browser and loads the page at normal speed; only the measured
// operations run under CPU throttling, so a run over a million rows takes seconds instead of minutes.
//
//   node bench/load-fixture.mjs --out <folder>
//   node bench/query-benchmark.mjs --fixtures <before>,<after> [--cases grid-1000000-gzip] [--cpu 1,4] [--runs 3]
//                                  [--operations "sort date,search"]
//                                  [--channel msedge] [--profile <folder>] [--out <file.json>]
//
// Several fixture folders are measured in alternating rounds, so a change in machine load falls on all of them. For each
// operation it reports the median time until painted, the longest main-thread task, and the heap after a forced
// garbage collection before and after all operations.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf("--" + name); return i < 0 ? fallback : args[i + 1]; };
const folders = option("fixtures", "").split(",").filter(Boolean).map((folder) => path.resolve(folder));
if (!folders.length) throw new Error("--fixtures names the folders load-fixture.mjs wrote.");
const cases = option("cases", "grid-100000-gzip,grid-1000000-gzip").split(","), cpus = option("cpu", "1,4").split(",").map(Number);
const runs = Number(option("runs", "3")), channel = option("channel", process.env.CANOPYX_BROWSER_CHANNEL || "msedge");
const profiles = option("profile", null), out = option("out", null);

// Each operation runs once, in this order, on a page that has not sorted or searched before.
const ALL_OPERATIONS = [
  ["sort date", { sort: [{ column: "modified", direction: "desc" }] }],
  ["search", { search: "kestrel" }],
  ["search again", { search: "summit" }],
  ["search rare", { search: "0077123" }],
  ["search non-ASCII", { search: "résumé" }],
  ["sort text", { sort: [{ column: "notes", direction: "asc" }] }],
  ["sort ordered text", { sort: [{ column: "name", direction: "desc" }] }],
  ["sort few values", { sort: [{ column: "status", direction: "asc" }, { column: "owner", direction: "asc" }] }],
  ["sort number", { sort: [{ column: "size", direction: "asc" }] }],
  ["filter and sort", { filters: [{ column: "status", operator: "eq", values: ["Active"] }], sort: [{ column: "created", direction: "asc" }] }],
  ["no query", {}]
];
const wanted = option("operations", null)?.split(","), OPERATIONS = ALL_OPERATIONS.filter(([label]) => !wanted || wanted.includes(label));

async function sample(file, cpu, name) { // name is the start of its profiles' file names
  const browser = await chromium.launch({ channel: channel === "chromium" ? undefined : channel, headless: true, args: ["--js-flags=--max-old-space-size=8192"] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), cdp = await page.context().newCDPSession(page);
    page.setDefaultTimeout(300000);
    await cdp.send("Performance.enable");
    await page.goto(pathToFileURL(file).href, { waitUntil: "commit" });
    await page.waitForFunction(() => {
      const view = document.querySelector("[data-canopyx-mounted]")?.canopyx?.view;
      return document.querySelector(".cx-row[data-cx-id]") && view && (!view.rowData || view.rows.length === view.rowData.count);
    }, null, { polling: 100 });
    await page.waitForTimeout(500);
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Performance.getMetrics")).metrics.find((metric) => metric.name === "JSHeapUsedSize").value / 1048576;
    };
    const result = { heapBefore: await heap(), operations: {} };
    if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    for (const [label, query] of OPERATIONS) {
      if (profiles) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.start"); }
      result.operations[label] = await page.evaluate(async (query) => {
        const api = document.querySelector("[data-canopyx-host]").canopyx, tasks = [];
        const observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) tasks.push(entry.duration); });
        observer.observe({ type: "longtask" });
        const started = performance.now();
        await api.setQuery(query);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const ms = performance.now() - started;
        await new Promise((resolve) => setTimeout(resolve, 50));
        observer.disconnect();
        return { ms, task: Math.max(0, ...tasks), matched: api.getPaging().matched };
      }, query);
      if (!Number.isInteger(result.operations[label].matched)) throw new Error("The grid gives no number of matching rows after '" + label + "'.");
      if (profiles) {
        const { profile } = await cdp.send("Profiler.stop");
        fs.mkdirSync(profiles, { recursive: true });
        fs.writeFileSync(path.join(profiles, [name, "cpu" + cpu, label.replace(/\W+/g, "-")].join("_") + ".cpuprofile"), JSON.stringify(profile));
      }
    }
    if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    result.heapAfter = await heap();
    return result;
  } finally { await browser.close(); }
}

const median = (values) => values.slice().sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)], report = [];
for (const item of cases) for (const cpu of cpus) {
  const samples = folders.map(() => []);
  for (let run = 0; run < runs; run++) for (let f = 0; f < folders.length; f++) {
    const file = [path.join(folders[f], item + ".html"), path.join(folders[f], item, "index.html")].find((candidate) => fs.existsSync(candidate));
    samples[f].push(await sample(file, cpu, [f + 1 + "-" + path.basename(folders[f]), item, "run" + (run + 1)].join("_")));
  }
  const cell = (list, label) => Math.round(median(list.map((s) => s.operations[label].ms))) + " ms (" + Math.round(median(list.map((s) => s.operations[label].task))) + ")";
  const names = folders.map((folder) => path.basename(folder)), line = (cells) => console.log("| " + cells.join(" | ") + " |");
  console.log("\n" + item + ", CPU " + cpu + "x: median until painted (longest main-thread task)\n");
  line(["Operation", ...names]); line(["---", ...names.map(() => "---:")]);
  for (const [label] of OPERATIONS) line([label, ...samples.map((list) => cell(list, label))]);
  line(["heap before → after", ...samples.map((list) => median(list.map((s) => s.heapBefore)).toFixed(0) + " → " + median(list.map((s) => s.heapAfter)).toFixed(0) + " MB")]);
  if (samples.some((list) => list.some((s) => OPERATIONS.some(([label]) => s.operations[label].matched !== samples[0][0].operations[label].matched)))) throw new Error("The folders disagree on the number of matching rows.");
  folders.forEach((folder, f) => report.push({ folder, case: item, cpu, samples: samples[f] }));
}
if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(path.resolve(out), JSON.stringify({ runs, channel, report }, null, 2)); }
