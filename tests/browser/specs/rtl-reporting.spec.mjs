// Right to left in the grid's chrome, column groups, cell ranges, grouping, the pivot and the plan. Left is the reading
// direction's next, a column's end edge is on its left, and what sits at the start sits at the right. rtl.spec.mjs covers
// the trees and plain grids; board.spec.mjs and plan.spec.mjs cover those views' keys.
import { test, expect } from "@playwright/test";
import { nextFrames, openExample } from "./support.mjs";
import { budgetView, serveGrid, headerColumns, bodyCell } from "./column-groups-support.mjs";
import { api, definition } from "./grid-grouping-fixtures.mjs";

test.use({ viewport: { width: 1000, height: 700 } });

const rect = locator => locator.evaluate(element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, middle: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }; });
const near = (actual, expected, tolerance = 1.5) => expect(Math.abs(actual - expected), actual + " is near " + expected).toBeLessThanOrEqual(tolerance);
const header = (page, id) => page.locator('.cx-hrow:not(.cx-hgroup-row) .cx-hcell[data-cx-column="' + id + '"]');
const group = (page, id) => page.locator('.cx-hgroup[data-cx-group="' + id + '"]');
const budget = (page, extra = {}) => serveGrid(page, budgetView({ reporting: { columnReorder: true }, ...extra }), { runtime: "canopyx-reporting", dir: "rtl" });
/** Presses at a point, moves to another and stays there until release is called. */
async function press(page, from, x, y = from.y) {
  await page.mouse.move(from.middle, from.y); await page.mouse.down(); await page.mouse.move(x, y, { steps: 6 });
  return () => page.mouse.up();
}
const shadow = locator => locator.evaluate(cell => getComputedStyle(cell).boxShadow.match(/-?\d+px/)?.[0]);

test("header dividers and the selected row's bar follow the reading direction", async ({ page }) => {
  await openExample(page, "rtl-grid.html");
  const divider = await header(page, "owner").evaluate(cell => { const line = getComputedStyle(cell, "::after"), box = getComputedStyle(cell); return { left: line.left, borders: [box.borderLeftWidth, box.borderRightWidth] }; });
  expect(divider).toEqual({ left: "0px", borders: ["0px", "0px"] });
  await page.locator('.cx-row[data-cx-id="doc-1"]').focus(); await page.keyboard.press("Space");
  await expect(page.locator('.cx-row[data-cx-id="doc-1"]')).toHaveAttribute("aria-selected", "true");
  expect(await page.locator('.cx-row[data-cx-id="doc-1"] .cx-cell').first().evaluate(cell => getComputedStyle(cell, "::before").right)).toBe("0px");
});

test("toolbar panels open under their buttons", async ({ page }) => {
  await budget(page);
  for (const kind of ["columns", "views"]) {
    const control = page.locator(".cx-grid-" + kind);
    await control.locator(":scope > summary").click();
    await expect.poll(async () => Math.abs((await rect(control.locator(":scope > .cx-grid-panel"))).right - (await rect(control.locator(":scope > summary"))).right)).toBeLessThanOrEqual(1.5);
    await page.keyboard.press("Escape");
  }
});

test("a column group widens towards the left by key and by pointer", async ({ page }) => {
  await budget(page);
  const grip = group(page, "q1").locator(".cx-resize"), width = async () => Number(await grip.getAttribute("aria-valuenow"));
  const start = await width();
  await grip.focus(); await page.keyboard.press("ArrowLeft");
  expect(await width()).toBe(start + 30);
  await page.keyboard.press("ArrowRight");
  expect(await width()).toBe(start);
  const from = await rect(grip), release = await press(page, from, from.middle - 60);
  await release();
  near(await width(), start + 60, 3);
});

test("column groups and columns move left as the next place, by key and by drag", async ({ page }) => {
  await budget(page);
  const groups = async () => (await headerColumns(page)).filter(id => ["jan", "apr"].includes(id));
  await group(page, "q1").locator(".cx-column-move").focus();
  await page.keyboard.press("ArrowLeft");
  expect(await groups()).toEqual(["apr", "jan"]);
  await page.keyboard.press("ArrowRight");
  expect(await groups()).toEqual(["jan", "apr"]);
  // The left half of a header is its end, and the insertion mark sits on that edge.
  const target = await rect(group(page, "q2")), release = await press(page, await rect(group(page, "q1").locator(".cx-column-move")), target.left + 20);
  await expect(group(page, "q2")).toHaveClass(/cx-drop-after/);
  expect(await shadow(group(page, "q2"))).toBe("2px");
  await release();
  expect(await groups()).toEqual(["apr", "jan"]);

  const pair = async () => (await headerColumns(page)).slice(0, 2);
  await header(page, "line").locator(".cx-column-move").focus();
  await page.keyboard.press("ArrowLeft");
  expect(await pair()).toEqual(["team", "line"]);
  await page.keyboard.press("ArrowRight");
  expect(await pair()).toEqual(["line", "team"]);
  const team = await rect(header(page, "team")), drop = await press(page, await rect(header(page, "line").locator(".cx-column-move")), team.right - 10);
  await expect(header(page, "team")).toHaveClass(/cx-drop-before/);
  expect(await shadow(header(page, "team"))).toBe("-3px");
  await page.mouse.move(team.left + 10, team.y);
  await expect(header(page, "team")).toHaveClass(/cx-drop-after/);
  await drop();
  expect(await pair()).toEqual(["team", "line"]);
});

test("a cell range grows to the left, scrolls its far corner into view and is outlined on its outer edges", async ({ page }) => {
  await budget(page, { rangeSelection: { enabled: true, fillHandle: true } });
  await bodyCell(page, 1, 2).click();
  await page.keyboard.press("Shift+ArrowLeft");
  const range = () => page.evaluate(() => window.api.getCellRanges()[0]);
  expect(await range()).toMatchObject({ startColumn: "jan", endColumn: "feb" });
  // Each side's outline is a gradient placed at that side; its width is zero on the inner edge.
  const outline = index => bodyCell(page, 1, index).evaluate(cell => { const style = getComputedStyle(cell), size = style.backgroundSize.split(", "), at = style.backgroundPosition.split(", ");
    return at.slice(2, 4).filter((_, side) => !size[side + 2].startsWith("0px")).map(value => value.split(" ")[0]); });
  expect(await outline(2)).toEqual(["100%"]);
  expect(await outline(3)).toEqual(["0%"]);
  near((await rect(page.locator(".cx-fill-handle"))).left, (await rect(bodyCell(page, 1, 3))).left);
  const inView = async index => {
    const cell = await rect(bodyCell(page, 1, index)), grid = await rect(page.locator(".cx-grid"));
    return cell.left >= grid.left - 1 && cell.right <= grid.right + 1;
  };
  for (let index = 4; index <= 15; index++) {
    await page.keyboard.press("Shift+ArrowLeft");
    expect(await inView(index), "column " + index + " in view").toBe(true);
  }
  expect(await range()).toMatchObject({ startColumn: "jan", endColumn: "reviewed" });
  expect(await page.locator(".cx-grid").evaluate(grid => grid.scrollLeft)).toBeLessThan(0);
  for (let index = 14; index >= 0; index--) {
    await page.keyboard.press("Shift+ArrowRight");
    expect(await inView(index), "column " + index + " in view").toBe(true);
  }
  expect(await range()).toMatchObject({ startColumn: "line", endColumn: "jan" });
});

test("group headings open with Left, and group chips move to the left", async ({ page }) => {
  await serveGrid(page, definition(), { runtime: "canopyx-reporting", dir: "rtl" });
  const heading = page.locator(".cx-grid-group").first(), toggle = heading.locator(".cx-grid-group-toggle");
  await heading.focus();
  await page.keyboard.press("ArrowRight");
  await expect(heading).toHaveAttribute("aria-expanded", "false");
  // The closed triangle points towards the text, and the count keeps its distance from the label.
  expect(await toggle.evaluate(button => new DOMMatrix(getComputedStyle(button).transform).a)).toBe(-1);
  const gap = await heading.evaluate(row => row.querySelector(".cx-grid-group-text").getBoundingClientRect().left - row.querySelector(".cx-grid-group-count").getBoundingClientRect().right);
  expect(gap).toBeGreaterThanOrEqual(4);
  expect((await rect(toggle)).left - (await rect(heading.locator(".cx-grid-group-text"))).right).toBeGreaterThanOrEqual(4);
  await page.keyboard.press("ArrowLeft");
  await expect(heading).toHaveAttribute("aria-expanded", "true");
  // The record check box keeps its margin on the side of the text.
  expect(await page.locator(".cx-row[data-cx-id] .cx-grid-row-select").first().evaluate(box => [getComputedStyle(box).marginLeft, getComputedStyle(box).marginRight])).toEqual(["6px", "0px"]);

  const levels = () => page.evaluate(() => window.api.getGroupBy().map(level => level.column));
  const chip = level => page.locator('.cx-gchip[data-cx-level="' + level + '"]');
  await chip(1).locator(".cx-gchip-direction").focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(levels).toEqual(["status", "region"]);
  await expect(chip(2).locator(".cx-gchip-direction")).toBeFocused();
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(levels).toEqual(["region", "status"]);
  const release = await press(page, await rect(chip(1).locator(".cx-gchip-name")), (await rect(chip(2))).left + 5);
  await release();
  await expect.poll(levels).toEqual(["status", "region"]);
});

test("the pivot keeps its row headers at the right, indents them to the left and jumps to a column", async ({ page }) => {
  const view = definition(); delete view.reporting.detail; view.reporting.groupBy = []; view.reporting.pivotable = true;
  await page.setViewportSize({ width: 800, height: 700 });
  await serveGrid(page, view, { runtime: "canopyx-reporting", dir: "rtl" });
  await page.evaluate(() => window.api.setPivot({ rows: [{ column: "region", direction: "asc" }, { column: "status", direction: "asc" }],
    columns: [{ column: "customer", direction: "asc" }], values: ["total", "orders"] }));
  const scroll = page.locator(".cx-pivot-scroll"), first = page.locator(".cx-pivot-table tbody th").first(), corner = page.locator(".cx-pivot-table thead th").first();
  const start = await rect(first), edge = (await rect(scroll)).right;
  await scroll.evaluate(element => { element.scrollLeft = -600; }); await nextFrames(page);
  expect(await scroll.evaluate(element => element.scrollLeft)).toBe(-600);
  near((await rect(first)).right, start.right); near((await rect(corner)).right, edge, 3);
  // Numbers align with the end of their column, as in the grid; row labels start at the right, and a level indents to the left.
  const align = selector => page.locator(selector).first().evaluate(cell => getComputedStyle(cell).textAlign.replace("start", "right").replace("end", "left"));
  for (const selector of [".cx-pivot-table td", ".cx-pivot-cell", ".cx-pivot-table thead tr:nth-child(2) th"]) expect(await align(selector), selector).toBe("left");
  for (const selector of [".cx-pivot-table tbody th", ".cx-pivot-table thead th"]) expect(await align(selector), selector).toBe("right");
  const indent = nth => page.locator(".cx-pivot-table tbody th").nth(nth).evaluate(cell => parseFloat(getComputedStyle(cell).paddingRight));
  expect(await indent(1)).toBeGreaterThan(await indent(0));
  const toggle = first.locator(".cx-pivot-collapse");
  expect(await toggle.evaluate(button => new DOMMatrix(getComputedStyle(button).transform).a)).toBe(-1);
  expect((await rect(toggle)).left - (await rect(first.locator(":scope > span"))).right).toBeGreaterThanOrEqual(3);
  // A chosen column lands beside the row headers.
  await page.locator(".cx-pivot-column-jump").click();
  await page.getByRole("menuitem", { name: "Customer K", exact: true }).click();
  const key = await page.locator(".cx-pivot-table thead tr:first-child th").evaluateAll(cells => cells.findIndex(cell => cell.textContent === "Customer K"));
  near((await rect(page.locator(".cx-pivot-table thead tr:first-child th").nth(key))).right, (await rect(corner)).left, 2);
});

test("a condition group and its buttons are inset from the right", async ({ page }) => {
  await budget(page);
  await page.locator(".cx-grid-filters > summary").click();
  const builder = page.locator("form.cx-fb");
  await builder.getByRole("button", { name: /Group/ }).first().click();
  const styles = await builder.evaluate(form => {
    const box = getComputedStyle(form.querySelector(".cx-grid-filter-group")), adds = getComputedStyle(form.querySelector(".cx-adds"));
    return { border: [box.borderLeftWidth, box.borderRightWidth], margin: [box.marginLeft, box.marginRight], adds: [adds.paddingLeft, adds.paddingRight].map(parseFloat) };
  });
  expect(styles).toEqual({ border: ["0px", "2px"], margin: ["0px", "20px"], adds: [0, 64] });
});

test("the plan's Today label sits on its line and the dependency key points left", async ({ page }) => {
  await page.addInitScript(() => { document.documentElement.dir = "rtl"; });
  await openExample(page, "plan.html");
  await page.evaluate(() => { document.documentElement.dir = "rtl"; document.querySelector("[data-canopyx-host]").canopyx.render?.(); });
  await nextFrames(page);
  const label = page.locator(".cx-plan-today");
  near((await rect(label)).middle, (await rect(page.locator(".cx-tl-now").first())).middle, 2);
  const key = await page.locator(".cx-plan-key-dependency").evaluate(mark => { const arrow = getComputedStyle(mark, "::after"); return { left: arrow.left, turn: new DOMMatrix(arrow.transform) }; });
  expect(key.left).toBe("0px");
  // The arrow is the corner of two borders; mirrored, the corner that points right turns to the left.
  expect(key.turn.a).toBeLessThan(0);
});

test("a continued column band points back to the right", async ({ page }) => {
  const view = budgetView({ reporting: { columnReorder: true }, columnBands: [{ id: "people", title: "People", columns: ["line", "total"] }, { id: "months", title: "Months", columns: ["team", "jan"] }] });
  delete view.columnGroups; view.columns = ["line", "team", "total", "jan"].map(id => view.columns.find(column => column.id === id));
  await serveGrid(page, view, { runtime: "canopyx-reporting", dir: "rtl" });
  expect(await page.locator(".cx-hband-continuation .cx-hgroup-title").first().evaluate(title => getComputedStyle(title, "::before").content)).toBe('"↲ "');
});

test("a plan's closed team on a phone points to the left", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.addInitScript(() => { document.documentElement.dir = "rtl"; });
  await openExample(page, "plan.html");
  await page.evaluate(() => {
    document.documentElement.dir = "rtl";
    // The example's teams have no members, so the heading's button is drawn here as the agenda draws it.
    document.querySelector(".cx-plan-agenda h3").innerHTML = '<button class="cx-btn cx-plan-resource-toggle"><span aria-hidden="true">\u25b8</span>Team</button>';
  });
  expect(await page.locator(".cx-plan-resource-toggle > span").evaluate(mark => [getComputedStyle(mark).display, new DOMMatrix(getComputedStyle(mark).transform).a])).toEqual(["block", -1]);
});

test("spacing beside values and the edges of menus follow the reading direction", async ({ page }) => {
  await budget(page);
  await page.locator(".cx-grid-columns > summary").click();
  const styles = await page.evaluate(() => {
    const cell = document.querySelector(".cx-canvas .cx-cell"), host = document.querySelector(".cx-data-grid");
    const measure = (parent, className, names) => {
      const node = parent.appendChild(document.createElement("span")); node.className = className;
      const style = getComputedStyle(node), values = names.map(name => style[name]); node.remove(); return values;
    };
    return { delta: measure(cell, "p-delta", ["marginLeft", "marginRight"]), sub: measure(cell, "p-sub", ["marginLeft", "marginRight"]), tag: measure(cell, "p-tag", ["marginLeft", "marginRight"]),
      report: measure(host, "cx-paste-report", ["borderLeftWidth", "borderRightWidth"]), count: measure(host, "cx-val-n", ["marginLeft"]) };
  });
  expect(styles).toMatchObject({ delta: ["6px", "0px"], sub: ["0px", "6px"], tag: ["4px", "0px"] });
});

test("a page header that follows the page stays over its own columns", async ({ page }) => {
  await budget(page, { stickyHeader: true, pageSize: 100 });
  await page.evaluate(() => { const host = document.getElementById("host"); host.style.height = "1600px"; host.style.marginTop = "200px"; document.body.style.minHeight = "3000px"; });
  await nextFrames(page);
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect(page.locator("#host")).toHaveAttribute("data-cx-page-header", "true");
  for (const [x, id, index] of [[0, "team", 1], [-300, "apr", 5]]) {
    await page.locator(".cx-grid").evaluate((grid, value) => { grid.scrollLeft = value; }, x);
    await nextFrames(page);
    await expect.poll(async () => Math.abs((await rect(header(page, id))).right - (await rect(bodyCell(page, 12, index))).right)).toBeLessThanOrEqual(1.5);
    // The header is cut to the grid's own width, so it is hit exactly where the column shows.
    const at = await rect(header(page, id));
    expect(await page.evaluate(({ middle, y }) => document.elementFromPoint(middle, y).closest(".cx-hcell")?.dataset.cxColumn, at)).toBe(id);
  }
});

test("cards fill each line from the right", async ({ page }) => {
  await serveGrid(page, budgetView({ layout: { mode: "cards" } }), { dir: "rtl" });
  const card = index => page.locator(".cx-canvas .cx-row[data-cx-id]").nth(index), first = await rect(card(0)), second = await rect(card(1)), grid = await rect(page.locator(".cx-grid"));
  near(second.y, first.y); expect(second.right).toBeLessThan(first.left);
  expect(grid.right - first.right).toBeLessThan(40);
  expect(await card(0).locator(".cx-cell").nth(1).evaluate(cell => getComputedStyle(cell).textAlign)).toBe("start");
});
