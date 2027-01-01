// The appearance attributes (docs/appearance.md): what each structure draws, how nested scopes combine and what never changes.
import { test, expect } from "@playwright/test";
import { openFieldFlow } from "./flow-page-support.mjs";
import { exampleUrl, runtimeAssets } from "./support.mjs";

const view = { protocol: "canopyx/2", type: "grid", id: "look", label: "Servers", pageSize: 100, rowHeight: 40, selection: "multiple", search: true, zebra: false,
  source: { kind: "inline" },
  columns: [{ id: "name", title: "Server", kind: "text", width: 300, fixed: true, pin: "left", sortable: true }, { id: "site", title: "Site", kind: "text", width: 700, fixed: true }],
  rows: Array.from({ length: 200 }, (_, index) => ({ id: "r" + (index < 100 ? index < 10 ? "00" : "0" : "") + index, cells: { name: "server-" + String(index).padStart(3, "0"), site: "Oslo" } })) };

async function mount(page, attributes = "", outer = "", data = view) {
  const { script, style } = runtimeAssets("grid");
  await page.setViewportSize({ width: data.facets ? 1100 : 700, height: 700 });
  await page.setContent(`<!doctype html><html lang="en"><head><title>Appearance</title><style>${style}</style></head><body><main ${outer}><div id="host" data-cx-theme="light" style="height:480px" ${attributes}></div></main></body></html>`);
  await page.addScriptTag({ content: script });
  await page.evaluate(async view => { window.grid = CanopyX.createDataGrid(document.querySelector("#host"), { view }); await grid.ready; }, data);
}
const css = (page, selector, name, pseudo) => page.locator(selector).first().evaluate((element, [name, pseudo]) => getComputedStyle(element, pseudo)[name], [name, pseudo]);
const row = id => `.cx-row[data-cx-id="${id}"]`;

test("row styles change the separation and never the row height the scroller counts on", async ({ page }) => {
  for (const [rows, line, cell, frame] of [["lines", "1px", "0px", "none"], ["open", "0px", "0px", "none"], ["grid", "1px", "1px", "none"], ["striped", "0px", "0px", "none"], ["cards", "2px", "0px", "\"\""]]) {
    await mount(page, `data-cx-rows="${rows}"`);
    expect([rows, await css(page, row("r001"), "borderBottomWidth"), await css(page, row("r001") + " .cx-cell", "borderInlineEndWidth"), await css(page, row("r001"), "content", "::after")])
      .toEqual([rows, line, cell, frame]);
    expect(await page.locator(row("r001")).evaluate(element => element.offsetHeight)).toBe(40);
    expect((await css(page, row("r001"), "backgroundImage")).includes("0.05")).toBe(rows === "striped");
    await page.evaluate(() => grid.destroy());
  }
});

test("a pinned header stays opaque in every header style", async ({ page }) => {
  for (const header of ["band", "rule", "quiet", "solid"]) {
    await mount(page, `data-cx-header="${header}"`);
    for (const selector of [".cx-head", '.cx-hcell[data-cx-column="name"]'])
      expect([header, selector, await css(page, selector, "backgroundColor")]).toEqual([header, selector, "rgb(255, 255, 255)"]);
    await page.evaluate(() => grid.destroy());
  }
});

test("a tree's pinned header cells follow the header style", async ({ page }) => {
  await page.goto(exampleUrl("wide-tree-dark.html"));
  await expect(page.locator(".cx-tree-tools .cx-hcell[data-cx-pin]").first()).toBeVisible();
  await page.evaluate(() => document.body.setAttribute("data-cx-header", "solid"));
  const cells = await page.locator(".cx-tree-tools .cx-hcell").evaluateAll(cells => cells.map(cell => ({ pinned: cell.hasAttribute("data-cx-pin"), image: getComputedStyle(cell).backgroundImage })));
  const band = await css(page, ".cx-head", "backgroundImage");
  expect(band).not.toBe("none");
  for (const cell of cells.filter(cell => cell.pinned)) expect(cell.image).toBe(band);
});

test("a host theme sets styles on an ancestor, and the view's own attribute starts again from the defaults", async ({ page }) => {
  await mount(page, "", 'data-cx-header="solid" data-cx-rows="cards" style="--cx-selected-marker:6px"');
  expect(await css(page, ".cx-hcell", "color")).toBe("rgb(255, 255, 255)");
  expect(await css(page, ".cx-grid", "marginLeft")).toBe("8px");
  await page.evaluate(() => grid.setSelection(["r001"]));
  await expect.poll(() => css(page, row("r001") + " > .cx-cell", "width", "::before")).toBe("6px");
  await page.evaluate(() => grid.destroy());
  await mount(page, 'data-cx-rows="grid"', 'data-cx-rows="cards" data-cx-header="solid"');
  expect(await css(page, ".cx-grid", "marginLeft")).toBe("0px");
  expect(await css(page, row("r001"), "borderTopWidth")).toBe("0px");
  expect(await css(page, ".cx-hcell", "color")).toBe("rgb(255, 255, 255)");
});

test("selection and the current row stay visible in every style, with forced colours too", async ({ page }) => {
  await mount(page, 'data-cx-selection="outline" data-cx-current-row="highlight" data-cx-rows="cards"');
  await page.evaluate(() => grid.setSelection(["r001"]));
  await expect(page.locator(row("r001"))).toHaveAttribute("aria-selected", "true");
  expect(await css(page, row("r001"), "borderTopWidth", "::after")).toBe("2px");
  await page.locator(row("r002") + " .cx-cell").first().click();
  expect(await css(page, row("r002"), "backgroundColor", "::after")).not.toBe("rgba(0, 0, 0, 0)");
  expect(await css(page, row("r003"), "backgroundColor", "::after")).toBe("rgba(0, 0, 0, 0)");
  await page.emulateMedia({ forcedColors: "active" });
  // The pinned cell of a selected row takes the system highlight, not a tint under highlight text.
  const cell = await page.locator(row("r001") + " > [data-cx-pin]").evaluate(element => {
    const probe = document.body.appendChild(document.createElement("i")); probe.style.background = "Highlight";
    const style = getComputedStyle(element); return { image: style.backgroundImage, same: style.backgroundColor === getComputedStyle(probe).backgroundColor };
  });
  expect(cell).toEqual({ image: "none", same: true });
});

const radius = (page, selector) => css(page, selector, "borderTopLeftRadius");

test("the facet panel takes the grid's frame, corners, toolbar and header", async ({ page }) => {
  const facets = { ...view, facets: { columns: ["site"] } };
  const open = async (attributes, outer) => { await mount(page, attributes, outer, facets); await expect(page.locator(".cx-facets .cx-facet-val").first()).toBeVisible(); };
  // Without an appearance, and with each corner style, the panel's frame meets the grid's with the same radius.
  for (const [corners, expected] of [["", null], ["square", "0px"], ["round", "18px"]]) for (const onHost of [true, false]) {
    const attribute = corners && `data-cx-corners="${corners}"`;
    await open(onHost ? attribute : "", onHost ? "" : attribute);
    const grid = await radius(page, "#host");
    if (expected) expect(grid).toBe(expected);
    expect([corners, onHost, await radius(page, ".cx-facets")]).toEqual([corners, onHost, grid]);
    await page.evaluate(() => window.grid.destroy());
  }
  await open('data-cx-toolbar="band" data-cx-header="solid" data-cx-corners="square"');
  expect(await css(page, ".cx-facets-h", "backgroundColor")).toBe(await css(page, ".cx-toolbar", "backgroundColor"));
  const edges = await page.evaluate(() => [".cx-facets-h", ".cx-toolbar", ".cx-facets", "#host"].map(selector => document.querySelector(selector).getBoundingClientRect()));
  expect(edges[0].bottom).toBeCloseTo(edges[1].bottom, 0);
  expect(edges[3].left - edges[2].right).toBe(12);
  expect(await css(page, ".cx-facet-toggle", "color")).toBe(await css(page, ".cx-hcell", "color"));
  expect(await css(page, ".cx-head", "backgroundImage")).toContain(await css(page, ".cx-facet-top", "backgroundImage"));
  expect(await radius(page, ".cx-facets .cx-input, .cx-facets .cx-button")).toBe("0px");
  await page.evaluate(() => window.grid.destroy());
  // On a plain toolbar the heading stands on the page, and the list has the table's frame.
  await open('data-cx-toolbar="plain"');
  expect(await css(page, ".cx-facets", "borderTopWidth")).toBe("0px");
  expect(await css(page, ".cx-facets", "backgroundColor")).toBe("rgba(0, 0, 0, 0)");
  expect(await css(page, ".cx-facets-list", "borderTopWidth")).toBe("1px");
  expect(await radius(page, ".cx-facets-list")).toBe(await radius(page, ".cx-grid"));
  // A theme that changes the attribute on the view changes the panel beside it too.
  await page.evaluate(() => document.querySelector("#host").setAttribute("data-cx-toolbar", "bar"));
  await expect.poll(() => css(page, ".cx-facets", "borderTopWidth")).toBe("1px");
});

test("a facet panel above the grid shares one frame with it, and the phone sheet stays opaque", async ({ page }) => {
  const facets = { ...view, facets: { columns: ["site"], position: "top" } };
  await mount(page, 'data-cx-corners="round"', "", facets);
  await expect(page.locator(".cx-facets .cx-facet-val").first()).toBeVisible();
  expect([await radius(page, ".cx-facets"), await css(page, ".cx-facets", "borderBottomLeftRadius"), await radius(page, "#host"), await css(page, "#host", "borderBottomLeftRadius")]).toEqual(["18px", "0px", "0px", "18px"]);
  await page.evaluate(() => grid.destroy());
  await mount(page, 'data-cx-toolbar="plain"', "", facets);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.locator(".cx-facets-open").click();
  expect(await css(page, ".cx-facet-sheet", "backgroundColor")).toBe("rgb(255, 255, 255)");
  expect(await css(page, ".cx-facet-sheet .cx-facets-list", "borderTopWidth")).toBe("0px");
});

test("a section's chevron lines up with the counts, and Clear fits beside it", async ({ page }) => {
  await mount(page, "", "", { ...view, facets: { columns: ["site"] } });
  await page.locator(".cx-facet-val input").first().check();
  await expect(page.locator(".cx-facet-clear")).toBeVisible();
  const [chevron, clear, count] = await page.evaluate(() => {
    const toggle = document.querySelector(".cx-facet-toggle"), mark = getComputedStyle(toggle, "::after"), edge = element => element.getBoundingClientRect();
    return [edge(toggle).right - parseFloat(mark.right), edge(document.querySelector(".cx-facet-clear")).right, edge(document.querySelector(".cx-facet-n")).right];
  });
  expect(chevron).toBeCloseTo(count, 0);
  expect(clear).toBeLessThanOrEqual(chevron - 7);
});

test("a grid that leaves the page's style takes its panel and menus with it", async ({ page }) => {
  const facets = { ...view, facets: { columns: ["site"] }, columns: view.columns.map(column => ({ ...column, filterable: true })) };
  const read = async outer => {
    await mount(page, outer && 'data-cx-corners="theme" data-cx-toolbar="theme" data-cx-header="theme"', "", facets);
    await page.evaluate(attributes => { for (const [name, value] of attributes) document.body.setAttribute(name, value); }, outer ? [["data-cx-corners", "square"], ["data-cx-toolbar", "band"], ["data-cx-header", "solid"]] : []);
    await expect(page.locator(".cx-facets .cx-facet-val").first()).toBeVisible();
    await page.locator(".cx-hcell .cx-grid-column-menu").first().click();
    await expect(page.locator(".cx-column-menu")).toBeVisible();
    const styles = [await radius(page, ".cx-facets"), await css(page, ".cx-facets-h", "backgroundColor"), await css(page, ".cx-facet-toggle", "color"),
      await radius(page, ".cx-facets .cx-button"), await radius(page, ".cx-column-menu")];
    await page.evaluate(() => grid.destroy());
    return styles;
  };
  const plain = await read(false);
  expect(await read(true)).toEqual(plain);
});

test("the parts over and under a grid follow its corners", async ({ page }) => {
  const wide = { ...view, pageSize: 20, presentation: "paged", pageLength: 20, rowAction: "details", columns: view.columns.map(column => ({ ...column, filterable: true })) };
  for (const [corners, panel] of [["square", "0px"], ["round", "18px"]]) {
    await mount(page, `data-cx-corners="${corners}"`, "", wide);
    await page.locator(".cx-grid-columns > summary").click();
    await expect(page.locator(".cx-grid-panel:visible").first()).toBeVisible();
    expect([corners, "columns", await radius(page, ".cx-grid-panel:visible")]).toEqual([corners, "columns", panel]);
    if (corners === "square") expect(await radius(page, ".cx-grid-panel:visible label")).toBe("0px");
    await page.keyboard.press("Escape");
    expect([corners, "pager", await radius(page, ".cx-grid-pager .cx-button")]).toEqual([corners, "pager", panel]);
    expect([corners, "page size", await radius(page, ".cx-grid-pager select")]).toEqual([corners, "page size", panel]);
    await page.locator(".cx-hcell .cx-grid-column-menu").first().click();
    await expect(page.locator(".cx-column-menu")).toBeVisible();
    expect([corners, "column menu", await radius(page, ".cx-column-menu")]).toEqual([corners, "column menu", panel]);
    await page.keyboard.press("Escape");
    await page.evaluate(() => grid.destroy());
  }
});

test("the controls in a view's own bar follow the corners, and its content keeps the theme's", async ({ page }) => {
  const dated = { ...view, columns: [...view.columns, { id: "at", title: "At", kind: "datetime" }], rows: [{ id: "a", cells: { name: "Patch", site: "Oslo", at: "2026-03-04T09:00:00Z" } }],
    calendar: { start: "at", title: "name", date: "2026-03-04" } };
  const theme = {};
  for (const [corners, expected] of [["", null], ["square", "0px"], ["round", "999px"]]) {
    await mount(page, corners && `data-cx-corners="${corners}"`, "", dated);
    await expect(page.locator(".cx-cal-ev").first()).toBeVisible();
    for (const control of [".cx-cal-gotoday", ".cx-cal-jumpbtn", ".cx-cal-views"]) {
      const value = await radius(page, control);
      if (!corners) theme[control] = value; else expect([corners, control, parseFloat(value) >= 18 ? "999px" : value]).toEqual([corners, control, expected]);
    }
    const event = await radius(page, ".cx-cal-ev");
    if (!corners) theme.event = event; else expect(event).toBe(theme.event);
    await page.evaluate(() => grid.destroy());
  }
});

test("a band toolbar stands out from the table in light and dark", async ({ page }) => {
  for (const theme of ["light", "dark"]) {
    await mount(page, 'data-cx-toolbar="band"');
    await page.evaluate(theme => document.querySelector("#host").setAttribute("data-cx-theme", theme), theme);
    const [band, surface] = await page.evaluate(() => {
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      return [getComputedStyle(document.querySelector(".cx-toolbar")).backgroundColor, getComputedStyle(document.querySelector("#host")).backgroundColor].map(color => {
        context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      });
    });
    expect([theme, Math.abs(band[0] - surface[0]) >= 9]).toEqual([theme, true]);
    await page.evaluate(() => grid.destroy());
  }
});

test("the buttons of a page with only a flow follow the corners", async ({ page }) => {
  await openFieldFlow(page, [{ id: "name", type: "text", label: "Name" }]);
  const button = page.locator(".cx-flow-actions .cx-flow-btn").first(), corner = () => button.evaluate(element => getComputedStyle(element).borderTopLeftRadius);
  const standard = await corner();
  await page.evaluate(() => document.body.setAttribute("data-cx-corners", "square"));
  expect([standard === "0px", await corner()]).toEqual([false, "0px"]);
  await page.evaluate(() => document.body.setAttribute("data-cx-corners", "round"));
  expect(parseFloat(await corner())).toBeGreaterThan(17);
});
