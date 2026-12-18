// An offset page that finds newer data can only be reloaded: the Reload action stays through later failures and starts the
// current data from the first row. A cursor page retries its own step (grid-cursor.spec.mjs).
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

test("a page request that fails after changed data still reloads the current data from the first row", async ({ page }) => {
  await servePage(page, "<div id='host'></div>");
  await page.evaluate(async view => {
    window.queries = []; let reloaded = false;
    window.grid = CanopyX.createDataGrid(document.querySelector("#host"), { view: { ...view, presentation: "paged", pageLength: 2 }, source: { query: async query => {
      queries.push({ offset: query.offset, revision: query.revision });
      // The second page finds newer data; the third page then misses its deadline.
      if (!reloaded && query.offset === 4) throw new DOMException("Too slow.", "TimeoutError");
      const revision = !reloaded && query.offset === 0 ? "r1" : "r2";
      return { protocol: "canopyx/2", type: "gridPage", view: view.id, revision, total: 6, matched: 6, offset: query.offset,
        items: Array.from({ length: Math.min(query.limit, 6 - query.offset) }, (_, index) => ({ id: "r" + (query.offset + index), cells: { name: "Row " + (query.offset + index) } })) };
    } } });
    window.markReloaded = () => { reloaded = true; queries.length = 0; };
    await grid.ready;
    await grid.goToPage(1).catch(() => {});
    await grid.goToPage(2).catch(() => {});
  }, view);
  const action = page.locator(".cx-grid-retry");
  await expect(page.locator(".cx-grid-notice[data-cx-failure='timeout']")).toBeVisible();
  await expect(action).toHaveText("Reload");
  await page.evaluate(() => markReloaded());
  await action.click();
  await expect(action).toHaveCount(0);
  expect(await page.evaluate(() => queries[0])).toEqual({ offset: 0 });
});
