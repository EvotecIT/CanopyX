// From tests/browser: node bench/shared-dataset-benchmark.mjs
import { chromium } from "@playwright/test";
import os from "node:os";
import { median } from "../specs/support.mjs";
import { COLUMNS, grid, html, open } from "../specs/shared-dataset-fixture.mjs";

const count = 50000, runs = 7;
const definitions = [grid("list"), { ...grid("ranked"), query: { sort: [{ column: "amount", direction: "desc" }] } },
  { ...grid("north"), query: { search: "North", sort: [{ column: "amount", direction: "asc" }] } }];
const makeRows = count => Array.from({ length: count }, (_, i) => ({ id: "o" + i, cells: { region: i % 2 ? "South" : "North", amount: i } }));

async function measure(browser, cpu) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
  try {
    const page = await context.newPage();
    await open(page, html(null, definitions, { script: `
      window.orders = CanopyX.defineDataset({ id: "orders", columns: ${JSON.stringify(COLUMNS)}, owned: true,
        rows: (${makeRows})(${count}) });` }));
    await page.evaluate(async () => {
      await Promise.all([...document.querySelectorAll("[data-canopyx-host]")].map(host => host.canopyx.ready));
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    const samples = await page.evaluate(async ({ runs, count }) => {
      const hosts = [...document.querySelectorAll("[data-canopyx-host]")], orders = window.orders, times = { applyTransaction: [], setRows: [] };
      let amount = -1;
      for (let run = -1; run < runs; run++) {
        const sequence = run % 2 ? ["applyTransaction", "setRows"] : ["setRows", "applyTransaction"];
        for (const api of sequence) {
          const update = { id: "o0", cells: { region: "North", amount: amount-- } };
          const rows = api === "setRows" ? [update, ...orders.getRows().slice(1)] : null;
          const start = performance.now();
          const change = await (rows ? orders.setRows(rows) : orders.applyTransaction({ update: [update] }));
          const apiMs = performance.now() - start;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const paintMs = performance.now() - start;
          if (orders.getRows().length !== count || change && change.updated[0] !== update.id ||
              hosts.some(host => host.canopyx.view.rows !== orders.getRows()) ||
              !hosts[0].querySelector('[data-cx-id="o0"]').textContent.includes(String(update.cells.amount)))
            throw new Error("The change did not reach the three views.");
          if (run >= 0) times[api].push({ apiMs, paintMs });
        }
      }
      return times;
    }, { runs, count });
    if (page.errors.length) throw new Error(page.errors.join("\n"));
    return Object.fromEntries(Object.entries(samples).map(([api, values]) => [api, {
      apiMs: median(values.map(value => value.apiMs)), paintMs: median(values.map(value => value.paintMs)), samples: values
    }]));
  } finally { await context.close(); }
}

async function memory(browser) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await open(page, html(null, [], { script: `window.makeRows = ${makeRows};` }));
    const cdp = await context.newCDPSession(page);
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576;
    };
    const baselineMiB = await heap();
    await page.evaluate(async ({ columns, definitions, count }) => {
      const rows = window.makeRows(count);
      window.orders = CanopyX.defineDataset({ id: "orders", columns, rows, owned: true });
      window.readers = definitions.map(view => {
        const host = document.createElement("div"); document.body.append(host);
        return CanopyX.createDataGrid(host, { view });
      });
      await Promise.all(window.readers.map(reader => reader.ready));
      if (window.orders.getRows() !== rows) throw new Error("Owned rows were copied.");
      await window.orders.applyTransaction({ update: [{ id: "o0", cells: { amount: -1 } }] });
    }, { columns: COLUMNS, definitions, count });
    const mountedMiB = await heap();
    await page.evaluate(async () => {
      for (const reader of window.readers) { reader.destroy(); reader.element.remove(); }
      await window.orders.remove();
      if (window.orders.getRows() !== null || window.orders.views().length || window.readers.some(reader => reader.view.rows.length))
        throw new Error("The removed definition retained rows or views.");
    });
    const removedMiB = await heap();
    if (page.errors.length) throw new Error(page.errors.join("\n"));
    return { baselineMiB, mountedMiB, removedMiB, reclaimedMiB: mountedMiB - removedMiB };
  } finally { await context.close(); }
}

const browser = await chromium.launch({ channel: process.env.CANOPYX_BROWSER_CHANNEL || undefined });
try {
  const result = { browser: browser.version(), cpu: os.cpus()[0].model, platform: os.release(), rows: count, views: definitions.length, runs, timing: {} };
  for (const cpu of [1, 4]) result.timing[cpu] = await measure(browser, cpu);
  result.heap = await memory(browser);
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
