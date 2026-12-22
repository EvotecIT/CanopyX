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

async function open(page, body, { withoutScrollMargin = false } = {}) {
  // Browsers without scrollMargin watch a host against its scrolling panel and, through a second observer, the window.
  if (withoutScrollMargin) await page.addInitScript(() => { delete IntersectionObserver.prototype.scrollMargin; });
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

test("grids of a tab that is hidden again before their turn are not built, and are when it opens once more", async ({ page }) => {
  await open(page, `<section id="tab" hidden>${hosts("grid-", 3)}</section><section id="after" hidden>${host("last")}</section>`);
  await page.evaluate(() => {
    window.onBatch = ids => { if (ids.includes("grid-0")) document.getElementById("tab").hidden = true; };
    document.getElementById("tab").hidden = document.getElementById("after").hidden = false;
  });
  // The last grid waits behind the hidden ones, so the queue has passed them once it is built.
  await expect(page.locator("#last[data-cx-ready]")).toBeAttached();
  expect(await mounted(page)).toEqual(["grid-0", "last"]);
  await page.evaluate(() => { window.onBatch = null; document.getElementById("tab").hidden = false; });
  await expect(page.locator("#tab [data-cx-ready]")).toHaveCount(3);
});

test("grids of a section that closes before their turn are not built, and are when it opens once more", async ({ page }) => {
  // A browser can keep the boxes of a closed section's content, so having one does not make a grid visible.
  await open(page, `<details id="more"><summary>More</summary>${hosts("grid-", 3)}</details><section id="after" hidden>${host("last")}</section>`);
  await page.evaluate(() => {
    window.onBatch = ids => { if (ids.includes("grid-0")) document.getElementById("more").open = false; };
    document.getElementById("more").open = true; document.getElementById("after").hidden = false;
  });
  await expect(page.locator("#last[data-cx-ready]")).toBeAttached();
  expect((await mounted(page)).sort()).toEqual(["grid-0", "last"]);
  await page.evaluate(() => { window.onBatch = null; document.getElementById("more").open = true; });
  await expect(page.locator("#more [data-cx-ready]")).toHaveCount(3);
});

// These tests hold the queue's next turn until the observers have reported, so the outcome does not depend on their order.
// Without scrollMargin the panel's observer and the window's see a host separately.
async function hold(page) {
  await page.addInitScript(() => {
    window.held = []; window.holding = true; window.seen = [];
    const wait = window.setTimeout;
    window.setTimeout = (run, delay, ...rest) => window.holding && !delay ? window.held.push(run) : wait(run, delay, ...rest);
    window.release = () => { window.holding = false; while (window.held.length) window.held.shift()(); };
    // Each report is noted after the runtime has handled it.
    window.IntersectionObserver = new Proxy(IntersectionObserver, { construct: (Observer, [report, options]) => new Observer((entries, observer) => {
      report(entries, observer);
      for (const entry of entries) {
        const seen = entry.target.id + (entry.isIntersecting ? " in" : " out");
        window.seen.push(seen, ...(options.root ? [seen + " of " + options.root.id] : []));
      }
    }, options) });
  });
}
const reports = (page, what) => expect.poll(() => page.evaluate(what => window.seen.filter(entry => entry === what).length, what));
const release = page => page.evaluate(() => window.release());
const panel = (id, inner) => `<div id="${id}" style="height:200px;overflow-y:auto">${inner}</div>`;

test("a visible fixed grid keeps its turn when only its scrolling panel reports it outside", async ({ page }) => {
  await hold(page);
  await open(page, `<style>#fixed{position:fixed;top:600px;left:0;width:300px}</style>${host("first")}<section id="tab" hidden>
    ${panel("panel", `<div style="height:900px"></div>${host("fixed")}`)}</section>`, { withoutScrollMargin: true });
  await expect.poll(() => mounted(page)).toEqual(["first"]);
  await page.evaluate(() => { document.getElementById("tab").hidden = false; });
  await reports(page, "fixed in").toBe(1); await reports(page, "fixed out of panel").toBe(1);
  await release(page);
  await expect(page.locator("#fixed[data-cx-ready]")).toBeAttached();
});

for (const what of ["host", "panel"]) test(`a waiting grid is not built once its ${what} has left the visible area`, async ({ page }) => {
  await hold(page);
  await open(page, `${host("first")}<section id="tab" hidden>${panel("panel", `<div id="gap"></div>${host("late")}`)}</section>
    <div style="position:absolute;top:400px;width:600px">${panel("other", `<div id="end" hidden>${host("last")}</div>`)}</div>`, { withoutScrollMargin: true });
  await expect.poll(() => mounted(page)).toEqual(["first"]);
  await page.evaluate(() => { window.seen = []; document.getElementById("tab").hidden = false; });
  await reports(page, "late in").toBe(2);
  await page.evaluate(what => { window.seen = [];
    if (what === "host") document.getElementById("gap").style.height = "5000px"; else document.getElementById("panel").style.marginTop = "5000px"; }, what);
  await reports(page, what === "host" ? "late out" : "panel out").toBeGreaterThan(0); await reports(page, "late out").toBeGreaterThan(0);
  // A grid queued last is built after every grid still waiting.
  await page.evaluate(() => { document.getElementById("end").hidden = false; });
  await reports(page, "last in").toBeGreaterThan(0); await release(page);
  await expect(page.locator("#last[data-cx-ready]")).toBeAttached();
  expect(await mounted(page)).toEqual(["first", "last"]);
  await page.locator("#panel").scrollIntoViewIfNeeded(); await page.evaluate(() => { const panel = document.getElementById("panel"); panel.scrollTop = panel.scrollHeight; });
  await expect(page.locator("#late[data-cx-ready]")).toBeAttached();
});

test("a waiting grid that a smaller window leaves out of reach is not built before the new observer reports", async ({ page }) => {
  await hold(page);
  await open(page, `${host("first")}<section id="tab" hidden><div style="position:absolute;top:1200px;width:600px">${host("late")}</div></section>`);
  await expect.poll(() => mounted(page)).toEqual(["first"]);
  await page.evaluate(() => { document.getElementById("tab").hidden = false; });
  await reports(page, "late in").toBe(1);
  // The turn comes straight after the runtime has replaced its observer for the new window height.
  await page.evaluate(() => addEventListener("resize", () => { window.release(); window.after = [...document.querySelectorAll("[data-canopyx-mounted]")].map(host => host.id); }, { once: true }));
  await page.setViewportSize({ width: 1200, height: 600 });
  await expect.poll(() => page.evaluate(() => window.after)).toEqual(["first"]);
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(page.locator("#late[data-cx-ready]")).toBeAttached();
});
