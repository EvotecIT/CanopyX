// A grid mounted by the host without rows that receives linked rows later: with the cell formats part on the page the
// late cells paint links, and without it (a single-file page that cannot fetch the part) they stay plain text with one error.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { nextFrames, repo } from "./support.mjs";

const origin = "http://canopyx-late-links.test";
const assets = path.join(repo, "CanopyX.Html/Assets");
const read = name => fs.readFileSync(path.join(assets, name), "utf8");
const view = { protocol: "canopyx/2", type: "grid", id: "late", label: "Late", rowHeight: 32, pageSize: 50, selection: "single", source: { kind: "inline" },
  columns: [{ id: "name", title: "Name", kind: "text", width: 200 }, { id: "site", title: "Site", kind: "text", width: 120 }], rows: [] };
const rows = [{ id: "a", cells: { name: { value: "Server one", href: "https://example.com/one" }, site: "Lab" } },
  { id: "b", cells: { name: "Server two", site: "Office" } }];
const record = { fields: [], sections: [
  { id: "details", label: "Details", fields: ["name"] }, { id: "location", label: "Location", fields: ["site"] }
], tabs: [
  { id: "details", label: "Details", sections: ["details"] }, { id: "location", label: "Location", sections: ["location"] }
] };

// A manually mounted grid page with the runtime inline and, when asked, the cell formats part inline beside it, as a
// single-file writer embeds it. Other parts load as files; the cell formats file is never available.
async function open(page, embedCellFormats, definition = view) {
  const requests = [];
  const part = embedCellFormats ? '<script data-canopyx-part="cell-formats">' + read("canopyx-cell-formats.js") + "</script>" : "";
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Late links</title><style>' + read("canopyx-grid.css") +
    "</style><script>" + read("canopyx-grid.js") + "</script>" + part + '</head><body><div id="late" class="cx-host" data-canopyx-host data-cx-mount="manual">' +
    '<script class="cx-config" type="application/json">' + JSON.stringify(definition) + "</script></div></body></html>";
  await page.route(origin + "/**", route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", body: html });
    requests.push(name);
    if (name.includes("cell-formats") || !/^canopyx-[a-z-]+\.(?:js|css)$/.test(name)) return route.abort();
    return route.fulfill({ contentType: name.endsWith(".js") ? "text/javascript" : "text/css", body: read(name) });
  });
  await page.goto(origin + "/");
  await page.evaluate(async () => {
    window.__errors = [];
    const host = document.querySelector("#late");
    host.addEventListener("canopyx:error", event => window.__errors.push(event.detail.error.message));
    const grid = window.CanopyX.mount(host)[0];
    window.__grid = grid;
    await grid.ready;
  });
  return requests;
}
const cell = (page, row) => page.locator('[data-cx-id="' + row + '"] [aria-colindex="1"]');

test("late rows with a cell href paint links when the cell formats part is on the page", async ({ page }) => {
  const requests = await open(page, true);
  await page.evaluate(rows => window.__grid.setRows(rows), rows);
  await expect(cell(page, "a").getByRole("link", { name: "Server one" })).toHaveAttribute("href", "https://example.com/one");
  await expect(cell(page, "b")).toHaveText("Server two");
  await expect(cell(page, "b").locator("a")).toHaveCount(0);
  expect(requests.filter(name => name.includes("cell-formats"))).toEqual([]);
  expect(await page.evaluate(() => window.__errors)).toEqual([]);
});

for (const invalidPanel of [false, true]) test(`a drawer-only link recovers when another grid installs the part${invalidPanel ? " after falling back to a plain drawer" : ""}`, async ({ page }) => {
  const [name, site] = view.columns;
  const panel = invalidPanel ? { ...record, sections: [{ ...record.sections[0], fields: ["name", "missing"] }, record.sections[1]] } : record;
  const requests = await open(page, false, { ...view, record: panel, columns: [{ ...name, hidden: true }, site] });
  await page.evaluate(rows => window.__grid.setRows(rows), rows);
  await expect(cell(page, "a")).toHaveText("Lab");
  await page.evaluate(() => window.__grid.openDetails("a"));
  const drawer = page.getByRole("dialog");
  const field = drawer.locator('dd[data-cx-field="name"]');
  await expect(field).toHaveText("Server one");
  await expect(field.getByRole("link")).toHaveCount(0);
  const expectedErrors = invalidPanel ? 2 : 1;
  await expect.poll(() => page.evaluate(() => window.__errors.length)).toBe(expectedErrors);
  if (invalidPanel) expect(await page.evaluate(() => window.__errors[0])).toContain("record section details");
  for (let index = 0; index < 3; index++) {
    await page.evaluate(() => window.__grid.refresh());
    await nextFrames(page);
  }
  expect(await page.evaluate(() => window.__errors.length)).toBe(expectedErrors);
  expect(requests.filter(name => name.includes("cell-formats"))).toHaveLength(1);

  await page.addScriptTag({ content: read("canopyx-cell-formats.js") });
  await page.evaluate(async view => {
    const host = document.body.appendChild(document.createElement("div"));
    const [name, site] = view.columns;
    // A second grid can install the part before the first grid repaints.
    await CanopyX.createDataGrid(host, {
      view: { ...view, id: "second", columns: [{ ...name, linkTemplate: "/servers/{name}" }, site] }
    }).ready;
    window.__grid.refresh();
  }, view);
  await expect(field.getByRole("link", { name: "Server one" })).toHaveAttribute("href", "https://example.com/one");
  expect(await page.evaluate(() => window.__errors.length)).toBe(expectedErrors);
  expect(requests.filter(name => name.includes("cell-formats"))).toHaveLength(1);
});

test("retry loads the cell formats file after a transient failure", async ({ page }) => {
  const initialRequests = await open(page, false, { ...view, record });
  await page.evaluate(rows => window.__grid.setRows(rows), rows);
  await expect.poll(() => page.evaluate(() => window.__errors.length)).toBe(1);
  await page.evaluate(rows => window.__grid.setRows(rows.map(row => ({ ...row, cells: { ...row.cells, site: row.cells.site + "!" } }))), rows);
  await expect(cell(page, "a")).toHaveText("Server one");
  await expect(cell(page, "a").getByRole("link")).toHaveCount(0);
  await page.evaluate(() => window.__grid.openDetails("a"));
  const drawer = page.getByRole("dialog"), field = drawer.locator('dd[data-cx-field="name"]');
  const tab = drawer.getByRole("tab", { name: "Details" });
  await expect(field).toHaveText("Server one");
  await expect(field.getByRole("link")).toHaveCount(0);
  await tab.focus();
  expect(initialRequests.filter(name => name.includes("cell-formats"))).toHaveLength(1);
  let requests = 0;
  await page.route(origin + "/canopyx-cell-formats.js", route => {
    requests++;
    return route.fulfill({ contentType: "text/javascript", body: read("canopyx-cell-formats.js") });
  });
  await page.evaluate(() => window.__grid.retry());
  expect(requests).toBe(1);
  await expect(cell(page, "a").getByRole("link", { name: "Server one" })).toHaveAttribute("href", "https://example.com/one");
  await expect(field.getByRole("link", { name: "Server one" })).toHaveAttribute("href", "https://example.com/one");
  await expect(tab).toBeFocused();
  expect(await page.evaluate(() => window.__errors.length)).toBe(1);
});
