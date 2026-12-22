// A grid as tall as its rows scrolls with the page: its header stays in view, and the keyboard keeps the focused row in view.
import { test, expect } from "@playwright/test";
import { viewPage, nextFrames, openExample } from "./support.mjs";
import { servePage } from "./enhance-support.mjs";

const letters = ["a", "b", "c", "d", "e", "f"];
const view = count => ({ protocol: "canopyx/2", type: "grid", id: "g", label: "Rows", rowHeight: 34, pageSize: 200, selection: "none", search: false,
  source: { kind: "inline" }, columns: letters.map(id => ({ id, title: "Column " + id, kind: "text", width: 200 })),
  rows: Array.from({ length: count }, (_, index) => ({ id: "r" + String(index).padStart(2, "0"), cells: Object.fromEntries(letters.map(id => [id, id + index])) })) });

async function open(page, html) {
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await nextFrames(page);
}
const tall = style => viewPage(view(40)).replace('<div class="cx-host"', '<div style="height:300px">Before</div><div class="cx-host" style="height:auto;max-height:none;' + (style || "") + '"')
  .replace("</body>", '<div style="height:1200px">After</div></body>');
const headTop = page => page.locator(".cx-head").evaluate(element => Math.round(element.getBoundingClientRect().top));

test("the header of a grid as tall as its rows stays in view while the page scrolls past it", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 600 });
  await open(page, tall());
  await page.evaluate(() => scrollTo(0, 800));
  await expect.poll(() => headTop(page)).toBe(0);
  // The end of the grid takes its header along, above the last row.
  await page.evaluate(() => scrollTo(0, 2400));
  await expect.poll(() => headTop(page)).toBeLessThan(0);
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => headTop(page)).toBeGreaterThan(300);
});

test("a page with a bar at the top states its height and the header stays below it", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 600 });
  await open(page, tall("--cx-sticky-top:56px"));
  await page.evaluate(() => scrollTo(0, 800));
  await expect.poll(() => headTop(page)).toBe(56);
});

test("the header returns to its rows when a filter leaves fewer than the page has scrolled past", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 600 });
  await open(page, tall());
  await page.evaluate(() => scrollTo(0, 800));
  await expect.poll(() => headTop(page)).toBe(0);
  await page.evaluate(() => { const grid = document.querySelector("[data-canopyx-host]").canopyx;
    return grid.setQuery({ ...grid.getQuery(), filters: [{ column: "a", operator: "eq", values: ["a7"] }] }); });
  await expect.poll(() => page.evaluate(() => { const box = selector => document.querySelector(selector).getBoundingClientRect();
    return box(".cx-row[data-cx-id]").top >= box(".cx-head").bottom - 1 && box(".cx-head").top >= box(".cx-grid").top - 1; })).toBe(true);
});

test("arrow keys keep the focused row in view below the header", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 600 });
  await open(page, tall());
  await page.locator('.cx-row[data-cx-id="r00"]').focus();
  const place = () => page.evaluate(() => {
    const row = document.activeElement.closest(".cx-row").getBoundingClientRect(), head = document.querySelector(".cx-head").getBoundingClientRect();
    return row.top >= head.bottom - 1 && row.bottom <= innerHeight + 1;
  });
  for (let index = 0; index < 30; index++) await page.keyboard.press("ArrowDown");
  await expect(page.locator('.cx-row[data-cx-id="r30"]')).toBeFocused();
  await expect.poll(place).toBe(true);
  for (let index = 0; index < 20; index++) await page.keyboard.press("ArrowUp");
  await expect(page.locator('.cx-row[data-cx-id="r10"]')).toBeFocused();
  await expect.poll(place).toBe(true);
});

test("pinned columns of a right-to-left grid cast their shadow towards the scrolled side", async ({ page }) => {
  await openExample(page, "rtl-grid.html");
  const shadow = side => page.locator('.cx-row[data-cx-id="doc-0"] .cx-pin-edge[data-cx-pin="' + side + '"]').evaluate(cell => getComputedStyle(cell).boxShadow.match(/-?\d+px/)?.[0] ?? "none");
  await expect.poll(() => shadow("left")).toBe("none");
  await expect.poll(() => shadow("right")).toBe("4px");
  await page.locator(".cx-grid").evaluate(grid => { grid.scrollLeft = -5000; });
  await expect.poll(() => shadow("left")).toBe("-4px");
  await expect.poll(() => shadow("right")).toBe("none");
});

for (const panel of [false, true]) test(`the header stays in view when other grids of the ${panel ? "panel" : "page"} shrink, show, hide or leave`, async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await servePage(page, "<main" + (panel ? " style='height:500px;overflow:auto'" : "") + ">" + ["first", "tab", "last"].map(id => `<div id="${id}" style="height:auto;max-height:none"></div>`).join("") + "<div style='height:3000px'></div></main>");
  await page.evaluate(async view => {
    document.querySelector("#tab").style.display = "none"; window.grids = {}; window.count = 12;
    for (const id of ["first", "tab", "last"]) {
      grids[id] = CanopyX.createDataGrid(document.getElementById(id), { view: { ...view, id, rows: undefined, source: { kind: "host", navigation: "offset" } }, source: { query: async query => {
        const total = id === "first" ? count : 40;
        return { protocol: "canopyx/2", type: "gridPage", view: id, revision: "r" + total, total, matched: total, offset: query.offset, items: view.rows.slice(query.offset, total) };
      } } });
      await grids[id].ready;
    }
    // How far the header is from its place: the top edge of the page or panel, within the grid. One scrolled past counts as in place.
    window.gap = id => {
      const panel = document.querySelector("main"), edge = getComputedStyle(panel).overflowY === "auto" ? panel.getBoundingClientRect().top : 0;
      const host = document.getElementById(id), grid = host.querySelector(".cx-grid").getBoundingClientRect();
      return grid.bottom < edge + 100 ? 0 : Math.round(host.querySelector(".cx-head").getBoundingClientRect().top - Math.max(edge, grid.top));
    };
    window.into = id => { const scroller = getComputedStyle(document.querySelector("main")).overflowY === "auto" ? document.querySelector("main") : document.scrollingElement;
      scroller.scrollTop += document.getElementById(id).querySelector(".cx-grid").getBoundingClientRect().top + 500; };
  }, view(40));
  const settled = async (id, step) => { await nextFrames(page); await expect.poll(() => page.evaluate(id => gap(id), id), step).toBe(0); };
  await page.evaluate(() => into("last")); await settled("last", "scrolled");
  await page.evaluate(() => { count = 5; return grids.first.refreshRows(); }); await settled("last", "the first grid shrank");
  await page.evaluate(() => { document.querySelector("#tab").style.display = ""; }); await settled("last", "the tab opened"); await settled("tab", "the tab opened");
  await page.evaluate(() => into("tab")); await settled("tab", "scrolled to the tab");
  await page.evaluate(() => { document.querySelector("#tab").style.display = "none"; }); await settled("last", "the tab closed");
  await page.evaluate(() => { into("last"); }); await settled("last", "scrolled back");
  await page.evaluate(() => { grids.first.destroy(); document.querySelector("#first").remove(); }); await settled("last", "the first grid left");
});
