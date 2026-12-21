// A report with many grids in tabs and drawers (docs/large-data.md): grids that are not shown cost nothing but their markup,
// and grids shown together are built one per task, so the page can paint and answer input between them.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo } from "./support.mjs";

const assets = path.join(repo, "CanopyX.Html/Assets");
const columns = [{ id: "name", title: "Name", kind: "text", width: 180 }, { id: "path", title: "Path", kind: "text", width: 240 }];
const view = id => ({ protocol: "canopyx/2", type: "grid", id, label: "Findings " + id, source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single", columns,
  rows: Array.from({ length: 40 }, (_, i) => ({ id: "r" + i, cells: { name: "Finding " + i, path: "/data/" + id + "/" + i } })) });
const host = (id, config = JSON.stringify(view(id))) => `<div id="${id}" class="cx-host" data-canopyx-host data-cx-mount="visible" data-cx-height="160px"><script type="application/json" class="cx-config">${config}</script></div>`;
const hosts = (prefix, count) => Array.from({ length: count }, (_, i) => host(prefix + i)).join("");
const mounted = page => page.evaluate(() => [...document.querySelectorAll("[data-canopyx-mounted]")].map(host => host.id));

async function open(page, body) {
  await page.addInitScript(() => {
    window.parsed = []; window.batches = [];
    const parse = JSON.parse;
    JSON.parse = function (text, ...rest) { window.parsed.push(String(text).slice(0, 200)); return parse.call(this, text, ...rest); };
    // Records are delivered after the task that made them, so one batch holds the hosts that were mounted in one task.
    new MutationObserver(records => {
      const ids = [...new Set(records.filter(record => record.target.hasAttribute("data-canopyx-mounted")).map(record => record.target.id))];
      if (ids.length) { window.batches.push(ids); window.onBatch?.(ids); }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-canopyx-mounted"] });
  });
  await page.route("http://canopyx.test/assets/**", route => {
    const file = path.join(assets, path.basename(new URL(route.request().url()).pathname));
    return fs.existsSync(file) ? route.fulfill({ contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
  await page.route("http://canopyx.test/page", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>Report</title><link rel="stylesheet" href="assets/canopyx-grid.css"><script src="assets/canopyx-grid.js"></script></head><body class="cx-page" style="margin:0">${body}</body></html>` }));
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("http://canopyx.test/page");
}

test("grids in closed tabs and drawers are neither built nor read until they are shown", async ({ page }) => {
  await open(page, `<section id="open">${hosts("open-", 2)}</section>
    ${Array.from({ length: 5 }, (_, tab) => `<section id="tab-${tab}" hidden>${hosts("tab-" + tab + "-", 6)}</section>`).join("")}
    ${Array.from({ length: 8 }, (_, i) => `<dialog id="drawer-${i}">${host("drawer-grid-" + i)}</dialog>`).join("")}`);
  await expect(page.locator("#open [data-cx-ready]")).toHaveCount(2);
  await page.waitForTimeout(200);
  expect(await mounted(page)).toEqual(["open-0", "open-1"]);
  expect(await page.evaluate(() => window.parsed.filter(text => /"id":"(tab|drawer)/.test(text)))).toEqual([]);
  expect(await page.locator(":is([hidden],dialog) .cx-row").count()).toBe(0);
  await page.evaluate(() => document.getElementById("drawer-3").showModal());
  await expect(page.locator("#drawer-grid-3[data-cx-ready] .cx-row[data-cx-id]").first()).toBeVisible();
  expect(await mounted(page)).toEqual(["open-0", "open-1", "drawer-grid-3"]);
});

test("grids shown together are built one per task, in order", async ({ page }) => {
  await open(page, `<section id="tab" hidden>${hosts("grid-", 4)}</section>`);
  await page.evaluate(() => { document.getElementById("tab").hidden = false; });
  await expect(page.locator("#tab [data-cx-ready]")).toHaveCount(4);
  expect(await page.evaluate(() => window.batches)).toEqual([["grid-0"], ["grid-1"], ["grid-2"], ["grid-3"]]);
});

test("a waiting grid that leaves the page before its turn is not built, and a broken one does not hold up the rest", async ({ page }) => {
  await open(page, `<section id="tab" hidden>${host("broken", "{not json")}${hosts("grid-", 3)}</section>`);
  await page.evaluate(() => {
    window.onBatch = ids => { if (ids.includes("grid-0")) { window.taken = document.getElementById("grid-1"); window.taken.remove(); } };
    document.getElementById("tab").hidden = false;
  });
  await expect(page.locator("#grid-0[data-cx-ready]")).toBeAttached();
  await expect(page.locator("#grid-2[data-cx-ready]")).toBeAttached();
  expect(await page.evaluate(() => window.taken.hasAttribute("data-canopyx-mounted"))).toBe(false);
  // Put back, it is watched again and gets its turn.
  await page.evaluate(() => document.getElementById("tab").append(window.taken));
  await expect(page.locator("#grid-1[data-cx-ready]")).toBeAttached();
});
