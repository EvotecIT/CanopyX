// The appearance attributes (docs/appearance.md): what each structure draws, how nested scopes combine and what never changes.
import { test, expect } from "@playwright/test";
import { exampleUrl, runtimeAssets } from "./support.mjs";

const view = { protocol: "canopyx/2", type: "grid", id: "look", label: "Servers", pageSize: 100, rowHeight: 40, selection: "multiple", search: true, zebra: false,
  source: { kind: "inline" },
  columns: [{ id: "name", title: "Server", kind: "text", width: 300, fixed: true, pin: "left", sortable: true }, { id: "site", title: "Site", kind: "text", width: 700, fixed: true }],
  rows: Array.from({ length: 200 }, (_, index) => ({ id: "r" + (index < 100 ? index < 10 ? "00" : "0" : "") + index, cells: { name: "server-" + String(index).padStart(3, "0"), site: "Oslo" } })) };

async function mount(page, attributes = "", outer = "") {
  const { script, style } = runtimeAssets("grid");
  await page.setViewportSize({ width: 700, height: 700 });
  await page.setContent(`<!doctype html><html lang="en"><head><title>Appearance</title><style>${style}</style></head><body><main ${outer}><div id="host" data-cx-theme="light" style="height:480px" ${attributes}></div></main></body></html>`);
  await page.addScriptTag({ content: script });
  await page.evaluate(async view => { window.grid = CanopyX.createDataGrid(document.querySelector("#host"), { view }); await grid.ready; }, view);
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
