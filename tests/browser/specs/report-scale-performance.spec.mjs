// Report budgets (docs/large-data.md, "Report budgets"): a findings grid of 5,000 and 50,000 rows and 15 columns (dates, states,
// trends, long paths and text) and a page of 40 such grids, most in closed tabs and drawers, with the CPU slowed four times
// through the Chromium DevTools protocol. Every figure is the median of three cold loads and is printed for pull requests.
// The checks that do not depend on the machine (what is mounted, how many rows the page holds) run on every load.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { median, repo } from "./support.mjs";

const CPU = 4, RUNS = 3;
// Milliseconds (heap: megabytes). About three times what a workstation measures at 4x, so slower hosted runners pass and a
// change of kind (every hidden grid built, a style recalculation per token) does not.
const GRID = {
  5000: { firstRows: 2000, allRows: 2500, scrollTask: 200, panel: 600, panelTask: 180, sort: 400, filter: 400, search: 400, heap: 20 },
  50000: { firstRows: 2500, allRows: 4500, scrollTask: 250, panel: 600, panelTask: 180, sort: 900, filter: 600, search: 800, heap: 90 }
};
const REPORT = { firstRows: 3000, loadTask: 600, tab: 700, tabTask: 260, drawer: 600, heap: 15 };

let folder;
function fixture(name) {
  folder ??= path.resolve(process.env.CANOPYX_TEST_OUTPUT_DIR || path.join(repo, "tests/browser/test-results"), "report-scale");
  const file = path.join(folder, "scale", name);
  if (!fs.existsSync(file)) {
    const examples = path.join(repo, "CanopyX.Examples/bin/Release/net10.0/CanopyX.Examples.dll");
    if (!fs.existsSync(examples)) throw new Error("Build CanopyX.Examples in Release first: " + examples);
    execFileSync("dotnet", [examples, folder, "--report-scale"], { stdio: "pipe", timeout: 300000 });
  }
  return pathToFileURL(file).href;
}

function watch() {
  const t = window.__report = { tasks: [], firstRows: null, allRows: null };
  new PerformanceObserver(list => { for (const entry of list.getEntries()) t.tasks.push([entry.startTime, entry.duration]); }).observe({ type: "longtask", buffered: true });
  const painted = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  // Runs a step, waits until it shows, and returns its time and the longest task it held the page for.
  t.step = async (run, shown = () => true) => {
    const start = performance.now(); await run();
    while (!shown()) await new Promise(done => setTimeout(done, 5));
    await painted(); const end = performance.now(); await new Promise(done => setTimeout(done, 100));
    return { ms: end - start, task: t.longest(start, end) };
  };
  t.longest = (from, to) => t.tasks.reduce((max, [start, duration]) => start + duration >= from && start <= to ? Math.max(max, duration) : max, 0);
  const check = () => {
    const view = document.querySelector("[data-cx-ready]")?.canopyx?.view;
    if (t.firstRows == null && document.querySelector(".cx-row[data-cx-id]")) { t.firstRows = 0; painted().then(() => { t.firstRows = performance.now(); }); }
    if (view && (!view.rowData || view.rows.length >= view.rowData.count)) t.allRows = performance.now(); else setTimeout(check, 5);
  };
  check();
}

async function load(browser, name) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(watch);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable"); await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  await page.goto(fixture(name), { waitUntil: "commit" });
  await page.waitForFunction(() => window.__report?.firstRows && window.__report.allRows, null, { timeout: 120000, polling: 50 });
  const heap = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    return (await cdp.send("Performance.getMetrics")).metrics.find(metric => metric.name === "JSHeapUsedSize").value / 1048576;
  };
  return { page, heap };
}

function check(name, samples, budgets) {
  const measured = Object.fromEntries(Object.keys(budgets).map(key => [key, Math.round(median(samples.map(sample => sample[key])))]));
  console.log(name + " at " + CPU + "x: " + Object.entries(measured).map(([key, value]) => key + " " + value).join(", "));
  for (const [key, budget] of Object.entries(budgets)) expect.soft(measured[key], name + ": " + key).toBeLessThanOrEqual(budget);
}

test.describe("report budgets", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "CPU throttling needs the Chromium DevTools protocol.");
  test.setTimeout(600000);

  for (const [rows, budgets] of Object.entries(GRID)) test(`a findings grid of ${rows} rows stays within budget at ${CPU}x CPU`, { tag: "@benchmark" }, async ({ browser }) => {
    const samples = [];
    for (let run = 0; run < RUNS; run++) {
      const { page, heap } = await load(browser, "findings-" + rows + ".html");
      const sample = await page.evaluate(() => ({ firstRows: window.__report.firstRows, allRows: window.__report.allRows }));
      sample.heap = await heap();
      const box = await page.locator(".cx-row[data-cx-id]").nth(3).boundingBox();
      await page.mouse.move(box.x + 200, box.y + 10);
      const start = await page.evaluate(() => performance.now());
      for (let turn = 0; turn < 60; turn++) { await page.mouse.wheel(0, turn % 2 ? 400 : 6000); await page.waitForTimeout(16); }
      sample.scrollTask = await page.evaluate(async from => { await new Promise(done => setTimeout(done, 200)); return window.__report.longest(from, performance.now()); }, start);
      // Scrolling moves a window of rows; the page never holds the whole result.
      expect(await page.locator(".cx-row[data-cx-id]").count()).toBeLessThan(120);
      Object.assign(sample, await page.evaluate(async () => {
        const { step } = window.__report, host = document.querySelector("[data-cx-ready]"), grid = host.canopyx;
        await step(() => { host.querySelector(".cx-grid").scrollTop = 0; });
        const panel = await step(() => host.querySelector(".cx-row[data-cx-id] .cx-cell:nth-child(3)").click(), () => document.querySelector("dialog[open] dd"));
        await step(() => document.querySelector("dialog[open]").close());
        return { panel: panel.ms, panelTask: panel.task, sort: (await step(() => grid.sort([{ column: "path", direction: "asc" }]))).ms,
          filter: (await step(() => grid.setQuery({ filters: [{ column: "state", operator: "eq", values: ["Failed"] }] }))).ms,
          search: (await step(() => grid.setQuery({ filters: [], search: "kestrel" }))).ms };
      }));
      samples.push(sample); await page.close();
    }
    check("findings-" + rows, samples, budgets);
  });

  test(`a report of 40 grids opens its tabs and drawers within budget at ${CPU}x CPU`, { tag: "@benchmark" }, async ({ browser }) => {
    const samples = [], mounted = page => page.locator("[data-canopyx-mounted]").count();
    for (let run = 0; run < RUNS; run++) {
      const { page, heap } = await load(browser, "findings-report.html");
      await page.waitForTimeout(500);
      expect(await page.locator("[data-canopyx-host]").count()).toBe(40);
      expect(await mounted(page)).toBe(2);
      const sample = await page.evaluate(() => ({ firstRows: window.__report.firstRows, loadTask: window.__report.longest(0, performance.now()) }));
      sample.heap = await heap();
      const open = (button, panel) => page.evaluate(([button, panel]) => window.__report.step(() => document.querySelector(button).click(),
        () => document.querySelector(panel + " [data-cx-ready] .cx-row[data-cx-id]")), [button, panel]);
      const start = await page.evaluate(() => performance.now()), tab = await open("#tab-1", "#panel-1"); await page.waitForTimeout(600);
      const tabTask = await page.evaluate(from => window.__report.longest(from, performance.now()), start);
      // Only the grids near the visible area of the tab are built, not all six.
      expect(await mounted(page)).toBeLessThanOrEqual(5);
      const drawer = await open("[data-drawer=drawer-0]", "#drawer-0");
      samples.push({ ...sample, tab: tab.ms, tabTask, drawer: drawer.ms }); await page.close();
    }
    check("findings-report", samples, REPORT);
  });
});
