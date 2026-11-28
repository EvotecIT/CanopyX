import { test, expect } from "@playwright/test";
import path from "node:path";
import { viewPage, nextFrames, repo } from "./support.mjs";

// A column with columnsMenu: false (docs/data-protocol.md, the Columns menu) is left out of the Columns menu's list, its
// search and its count, while the definition, a declared view and the API still show or hide it.
const api = "document.querySelector('[data-canopyx-host]').canopyx";
const extra = Array.from({ length: 7 }, (_, i) => ({ id: "c" + (i + 1), title: "Extra " + (i + 1), kind: "text", width: 90 }));
const grid = {
  protocol: "canopyx/2", type: "grid", id: "hosts", label: "Hosts", source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single", search: true,
  columns: [{ id: "name", title: "Host", kind: "text", width: 140, linkTemplate: "/hosts/{slug}" },
    { id: "site", title: "Site", kind: "text", width: 100 }, { id: "slug", title: "Slug", kind: "text", width: 100, hidden: true, columnsMenu: false }, ...extra],
  rows: Array.from({ length: 5 }, (_, i) => ({ id: "h" + i, cells: { name: "Host " + i, site: "Site " + i, slug: "host-" + i } })),
  viewPresets: [{ id: "keys", label: "With keys", columns: ["name", "slug"] }]
};
const tree = {
  protocol: "canopyx/2", type: "view", id: "org", label: "Organisation", rowHeight: 28, pageSize: 100, selection: "single", source: { kind: "inline" },
  columns: [{ id: "name", title: "Name", kind: "text", width: 180 }, { id: "title", title: "Title", kind: "text", width: 140 },
    { id: "key", title: "Key", kind: "text", width: 100, hidden: true, columnsMenu: false }, { id: "team", title: "Team", kind: "text", width: 120 }],
  roots: [{ id: "ceo", label: "Chief", kind: "record", cells: { title: { text: "CEO" }, key: { text: "k-1" }, team: { text: "Board" } } }]
};

async function open(page, view) {
  const assets = path.join(repo, "CanopyX.Html/Assets");
  await page.route(/http:\/\/canopyx.test\/canopyx-(presets|column-groups)\.(js|css)$/, route => route.fulfill({ path: path.join(assets, path.basename(new URL(route.request().url()).pathname)) }));
  await page.route("http://canopyx.test/columns", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/columns", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(code => eval(code).ready, api);
  await nextFrames(page);
}
const headers = page => page.locator("[role=columnheader]").evaluateAll(cells => cells.filter(cell => cell.getClientRects().length).map(cell => cell.dataset.cxColumn).filter(Boolean));
const listed = page => page.locator(".cx-grid-column-choice").evaluateAll(rows => rows.map(row => row.dataset.cxColumn));
const shownChoices = page => page.locator(".cx-grid-column-choice").evaluateAll(rows => rows.filter(row => !row.hidden).map(row => row.dataset.cxColumn));

test("a grid's Columns menu leaves the column out while its search, show and hide, and reorder still work", async ({ page }) => {
  await open(page, grid);
  await page.locator(".cx-grid-columns > summary").click();
  await page.locator(".cx-grid-column-choice").first().waitFor();
  expect(await listed(page)).toEqual(["name", "site", ...extra.map(column => column.id)]);

  // Nine listed columns bring the find field; the left-out column's title finds nothing.
  const find = page.locator(".cx-grid-column-find");
  await expect(find).toBeVisible();
  await find.fill("Slug");
  expect(await shownChoices(page)).toEqual([]);
  await find.fill("Site");
  expect(await shownChoices(page)).toEqual(["site"]);
  await find.fill("");

  // Show and hide, Show all and keyboard reordering work on the listed columns and leave the helper hidden.
  await page.locator('.cx-grid-column-choice[data-cx-column="site"] input').uncheck();
  await expect.poll(() => headers(page)).not.toContain("site");
  await page.locator(".cx-grid-columns button", { hasText: "Show all" }).click();
  await expect.poll(() => headers(page)).toContain("site");
  expect(await headers(page)).not.toContain("slug");
  await page.locator('.cx-grid-column-choice[data-cx-column="site"] input').focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(async () => (await headers(page)).slice(0, 3)).toEqual(["name", "c1", "site"]);
  expect(await page.evaluate(() => document.activeElement.closest(".cx-grid-column-choice").dataset.cxColumn)).toBe("site");

  // The API shows it; the menu still leaves it out and its last-column guard counts only listed columns.
  await page.evaluate(code => { const grid = eval(code); grid.setColumnVisible("slug", true); for (const id of ["site", "c1", "c2", "c3", "c4", "c5", "c6", "c7"]) grid.setColumnVisible(id, false); }, api);
  await expect.poll(() => headers(page)).toEqual(["name", "slug"]);
  expect(await listed(page)).not.toContain("slug");
  await expect(page.locator('.cx-grid-column-choice[data-cx-column="name"] input')).toBeDisabled();
});

test("a declared view shows a column the Columns menu leaves out", async ({ page }) => {
  await open(page, grid);
  expect(await headers(page)).not.toContain("slug");
  await page.evaluate(code => eval(code).applyViewPreset("keys"), api);
  await expect.poll(() => headers(page)).toEqual(["name", "slug"]);
  await page.locator(".cx-grid-columns > summary").click();
  await page.locator(".cx-grid-column-choice").first().waitFor();
  expect(await listed(page)).not.toContain("slug");
});

test("with column groups, the menu leaves the column out of its group and a group with no other columns", async ({ page }) => {
  const columns = grid.columns.map(column => column.id === "c7" ? { ...column, columnsMenu: false } : column);
  await open(page, { ...grid, columns, viewPresets: undefined,
    columnGroups: [{ id: "place", title: "Place", columns: ["site", "slug"] }, { id: "internal", title: "Internal", columns: ["c7"] }] });
  await page.locator(".cx-grid-columns > summary").click();
  await page.locator('.cx-grid-column-choice[data-cx-group="place"]').waitFor();
  expect(await listed(page)).toEqual(["name", undefined, "site", "c1", "c2", "c3", "c4", "c5", "c6"]);
  await expect(page.locator('.cx-grid-column-choice[data-cx-group="internal"]')).toHaveCount(0);
  // Eight listed columns of ten: the find field waits for a ninth.
  await expect(page.locator(".cx-grid-column-find")).toBeHidden();
  // The group's check box hides and shows its listed column and leaves the helper hidden.
  const place = page.locator('.cx-grid-column-choice[data-cx-group="place"] input');
  await place.uncheck();
  await expect.poll(() => headers(page)).not.toContain("site");
  await place.check();
  await expect.poll(() => headers(page)).toContain("site");
  expect(await headers(page)).not.toContain("slug");
  expect(await headers(page)).toContain("c7");
});

test("a tree's Columns menu leaves the column out and keeps the tree column first", async ({ page }) => {
  await open(page, tree);
  await page.locator(".cx-grid-columns > summary").click();
  await page.locator(".cx-grid-column-choice").first().waitFor();
  expect(await listed(page)).toEqual(["name", "title", "team"]);
  await expect(page.locator('.cx-grid-column-choice[data-cx-column="name"] input')).toBeDisabled();
  await page.locator('.cx-grid-column-choice[data-cx-column="title"] input').uncheck();
  await expect.poll(() => headers(page)).not.toContain("title");
  await page.locator(".cx-grid-columns button", { hasText: "Show all" }).click();
  await expect.poll(() => headers(page)).toContain("title");
  expect(await headers(page)).not.toContain("key");
  await page.evaluate(code => eval(code).setColumnVisible("key", true), api);
  await expect.poll(() => headers(page)).toContain("key");
  expect(await listed(page)).toEqual(["name", "title", "team"]);
});

test("a tree can toggle its only listed column when the tree column is excluded", async ({ page }) => {
  const [name, title, key] = tree.columns;
  await open(page, { ...tree, columns: [{ ...name, columnsMenu: false }, title, key] });
  await page.locator(".cx-grid-columns > summary").click();
  const choice = page.getByRole("checkbox", { name: "Title", exact: true });
  await expect(choice).toBeVisible();
  expect(await listed(page)).toEqual(["title"]);
  await choice.uncheck();
  await expect.poll(() => headers(page)).toEqual(["name"]);
  await choice.check();
  await expect.poll(() => headers(page)).toEqual(["name", "title"]);
});
