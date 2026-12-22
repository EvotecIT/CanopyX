// A hosted source whose row count changes while a grid is in use: it grows, shrinks below the reader's page or empties. The
// accepted rows, counts, selection and exports belong to one revision until the reader reloads or the grid refreshes.
import { expect, test } from "@playwright/test";
import { servePage } from "./enhance-support.mjs";

test.beforeEach(({ page }) => { page.errors = []; page.on("pageerror", error => page.errors.push(error.message)); });
test.afterEach(({ page }) => { expect(page.errors).toEqual([]); });

/** A grid over window.data = { count, revision }; a source with refuses answers an older revision as the ASP.NET Core endpoint does. */
async function open(page, { paged, refuses = false }) {
  await servePage(page, "<div id='host' style='height:420px'></div>");
  await page.evaluate(async ({ paged, refuses }) => {
    window.data = { count: 100, revision: "r1" }; window.queries = [];
    window.change = (count, revision) => { data = { count, revision }; queries.length = 0; };
    window.grid = CanopyX.createDataGrid(document.querySelector("#host"), {
      view: { protocol: "canopyx/2", type: "grid", id: "counts", label: "Counts", pageSize: 20, selection: "multiple", ...(paged && { presentation: "paged", pageLength: 20 }),
        source: { kind: "host", navigation: "offset" }, columns: [{ id: "name", title: "Name", kind: "text" }] },
      source: { query: async query => {
        queries.push({ offset: query.offset, revision: query.revision });
        if (window.down) throw new Error("Down.");
        if (refuses && query.revision && query.revision !== data.revision) throw Object.assign(new Error("The data changed; reload the grid."), { status: 409, code: "staleRevision" });
        return { protocol: "canopyx/2", type: "gridPage", view: "counts", revision: data.revision, total: data.count, matched: data.count, offset: query.offset,
          items: Array.from({ length: Math.max(0, Math.min(query.limit, data.count - query.offset)) }, (_, index) => ({ id: "r" + (query.offset + index), cells: { name: "Row " + (query.offset + index) } })) };
      } } });
    await grid.ready;
  }, { paged, refuses });
}
const row = (page, index) => page.locator(".cx-row[data-cx-id='r" + index + "']");
const counts = page => page.evaluate(() => { const { first, last, matched, pageIndex, pageCount } = grid.getPaging();
  return { first, last, matched, pageIndex, pageCount, rowcount: document.querySelector(".cx-grid").getAttribute("aria-rowcount") }; });
const exported = page => page.evaluate(() => grid.toCsv({ scope: "all" }).then(text => text.trim().split(/\r?\n/).length - 1, error => error.message));

for (const paged of [true, false]) for (const refuses of [false, true])
  test(`a result that shrank below the reader's place offers Reload (${paged ? "paged" : "continuous"}, ${refuses ? "refused revision" : "newer page"})`, async ({ page }) => {
    await open(page, { paged, refuses });
    await page.evaluate(async () => { grid.setSelection(["r3"]); await grid.scrollToRow(45); grid.focus(); });
    await expect(row(page, 45)).toBeFocused();
    const before = await counts(page);
    await page.evaluate(async paged => {
      change(30, "r2");
      if (paged) await grid.nextPage().catch(() => {}); else document.querySelector(".cx-grid").scrollTop = 1e6;
    }, paged);
    // The accepted rows and counts stay, and an export refuses to mix them with the newer data.
    const reload = page.getByRole("button", { name: "Reload" });
    await expect(reload).toBeVisible();
    await expect(page.locator(".cx-grid-notice")).toHaveAttribute("data-cx-failure", "changed");
    expect(await counts(page)).toEqual(before);
    expect(typeof await exported(page)).toBe("string");
    await page.evaluate(() => { queries.length = 0; });
    await reload.press("Enter");
    await expect(row(page, 0)).toBeFocused();
    expect(await page.evaluate(() => queries[0])).toEqual({ offset: 0 });
    await expect(page.locator(".cx-grid-notice")).toBeHidden();
    expect(await counts(page)).toEqual({ first: 1, last: paged ? 20 : 30, matched: 30, pageIndex: 0, pageCount: paged ? 2 : 1, rowcount: "31" });
    expect(await page.evaluate(() => grid.getSelection())).toEqual(["r3"]);
    expect(await exported(page)).toBe(30);
  });

for (const paged of [true, false]) test(`refreshed counts keep the reader at the nearest row (${paged ? "paged" : "continuous"})`, async ({ page }) => {
  await open(page, { paged });
  const live = page.locator("#host > .cx-live");
  await page.evaluate(async () => { grid.setSelection(["r3"]); await grid.scrollToRow(45); grid.focus(); });
  await page.evaluate(() => { change(150, "r2"); return grid.refreshRows(); });
  await expect(row(page, 45)).toBeFocused();
  expect(await counts(page)).toEqual({ first: paged ? 41 : 1, last: paged ? 60 : 150, matched: 150, pageIndex: paged ? 2 : 0, pageCount: paged ? 8 : 1, rowcount: "151" });

  await page.evaluate(() => { change(30, "r3"); return grid.refreshRows(); });
  await expect(row(page, 29)).toBeFocused();
  expect(await counts(page)).toEqual({ first: paged ? 21 : 1, last: 30, matched: 30, pageIndex: paged ? 1 : 0, pageCount: paged ? 2 : 1, rowcount: "31" });

  await page.evaluate(() => { change(0, "r4"); return grid.refreshRows(); });
  await expect(page.getByRole("grid")).toBeFocused();
  await expect(live).toHaveText(/^No rows/);
  expect(await counts(page)).toEqual({ first: 0, last: 0, matched: 0, pageIndex: 0, pageCount: 0, rowcount: "1" });
  expect(await exported(page)).toBe(0);

  // Rows that come back retire what was said about having none.
  await page.evaluate(() => { change(5, "r5"); return grid.refreshRows(); });
  await expect(row(page, 4)).toBeVisible();
  await expect(live).toHaveText("");
  expect(await counts(page)).toEqual({ first: 1, last: 5, matched: 5, pageIndex: 0, pageCount: 1, rowcount: "6" });
  expect(await page.evaluate(() => grid.getSelection())).toEqual(["r3"]);
});

test("Retry keeps the keyboard on the notice while it fails and moves to the rows once it works", async ({ page }) => {
  await open(page, { paged: true });
  await page.evaluate(() => { window.down = true; return grid.nextPage().catch(() => {}); });
  const retry = page.getByRole("button", { name: "Retry" });
  await page.evaluate(() => { queries.length = 0; });
  await retry.press("Enter");
  await expect.poll(() => page.evaluate(() => queries.length)).toBe(1);
  await expect(retry).toBeFocused();
  await page.evaluate(() => { window.down = false; });
  await retry.press("Enter");
  await expect(row(page, 20)).toBeFocused();
});
