// A page that finds newer data can only be reloaded: the Reload action stays through later failures and starts the
// current data from the first row, and a cursor grid starts a new traversal instead of repeating its old step.
import { expect, test } from "@playwright/test";
import { servePage } from "./enhance-support.mjs";

const view = { protocol: "canopyx/2", type: "grid", id: "recovery", label: "Recovery", pageSize: 2, selection: "none",
  source: { kind: "host", navigation: "offset" }, columns: [{ id: "name", title: "Name", kind: "text" }] };

test.beforeEach(({ page }) => { page.errors = []; page.on("pageerror", error => page.errors.push(error.message)); });
test.afterEach(({ page }) => { expect(page.errors).toEqual([]); });

test("changed data keeps Reload through a later timeout, and Reload starts the current data from the first row", async ({ page }) => {
  await servePage(page, "<div id='host' style='height:600px'></div>");
  await page.evaluate(async view => {
    window.queries = []; let reloaded = false;
    window.grid = CanopyX.createDataGrid(document.querySelector("#host"), { view, source: { query: async query => {
      queries.push({ offset: query.offset, revision: query.revision });
      if (!reloaded && query.offset === 4) { await new Promise(resolve => setTimeout(resolve, 150)); throw new DOMException("Too slow.", "TimeoutError"); }
      // The data changes after the first page: the next window answers with a newer revision.
      const revision = !reloaded && query.offset === 0 ? "r1" : "r2";
      return { protocol: "canopyx/2", type: "gridPage", view: view.id, revision, total: 6, matched: 6, offset: query.offset, items: rows(query.offset, Math.min(query.limit, 6 - query.offset)) };
    } } });
    window.markReloaded = () => { reloaded = true; queries.length = 0; };
    function rows(offset, count) { return Array.from({ length: count }, (_, index) => ({ id: "r" + (offset + index), cells: { name: "Row " + (offset + index) } })); }
    await grid.ready;
  }, view);
  const action = page.locator(".cx-grid-retry");
  await expect(page.locator(".cx-grid-notice[data-cx-failure='timeout']")).toBeVisible();
  await expect(action).toHaveText("Reload");
  await page.evaluate(() => markReloaded());
  await action.click();
  await expect(action).toHaveCount(0);
  expect(await page.evaluate(() => queries[0])).toEqual({ offset: 0 });
  await expect(page.locator(".cx-row[data-cx-id='r0']")).toBeVisible();
});

test("a cursor page that finds newer data reloads from a new traversal", async ({ page }) => {
  await servePage(page, "<div id='host'></div>");
  await page.evaluate(async view => {
    window.queries = []; let calls = 0;
    window.grid = CanopyX.createDataGrid(document.querySelector("#host"), { view: { ...view, presentation: "paged", pageLength: 2, source: { kind: "host", navigation: "cursor" } }, source: { query: async query => {
      queries.push({ cursor: query.cursor, revision: query.revision });
      // The first page belongs to r1; every later answer comes from the newer r2.
      const revision = ++calls === 1 ? "r1" : "r2";
      return { protocol: "canopyx/2", type: "gridCursorPage", view: view.id, revision, total: 4, matched: 4, offset: query.cursor ? 2 : 0,
        nextCursor: query.cursor ? undefined : "after-2", ...(query.cursor && { previousCursor: "before-2" }),
        items: query.cursor ? [{ id: "c", cells: { name: "Gamma" } }, { id: "d", cells: { name: "Delta" } }] : [{ id: "a", cells: { name: "Alpha" } }, { id: "b", cells: { name: "Beta" } }] };
    } } });
    await grid.ready;
    await grid.nextPage().catch(() => {});
  }, view);
  const action = page.locator(".cx-grid-retry");
  await expect(action).toHaveText("Reload");
  await action.click();
  await expect(action).toHaveCount(0);
  expect(await page.evaluate(() => queries.at(-1))).toEqual({});
  await expect(page.locator(".cx-row[data-cx-id='a']")).toBeVisible();
});
