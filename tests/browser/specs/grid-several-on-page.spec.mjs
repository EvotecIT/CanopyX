// Several grids on one page: a failure, a deadline or a destroyed grid stays with its own grid, and so do menus, keys,
// announcements and saved state.
import { expect, test } from "@playwright/test";
import { servePage } from "./enhance-support.mjs";

const names = ["fails", "works", "stalls", "hidden"];

for (const runtime of ["grid", "reporting"]) test(`one grid's failure, deadline or end leaves the others working (${runtime})`, async ({ page }) => {
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await servePage(page, names.map(name => `<div id="${name}" style="height:320px${name === "hidden" ? ";display:none" : ""}"></div>`).join(""), { runtime });
  await page.evaluate(async names => {
    window.mode = {}; window.grids = {}; window.events = [];
    for (const name of names) {
      const host = document.getElementById(name);
      for (const type of ["query", "error", "select"]) host.addEventListener("canopyx:" + type, () => events.push(name + " " + type));
      grids[name] = CanopyX.createDataGrid(host, { requestTimeoutMs: name === "stalls" ? 100 : 30000,
        view: { protocol: "canopyx/2", type: "grid", id: name, label: name, pageSize: 40, selection: "multiple", search: true, stateKey: "shared-page", presentation: "paged", pageLength: 10,
          source: { kind: "host", navigation: "offset" }, columns: [{ id: "name", title: "Name", kind: "text", sortable: true, filterable: true }] },
        source: { query: async query => {
          if (mode[name] === "fail") throw new Error("Down.");
          if (mode[name] === "stall") await new Promise(() => {});
          return { protocol: "canopyx/2", type: "gridPage", view: name, revision: "r1", total: 40, matched: 40, offset: query.offset,
            items: Array.from({ length: Math.min(query.limit, 40 - query.offset) }, (_, index) => ({ id: "r" + (query.offset + index), cells: { name: name + " " + (query.offset + index) } })) };
        } } });
    }
    await Promise.all(names.map(name => grids[name].ready));
    events.length = 0;
  }, names);
  const host = name => page.locator("#" + name), live = name => host(name).locator(":scope > .cx-live");

  await page.evaluate(() => { mode.fails = "fail"; mode.stalls = "stall";
    return Promise.all([grids.fails.reload().catch(() => {}), grids.stalls.reload().catch(() => {}), grids.works.nextPage()]); });
  await expect(host("fails").locator("[data-cx-failure='failed']")).toBeVisible();
  await expect(host("stalls").locator("[data-cx-failure='timeout']")).toBeVisible();
  await expect(page.locator("#works [data-cx-failure], #hidden [data-cx-failure]")).toHaveCount(0);
  await expect(live("works")).toHaveText(""); await expect(live("hidden")).toHaveText("");
  expect((await page.evaluate(() => events.splice(0))).sort()).toEqual(["fails error", "stalls error", "works query"]);

  // An open menu and its focus stay through the other grids' recovery and end.
  const menu = host("works").locator("details.cx-columns").first();
  await menu.locator("summary").first().press("Enter");
  await expect(menu).toHaveAttribute("open", "");
  await page.evaluate(async () => { mode.fails = "ok"; await grids.fails.retry(); grids.stalls.destroy(); });
  await expect(host("fails").locator("[data-cx-failure]")).toHaveCount(0);
  await expect(menu).toHaveAttribute("open", "");
  expect(await page.evaluate(() => document.querySelector("#works").contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");

  // Keys act on the grid that has the focus.
  await host("works").locator(".cx-row[data-cx-id='r10']").focus();
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Space");
  await expect(host("works").locator(".cx-row[data-cx-id='r11']")).toBeFocused();
  expect(await page.evaluate(() => [grids.fails, grids.works, grids.hidden].map(grid => grid.getSelection()))).toEqual([[], ["r11"], []]);
  await page.keyboard.press("/");
  await expect(host("works").getByRole("searchbox")).toBeFocused();

  // One state key for the page keeps a state per view.
  await page.evaluate(async () => { await grids.fails.sort([{ column: "name", direction: "desc" }]); grids.works.saveView("Mine"); });
  expect(await page.evaluate(() => [grids.fails.getSavedViews(), grids.works.getSavedViews(), grids.works.getQuery().sort])).toEqual([[], ["Mine"], []]);
  await expect.poll(() => page.evaluate(() => ["fails", "works"].map(name => { const current = JSON.parse(sessionStorage.getItem("cx:grid:shared-page:" + name))?.current;
    return [current?.query.sort.length, current?.paging.offset]; }))).toEqual([[1, 0], [0, 10]]);

  // A grid hidden meanwhile shows its rows, not the state of a neighbour.
  await host("hidden").evaluate(element => { element.style.display = ""; });
  await expect(host("hidden").locator(".cx-row[data-cx-id='r0']")).toBeVisible();
  expect(errors).toEqual([]);
});
