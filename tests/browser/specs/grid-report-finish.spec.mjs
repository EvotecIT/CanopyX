// What a reader meets in a report's grid: long values, empty and failed results, translated labels, phone controls and focus rings.
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo, viewPage } from "./support.mjs";
import de from "../../../JavaScript/locales/de.mjs";

const LONG_PATH = "\\\\files.example.test\\finance$\\reports\\2026\\quarterly-summary\\settings.config";
const LONG_NAME = "CN=svc-reporting,OU=Service Accounts,OU=Administration,DC=corp,DC=example,DC=test";
const column = (id, title, extra) => ({ id, title, kind: "text", width: 150, sortable: true, filterable: true, ...extra });
function report(change = {}) {
  return { protocol: "canopyx/2", type: "grid", id: "findings", label: "Findings", noun: "findings", source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single", search: true, rowAction: "details",
    columns: [column("name", "Check", { rowHeader: true }), column("area", "Area"), column("host", "Host"), column("found", "First found"), column("changed", "Last changed"), column("path", "Path"),
      column("dn", "Distinguished name"), column("owner", "Owner"), column("ticket", "Ticket"), column("note", "What was found")],
    rows: Array.from({ length: 30 }, (_, i) => ({ id: "f" + i, cells: { name: "Access check " + i, area: "Identity", host: "server-" + i + ".example.test", found: "2026-01-02 10:00", changed: "2026-03-04 11:00",
      path: LONG_PATH, dn: LONG_NAME, owner: "Team willow", ticket: "INC-" + (1000 + i), note: "The setting differs from the baseline." } })),
    reporting: { groupable: true, columnReorder: true, responsive: true }, tools: { columns: true, exports: ["csv"], columnMenus: true }, ...change };
}
async function open(page, view = report(), { width = 1440, script = "", height = 800 } = {}) {
  await page.setViewportSize({ width, height });
  const body = viewPage(view).replace("</script></head>", ";" + script + "</script></head>").replace('class="cx-host"', 'class="cx-host" style="height:600px"');
  await page.route("http://canopyx.test/", route => route.fulfill({ contentType: "text/html", body }));
  await page.goto("http://canopyx.test/");
}
const ready = page => expect(page.locator("[data-cx-ready] .cx-row[data-cx-id]").first()).toBeVisible();
const layout = page => page.locator(".cx-hcell").evaluateAll(cells => cells.map(cell => cell.dataset.cxColumn + ":" + Math.round(cell.getBoundingClientRect().width)));

test("long paths and names in the record panel can wrap after a separator and copy unchanged", async ({ page }) => {
  await open(page); await ready(page);
  await page.locator('.cx-row[data-cx-id="f1"]').focus(); await page.keyboard.press("Enter");
  const value = id => page.locator(`dialog dd[data-cx-field="${id}"] .cx-drawer-text`);
  await expect(value("path")).toHaveText(LONG_PATH);
  expect(await value("path").evaluate(element => element.textContent)).toBe(LONG_PATH);
  // Each break follows a separator, so a line never ends inside a folder name.
  const before = await value("path").evaluate(element => [...element.querySelectorAll("wbr")].map(mark => mark.previousSibling.data.slice(-1)));
  expect(before.length).toBeGreaterThan(5); expect(before.every(end => "\\.".includes(end))).toBe(true);
  expect(await value("dn").locator("wbr").count()).toBeGreaterThan(3);
  expect(await value("note").locator("wbr").count()).toBe(0);
});

for (const rich of [false, true]) test(`long values wrap after a separator in a tree's ${rich ? "record panel" : "details"}`, async ({ page }) => {
  await open(page, { protocol: "canopyx/2", type: "view", id: "folders", label: "Folders", source: { kind: "inline" }, columns: [column("name", "Folder"), column("path", "Path")],
    ...(rich ? { record: { fields: [{ id: "origin", title: "Origin" }] } } : {}), roots: [{ id: "one", label: "One", cells: { path: LONG_PATH }, ...(rich ? { fields: { origin: LONG_NAME } } : {}) }] });
  await expect(page.locator("[data-cx-ready]")).toBeVisible();
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.openDetails("one"));
  for (const [id, text] of [["path", LONG_PATH], ...(rich ? [["origin", LONG_NAME]] : [])]) {
    const value = page.locator(`.cx-drawer dd[data-cx-field="${id}"] .cx-drawer-text`);
    await expect(value).toHaveText(text); expect(await value.locator("wbr").count()).toBeGreaterThan(3);
  }
});

test("a result without rows keeps the columns and their widths", async ({ page }) => {
  await open(page); await ready(page);
  const before = await layout(page);
  await page.locator(".cx-search-input").fill("nothing matches this");
  await expect(page.locator(".cx-grid-notice.cx-state")).toBeVisible();
  expect(await layout(page)).toEqual(before);
  await page.locator(".cx-search-input").fill(""); await ready(page);
  expect(await layout(page)).toEqual(before);
});

test("a column added while the result is empty gets a width of its own", async ({ page }) => {
  const part = name => fs.readFileSync(path.join(repo, "CanopyX.Html/Assets", name), "utf8");
  await open(page, report({ calculatedColumnsEditable: true }), { script: part("canopyx-calculations.js") + ";" + part("canopyx-values.js") }); await ready(page);
  await page.locator(".cx-search-input").fill("nothing matches this"); await expect(page.locator(".cx-grid-notice.cx-state")).toBeVisible();
  const widths = await page.evaluate(async () => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    await grid.setCalculatedColumns([{ id: "twice", title: "Twice", kind: "number", expression: "1 + 1" }]);
    return [grid.autoFitColumn("twice").width, ...grid.getState().columns.map(column => column.width)];
  });
  expect(widths.every(width => Number.isFinite(width) && width > 0)).toBe(true);
});

test("loading and failure leave the group bar above the header, and a failure's long path can wrap", async ({ page }) => {
  const view = report({ source: { kind: "host" } }); delete view.rows;
  await open(page, view, { script: `window.fail=null;CanopyX.configure("findings",{source:{query:()=>new Promise((_,reject)=>{window.fail=()=>reject(new Error(${JSON.stringify("Cannot read " + LONG_PATH)}))})}})` });
  const above = () => page.evaluate(() => document.querySelector(".cx-groupbar").getBoundingClientRect().bottom <= document.querySelector(".cx-hrow").getBoundingClientRect().top + 1);
  await expect(page.locator(".cx-groupbar")).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!window.fail)).toBe(true);
  expect(await above()).toBe(true);
  await page.evaluate(() => window.fail());
  const reason = page.locator(".cx-state-failed p");
  await expect(reason).toContainText(LONG_PATH); expect(await above()).toBe(true);
  expect(await reason.locator("wbr").count()).toBeGreaterThan(5);
});

for (const width of [900, 390, 320]) test(`the Columns panel shows whole names beside translated notes at ${width}px`, async ({ page }) => {
  await open(page, report({ labels: de }), { width }); await ready(page);
  await page.locator(".cx-grid-columns > summary").click();
  const notes = page.locator(".cx-grid-column-note"); await expect(notes.first()).toBeVisible();
  const cut = await page.locator(".cx-grid-column-name").evaluateAll(names => names.filter(name => name.scrollWidth > name.clientWidth + 1).map(name => name.textContent));
  expect(cut).toEqual([]);
  if (width < 640) expect(await notes.evaluateAll(all => all.filter(note => note.scrollWidth > note.clientWidth + 1).length)).toBe(0);
  // The checkbox carries the note, so a screen reader hears why a chosen column is not in the table.
  const hidden = page.locator('.cx-grid-column-choice[data-cx-column="note"]');
  await expect(hidden.locator("input")).toHaveAttribute("aria-description", await hidden.locator(".cx-grid-column-note").textContent());
});

test("a phone hides hints that need a mouse or a keyboard and keeps the group bar once rows are grouped", async ({ page }) => {
  await open(page, report(), { width: 390 }); await ready(page);
  await expect(page.locator(".cx-groupbar")).toBeHidden();
  await expect(page.locator(".cx-search kbd")).toBeHidden();
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.setGroupBy([{ column: "area", direction: "asc" }]));
  await expect(page.locator(".cx-groupbar .cx-gchip")).toBeVisible();
});

test("phone controls in the header and the panels are at least 44 pixels", async ({ page }) => {
  await open(page, report(), { width: 390 }); await ready(page);
  const small = scope => page.locator(scope).evaluateAll(roots => roots.flatMap(root => [...root.querySelectorAll('button,select,summary,input:not([type="checkbox"])')])
    .filter(control => control.checkVisibility({ visibilityProperty: true })).map(control => ({ name: control.className || control.tagName, box: control.getBoundingClientRect() }))
    .filter(({ box }) => box.width < 43.5 || box.height < 43.5).map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`));
  // The header's drag grip is 24 pixels; the Columns panel below reorders with full-size handles.
  expect((await small(".cx-hrow")).filter(name => !name.startsWith("cx-column-move "))).toEqual([]);
  expect(await small(".cx-toolbar > :not(.cx-search)")).toEqual([]);
  await page.locator(".cx-grid-columns > summary").click(); await expect(page.locator(".cx-grid-column-find")).toBeVisible();
  expect(await small(".cx-grid-columns > .cx-grid-panel")).toEqual([]);
  await page.keyboard.press("Escape");
  await page.locator(".cx-grid-filters > summary").click(); await expect(page.locator(".cx-grid-filter-form")).toBeVisible();
  expect(await small(".cx-grid-filter-form")).toEqual([]);
  const [form, sheet] = await page.evaluate(() => [".cx-grid-filter-form", ".cx-grid-filters > .cx-fb"].map(name => document.querySelector(name).clientWidth));
  expect(sheet - form).toBeLessThanOrEqual(2);
});

for (const width of [900, 390]) test(`focus rings stay inside boxes that clip at ${width}px`, async ({ page }) => {
  await open(page, report({ record: { sections: [{ id: "finding", label: "Finding", fields: ["note", "path"] }] } }), { width }); await ready(page);
  // How far the focused control's ring reaches past the nearest ancestor that clips it.
  const cut = () => page.evaluate(() => {
    const element = document.activeElement, style = getComputedStyle(element), box = element.getBoundingClientRect(), reach = Math.max(0, parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth));
    if (style.outlineStyle === "none") return "no ring on " + element.className;
    let clip = element.parentElement; while (clip && getComputedStyle(clip).overflow === "visible") clip = clip.parentElement;
    const edge = clip.getBoundingClientRect();
    return Math.max(edge.left - box.left + reach, box.right + reach - edge.right, edge.top - box.top + reach, box.bottom + reach - edge.bottom) > .5 ? "cut ring on " + element.className : "";
  });
  const menu = page.locator('.cx-hcell[data-cx-column="name"] button[aria-haspopup]');
  await page.keyboard.press("Tab"); await menu.focus(); expect(await cut()).toBe("");
  await page.keyboard.press("Enter"); await expect(page.locator(".cx-column-menu")).toBeVisible();
  await page.keyboard.press("ArrowDown"); expect(await cut()).toBe("");
  await page.keyboard.press("Escape");
  await page.locator('.cx-row[data-cx-id="f1"]').focus(); await page.keyboard.press("F2");
  await page.locator('.cx-row[data-cx-id="f1"] .cx-hidden-fields').focus(); expect(await cut()).toBe("");
  await page.locator('.cx-row[data-cx-id="f1"]').focus(); await page.keyboard.press("Enter");
  await expect(page.locator("dialog .cx-record-toggle").first()).toBeVisible();
  await page.keyboard.press("Tab"); await page.locator("dialog .cx-record-toggle").first().focus(); expect(await cut()).toBe("");
});

test("opening a record panel reads every theme token before it writes one", async ({ page }) => {
  await open(page); await ready(page);
  await page.locator('.cx-row[data-cx-id="f1"]').focus(); await page.keyboard.press("Enter");
  await expect(page.locator("dialog[open]")).toBeVisible(); await page.keyboard.press("Escape"); await expect(page.locator("dialog[open]")).toHaveCount(0);
  // A computed style is live: a read after a write recalculates the page's styles, which a large report pays for every token.
  await page.evaluate(() => {
    const { getPropertyValue, setProperty } = CSSStyleDeclaration.prototype, found = window.tokens = { writes: 0, turns: 0 }; let last = "";
    const token = name => name.startsWith("--cx-") || name.startsWith("--hfx-");
    CSSStyleDeclaration.prototype.getPropertyValue = function (name) { if (token(name)) { if (last === "write") found.turns++; last = "read"; } return getPropertyValue.call(this, name); };
    CSSStyleDeclaration.prototype.setProperty = function (name, ...rest) { if (token(name)) { found.writes++; last = "write"; } return setProperty.call(this, name, ...rest); };
  });
  await page.keyboard.press("Enter"); await expect(page.locator("dialog[open]")).toBeVisible();
  const { writes, turns } = await page.evaluate(() => window.tokens);
  expect(writes).toBeGreaterThan(40); expect(turns).toBeLessThan(10);
});
