import fs from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { examples, openGridControl } from "./support.mjs";
import { serveExamples } from "../tools/example-server.mjs";

let server;
test.beforeAll(async () => { server = await serveExamples(examples); });
test.afterAll(async () => { await server?.close(); });

test("Office writers stay inert until first use and generate offline artifacts for every scope", async ({ page, context }, info) => {
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-10-26T15:00:00Z"));
  await page.goto(server.url + "office-export.html");
  await page.waitForSelector("[data-cx-ready]");
  expect(await page.evaluate(() => typeof globalThis.OfficeIMO)).toBe("undefined");
  await openGridControl(page, "export");
  await expect(page.locator(".cx-grid-export .cx-grid-panel button:not([hidden]) .cx-export-choice-title")).toHaveText(["Excel workbook (.xlsx)", "PDF", "CSV", "Copy to clipboard", "Print"]);
  // WebKit's offline emulation also prevents reading an ordinary in-memory Blob. Block all HTTP(S) traffic after
  // loading instead, so real export generation and artifact reads run with every network destination unavailable.
  await context.route(/^https?:/, route => route.abort("internetdisconnected"));
  for (const [format, scope, count] of [["xlsx", "filtered", 30], ["xlsx", "selected", 2], ["xlsx", "all", 60],
    ["pdf", "filtered", 30], ["pdf", "selected", 2], ["pdf", "all", 60]]) {
    const result = await page.evaluate(async ({ format, scope }) => { try {
      const grid = document.querySelector("[data-canopyx-host]").canopyx;
      await grid.setQuery({ search: "North" }); grid.setSelection(["resource-000", "resource-001"]);
      const capture = grid.prepareExport({ scope, values: "raw" }), rows = [];
      for await (const row of capture.rows()) rows.push(row);
      const progress = [], diagnostics = [], output = await grid.exportAs(format, { scope, download: false,
        includeMetadata: scope === "filtered", onProgress: value => progress.push(value), onDiagnostic: value => diagnostics.push(value) });
      if (JSON.stringify(output.diagnostics) !== JSON.stringify(diagnostics)) throw new Error("Export diagnostics differ.");
      return { bytes: [...new Uint8Array(await output.blob.arrayBuffer())], request: capture.request, rows, progress, diagnostics, fileName: output.fileName };
    } catch (error) { throw new Error(format + "/" + scope + ": " + error.name + ": " + error.message); }
    }, { format, scope });
    expect(result.rows).toHaveLength(count);
    expect(result.progress.at(-1)).toMatchObject({ phase: "ready", completed: count, total: count });
    expect(result.diagnostics.map(value => value.code)).toEqual(format === "pdf" ?
      ["PDF_NATIVE_RULE_NOT_RENDERED:usage-bar", "PDF_NATIVE_RULE_NOT_RENDERED:cost-scale", "PDF_NATIVE_RULE_NOT_RENDERED:high-usage"] : []);
    const file = info.outputPath(scope + "." + format), contract = file + ".json";
    await fs.writeFile(file, Buffer.from(result.bytes));
    await fs.writeFile(contract, JSON.stringify({ ...result.request, expectedCount: count, rows: result.rows,
      requirements: { leadingPinnedColumns: 1, outlineAndSummary: scope === "filtered", metadata: scope === "filtered", landscape: true,
        recordIdentityPattern: "Compute\\s+node\\s+\\d{2}" } }, null, 2));
    await info.attach(scope + "-" + format, { path: file });
    await info.attach(scope + "-contract", { path: contract, contentType: "application/json" });
    expect(Buffer.from(result.bytes.slice(0, format === "xlsx" ? 2 : 5)).toString()).toBe(format === "xlsx" ? "PK" : "%PDF-");
  }
  expect(errors).toEqual([]);
});

test("host-configured Office exports use the shared core and bundled PDF fonts offline", async ({ page, context }) => {
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message)); page.on("request", request => requests.push(request.url()));
  await page.goto(server.url + "office-export-shared-core.html");
  await page.waitForSelector("[data-cx-ready]");
  // The document left the core part out; the page's own officeimo.min.js filled OfficeIMO's module cache.
  expect(await page.locator("[data-canopyx-part=officeimo]").count()).toBe(0);
  await expect(page.locator("script[data-canopyx-part=office-export]")).toHaveCount(1);
  await context.route(/^https?:/, route => route.abort("internetdisconnected"));
  const heads = await page.evaluate(async () => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx, heads = [];
    for (const format of ["xlsx", "pdf"]) {
      const output = await grid.exportAs(format, { scope: "all", download: false });
      heads.push(new TextDecoder().decode(await output.blob.slice(0, 5).arrayBuffer()));
    }
    return heads;
  });
  expect(heads[0].slice(0, 2)).toBe("PK");
  expect(heads[1]).toBe("%PDF-");
  expect(requests.filter(url => url.includes("canopyx-officeimo"))).toEqual([]);
  expect(requests.filter(url => url.includes("canopyx-pdf-fonts"))).toEqual([]);
  expect(errors).toEqual([]);
});

test("the real Office writer reports progress and cancels a pending record window from the menu", async ({ page, context }) => {
  const errors = [], downloads = [];
  page.on("pageerror", error => errors.push(error.message)); page.on("download", download => downloads.push(download));
  await page.goto(server.url + "office-export.html"); await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(async () => {
    const host = document.querySelector('[data-canopyx-host]'), original = host.canopyx;
    const view = JSON.parse(JSON.stringify(original.view));
    view.id = "office-cancel"; view.source = { kind: "host" }; view.reporting = {}; delete view.rows;
    view.columns = view.columns.filter(column => ['name', 'cost'].includes(column.id));
    for (const column of view.columns) delete column.presenter;
    view.formatRules = [];
    original.destroy(); host.replaceChildren(); host.style.height = "450px";
    window.officePending = 0; window.officeAborted = false;
    const grid = CanopyX.createDataGrid(host, { view, onError: detail => { throw detail.error; }, source: {
      query(query, { signal }) {
        if (window.officeArmed && query.offset >= 1000) {
          window.officePending++;
          return new Promise((resolve, reject) => signal.addEventListener('abort', () => {
            window.officeAborted = true; reject(signal.reason);
          }, { once: true }));
        }
        return { protocol: "canopyx/2", type: "gridPage", view: query.view, revision: "office", offset: query.offset,
          total: 6000, matched: 6000, items: Array.from({ length: Math.min(query.limit, 6000 - query.offset) }, (_, index) => ({
            id: "r" + (query.offset + index), cells: { name: "Resource " + (query.offset + index), cost: index + 1 }
          })) };
      }
    } });
    await grid.ready; window.officeArmed = true;
  });
  await context.setOffline(true);
  await openGridControl(page, "export");
  const panel = page.locator('.cx-grid-export .cx-grid-panel');
  await panel.getByRole('button', { name: 'Excel workbook (.xlsx)', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.officePending)).toBeGreaterThan(0);
  await expect(panel.locator('progress')).toBeVisible();
  await expect(panel.locator('.cx-grid-delivery-status')).toHaveText('1,000 of 6,000 records');
  await panel.getByRole('button', { name: 'Cancel export', exact: true }).click();
  await expect(panel.locator('.cx-grid-delivery-status')).toHaveText('Export cancelled');
  await expect(panel.getByRole('button', { name: 'Excel workbook (.xlsx)', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.officeAborted)).toBe(true);
  expect(downloads).toHaveLength(0); expect(errors).toEqual([]);
});
