// From tests/browser: node bench/live-shared-series-benchmark.mjs --baseline <commit> --out <file>
// Compare both builds at normal speed and 4x CPU slowdown. The grid and live part must come from the same build.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { median, repo, viewPage } from "../specs/support.mjs";

const { values: { baseline, out } } = parseArgs({ options: { baseline: { type: "string" }, out: { type: "string" } } });
if (!baseline) throw new Error("--baseline <commit> is required.");
const baselineCommit = execFileSync("git", ["rev-parse", "--verify", baseline + "^{commit}"], { cwd: repo, encoding: "utf8" }).trim();
const view = { protocol: "canopyx/2", type: "grid", id: "services", label: "Services", rowHeight: 34, pageSize: 100,
  selection: "none", search: false, source: { kind: "inline" }, live: { batchMs: 0 },
  columns: [{ id: "name", title: "Name", kind: "text" }, { id: "history", title: "History", kind: "text", presenter: { kind: "statusStrip" } }],
  rows: [{ id: "seed", cells: { name: "Seed", history: "Healthy" } }] };
const currentPage = viewPage(view);
let baselinePage = currentPage;
for (const name of ["canopyx-grid.js", "canopyx-live.js", "canopyx-history.js"]) {
  const file = "CanopyX.Html/Assets/" + name;
  const current = fs.readFileSync(path.join(repo, file), "utf8");
  const previous = execFileSync("git", ["show", baselineCommit + ":" + file], { cwd: repo, encoding: "utf8" });
  if (!baselinePage.includes(current)) throw new Error("The test page must include " + name + ".");
  baselinePage = baselinePage.replace(current, () => previous);
}
const pages = { baseline: baselinePage, current: currentPage };
const rows = 50000, periods = 30, runs = 5, url = "http://127.0.0.1:8996/";

async function heapBytes(cdp) {
  await cdp.send("HeapProfiler.collectGarbage");
  return (await cdp.send("Runtime.getHeapUsage")).usedSize;
}

async function measure(browser, candidate, cpu) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(url, route => route.fulfill({ contentType: "text/html", body: pages[candidate] }));
    await page.goto(url);
    await page.waitForSelector("[data-cx-ready]");
    await page.evaluate(({ rows, periods }) => {
      const series = Array.from({ length: periods }, (_, day) => ({ period: "Day " + day, value: day, tone: day % 3 ? "success" : "danger" }));
      window.replacement = Array.from({ length: rows }, (_, i) => ({ id: "r" + i, cells: {
        name: "Service " + i, history: { value: "Healthy", series }
      } }));
    }, { rows, periods });
    const cdp = await context.newCDPSession(page);
    // Exclude construction of the host's input and leave it reachable for both heap readings.
    const heapBefore = await heapBytes(cdp);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    const sample = await page.evaluate(async () => {
      const grid = document.querySelector("[data-canopyx-host]").canopyx;
      const start = performance.now();
      const result = await grid.setRows(window.replacement);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const initialMs = performance.now() - start;
      for (let index = 0; index < window.replacement.length; index += 2) window.replacement[index].cells.history.value = "Degraded";
      const replacementStarted = performance.now();
      const replacement = await grid.setRows(window.replacement);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const replacementMs = performance.now() - replacementStarted;
      const first = grid.view.rows[0].cells.history.series, last = grid.view.rows.at(-1).cells.history.series;
      return { initialMs, replacementMs, rows: grid.view.rows.length, added: result.added.length, updated: replacement.updated.length, periods: first.length,
        lastValue: last.at(-1).value, shared: first[0] === last[0],
        painted: !!document.querySelector(".p-strip, .p-slots, [class*='p-strip']") };
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const heapMiB = (await heapBytes(cdp) - heapBefore) / 1048576;
    if (errors.length) throw new Error(errors.join("\n"));
    if (sample.rows !== rows || sample.added !== rows || sample.updated !== rows / 2 || sample.periods !== periods ||
        sample.lastValue !== periods - 1 || !sample.painted || sample.shared !== (candidate === "current"))
      throw new Error("The replacement did not apply and paint: " + JSON.stringify(sample));
    return { ...sample, heapMiB };
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ channel: process.env.CANOPYX_BROWSER_CHANNEL || undefined });
const report = { baseline: baselineCommit, browser: browser.version(), machine: { cpu: os.cpus()[0].model, platform: os.platform(), release: os.release() },
  rows, periods, runs, timer: "setRows through two animation frames", heap: "post-GC heap growth with host input retained", cases: [] };
try {
  for (const cpu of [1, 4]) {
    const samples = { baseline: [], current: [] };
    for (let run = 0; run <= runs; run++) {
      const order = run % 2 ? ["current", "baseline"] : ["baseline", "current"];
      for (const candidate of order) {
        const sample = await measure(browser, candidate, cpu);
        if (run) samples[candidate].push(sample);
      }
    }
    for (const [candidate, list] of Object.entries(samples)) {
      const item = { cpu, candidate, medianInitialMs: median(list.map(x => x.initialMs)),
        medianReplacementMs: median(list.map(x => x.replacementMs)), medianHeapMiB: median(list.map(x => x.heapMiB)), samples: list };
      report.cases.push(item);
      console.log(JSON.stringify(item));
    }
  }
} finally {
  await browser.close();
}
if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
