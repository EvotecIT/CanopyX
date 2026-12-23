// Documented options of editing, reports, conditional formatting, calculated columns, declared views and search marks whose
// effect on the page no other spec observes. The same style as documented-options.spec.mjs: set the option, read the result.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo } from "./support.mjs";

const assets = path.join(repo, "CanopyX.Html/Assets"), origin = "https://documented-reports.test/";
const records = [["a", "alpha", "East", "open", 10, "2026-01-04T23:30:00Z"], ["b", "beta", "East", "closed", 30, "2026-01-05T10:00:00Z"],
  ["c", "gamma", "West", "open", 20, "2025-12-31T10:00:00Z"], ["d", "delta", "West", "closed", 40, "2026-04-11T10:00:00Z"]];
const column = (id, kind = "text") => ({ id, title: id[0].toUpperCase() + id.slice(1), kind, width: kind === "datetime" ? 190 : 130, sortable: true });
const grid = (set = {}, extra) => ({ protocol: "canopyx/2", type: "grid", id: "options", label: "Options", pageSize: 50, selection: "multiple", search: true,
  source: { kind: "inline" }, columns: [column("name"), column("region"), column("status"), column("amount", "number"), column("placed", "datetime")]
    .map(item => ({ ...item, ...set[item.id] })),
  rows: records.map(([id, name, region, status, amount, placed]) => ({ id, cells: { name, region, status, amount, placed } })), ...extra });

async function open(page, view, width = 1200) {
  await page.unrouteAll();
  await page.setViewportSize({ width, height: 900 });
  await page.route(origin + "**", route => {
    const file = new URL(route.request().url()).pathname.slice(1), runtime = view.reporting ? "canopyx-reporting" : view.type === "grid" ? "canopyx-grid" : "canopyx";
    if (file) return route.fulfill(fs.existsSync(path.join(assets, file)) ? { path: path.join(assets, file), contentType: file.endsWith(".css") ? "text/css" : "text/javascript" } : { status: 404 });
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Options</title><link rel="stylesheet" href="/${runtime}.css">
      <script src="/${runtime}.js"></script></head><body style="margin:0"><div id="host" style="height:800px"></div><script>
      window.api = CanopyX.${view.type === "grid" ? "createDataGrid" : "createTreeGrid"}(document.querySelector("#host"), { view: ${JSON.stringify(view)} });
      window.cellOf = (row, column) => { const head = document.querySelector('.cx-hcell[data-cx-column="' + column + '"]');
        return head && document.querySelector('.cx-row[data-cx-id="' + row + '"] > [aria-colindex="' + head.getAttribute("aria-colindex") + '"]'); };
      </script></body></html>` });
  });
  await page.goto(origin);
  await page.evaluate(() => api.ready);
}
async function edit(page, column) {
  expect(await page.evaluate(column => api.beginEdit("a", column), column)).toBe(true);
  return page.locator(".cx-editor").first();
}
const rowOrder = page => page.evaluate(() => [...document.querySelectorAll(".cx-row[data-cx-id]")]
  .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(row => row.dataset.cxId).join(""));

test.describe("editing", () => {
  const number = (editor, validation) => grid({ amount: { editable: true, editor: { type: "number", ...editor }, validation } });
  const text = validation => grid({ name: { editable: true, validation } });
  const moment = validation => grid({ placed: { editable: true, validation } });
  for (const [name, view, id, typed, message] of [
    ["editor.min", number({ min: 5 }), "amount", "4", "Amount must be at least 5."],
    ["validation.max", number({}, { max: 5 }), "amount", "6", "Amount must be at most 5."],
    ["validation.min on a date", moment({ min: "2026-03-01T00:00:00Z" }), "placed", "2026-02-01T10:00", "Placed must be at least 2026-03-01 00:00 UTC."],
    ["validation.max on a date", moment({ max: "2026-03-01T00:00:00Z" }), "placed", "2026-04-01T10:00", "Placed must be at most 2026-03-01 00:00 UTC."],
    ["validation.minLength", text({ minLength: 3 }), "name", "ab", "Name needs at least 3 characters."],
    ["validation.message for a rule", number({ min: 5 }, { message: "Enter 5 or more." }), "amount", "4", "Enter 5 or more."],
    ["validation.message for text that is not a number", number({}, { message: "Enter an amount." }), "amount", "abc", "Enter an amount."]
  ]) test(name + " keeps the editor open with its message", async ({ page }) => {
    await open(page, view);
    await (await edit(page, id)).fill(typed);
    await page.keyboard.press("Enter");
    await expect(page.locator(".cx-edit-tip:popover-open")).toHaveText(message);
    expect(await page.evaluate(() => [api.isEditing(), api.getChanges()])).toEqual([true, []]);
  });

  test("Up and Down stay on the editor's step within its bounds", async ({ page }) => {
    for (const [editor, start, key, expected] of [
      [{ min: 0, max: 20, step: 3 }, "15", "ArrowUp", "18"], [{ min: 0, max: 20, step: 3 }, "18", "ArrowUp", "18"], [{ min: 0, max: 20, step: 3 }, "20", "ArrowDown", "18"],
      [{ min: 1, max: 10, step: 4 }, "9", "ArrowUp", "9"], [{ min: 1, max: 10, step: 4 }, "3", "ArrowUp", "5"], [{ min: 1, max: 10, step: 4 }, "1", "ArrowDown", "1"],
      [{ step: 5 }, "-7", "ArrowUp", "-5"], [{}, "1.5", "ArrowUp", "2.5"]]) {
      await open(page, number(editor));
      const input = await edit(page, "amount");
      await input.fill(start); await input.press(key);
      await expect(input).toHaveValue(expected);
      // The value the arrows leave is one the checks accept.
      await input.press("Enter");
      await expect.poll(() => page.evaluate(() => api.isEditing())).toBe(false);
    }
  });

  test("editor.placeholder shows in the empty editor", async ({ page }) => {
    await open(page, number({ placeholder: "Net amount" }));
    await expect(await edit(page, "amount")).toHaveAttribute("placeholder", "Net amount");
    await open(page, grid({ status: { editable: true, editor: { type: "select", placeholder: "Pick one", options: ["open"] } } }));
    expect(await (await edit(page, "status")).evaluate(select => select.options[0].text)).toBe("Pick one");
  });

  test("editor.lookup suggests another column's values after its minimum length", async ({ page }) => {
    const lookup = lookup => grid({ status: { editable: true, editor: { type: "lookup", lookup } } }), options = page.locator(".cx-editor-option");
    await open(page, lookup({ column: "region" }));
    await (await edit(page, "status")).fill("e");
    await expect(options).toHaveText(["East", "West"]);
    await open(page, lookup({ minLength: 0 }));
    const empty = await edit(page, "status");
    await empty.fill(""); await empty.press("ArrowDown");
    await expect(options).toHaveText(["closed", "open"]);
    await open(page, lookup({ minLength: 3 }));
    const input = await edit(page, "status");
    await input.fill("op"); await page.waitForTimeout(400);
    await expect(options).toHaveCount(0);
    await input.fill("ope");
    await expect(options).toHaveText(["open"]);
  });

  test("editing.editBar false leaves the bar out", async ({ page }) => {
    for (const [editing, bars] of [[{}, 1], [{ editBar: false }, 0]]) {
      await open(page, grid({ name: { editable: true } }, { editing }));
      await page.evaluate(() => api.setCellValue("a", "name", "changed"));
      await expect.poll(() => page.evaluate(() => cellOf("a", "name").innerText)).toContain("changed");
      await expect(page.locator(".cx-editbar:visible")).toHaveCount(bars);
    }
  });

  for (const [drawer, width, form] of [["always", 1200, true], ["always", 390, true], ["phone", 1200, false], ["phone", 390, true], ["never", 1200, false], ["never", 390, false]])
    test(`editing.drawer ${drawer} at ${width} pixels opens ${form ? "a form" : "a read-only drawer"}`, async ({ page }) => {
      await open(page, grid({ name: { editable: true } }, { editing: { drawer } }), width);
      await page.evaluate(() => { api.openDetails("a"); });
      await expect(page.locator(".cx-drawer")).toContainText("alpha");
      if (form) await expect(page.locator(".cx-drawer .cx-edit-save")).toBeVisible();
      await expect(page.locator(".cx-drawer .cx-editor")).toHaveCount(form ? 1 : 0);
    });
});

test.describe("conditional formatting", () => {
  const rules = (style, rule) => grid({}, { formatRules: [{ id: "r", label: "Rule", column: "amount", style, ...rule }] });
  const width = row => `cellOf("${row}", "amount").style.getPropertyValue("--cx-fmt-w") || cellOf("${row}", "amount").querySelector(".cx-fmt-bar").style.getPropertyValue("--cx-fmt-w")`;
  const look = (row, id, name) => `getComputedStyle(cellOf("${row}", "${id}")).${name}`;
  const cues = when => grid({}, { formatRules: [{ id: "r", column: "name", when: { operator: "and", filters: [when] }, style: { cue: "x" } }] });
  const cued = `["a", "b", "c", "d"].filter(row => cellOf(row, "name").querySelector(".cx-fmt-cue")).join("")`;
  for (const [name, view, read, expected] of [
    ["emphasis fill tints the cell", rules({ tone: "danger" }), `[${look("a", "amount", "backgroundColor")} !== "rgba(0, 0, 0, 0)", ${look("a", "amount", "fontWeight")}]`, [true, "400"]],
    ["emphasis text colours only the text", rules({ tone: "danger", emphasis: "text" }),
      `[${look("a", "amount", "backgroundColor")}, ${look("a", "amount", "color")} !== ${look("a", "status", "color")}]`, ["rgba(0, 0, 0, 0)", true]],
    ["emphasis strong is a bold fill", rules({ tone: "danger", emphasis: "strong" }), `[${look("a", "amount", "backgroundColor")} !== "rgba(0, 0, 0, 0)", ${look("a", "amount", "fontWeight")}]`, [true, "600"]],
    ["target columns paints each of its columns", rules({ cue: "x" }, { target: "columns", columns: ["name", "status"] }),
      `["name", "region", "status", "amount"].filter(id => cellOf("a", id).querySelector(".cx-fmt-cue"))`, ["name", "status"]],
    ["a bar without bounds starts at zero", rules({ bar: {} }), `[${width("a")}, ${width("c")}, ${width("d")}].map(parseFloat)`, [25, 50, 100]],
    ["a bar keeps to its bounds", rules({ bar: { minimum: 10, maximum: 30 } }), `[${width("a")}, ${width("c")}, ${width("d")}].map(parseFloat)`, [0, 50, 100]],
    ["bar.showValue false hides the number", rules({ bar: { showValue: false } }), `cellOf("a", "amount").querySelector(".cx-cell-text, .cx-num, span:not(.cx-fmt-bar)").getBoundingClientRect().width <= 1`, true],
    ["number stops end a scale", rules({ scale: { stops: [{ type: "number", value: 10, tone: "success" }, { type: "number", value: 20, tone: "danger" }] } }),
      `[${look("a", "amount", "backgroundColor")} === ${look("c", "amount", "backgroundColor")}, ${look("c", "amount", "backgroundColor")} === ${look("d", "amount", "backgroundColor")}]`, [false, true]],
    ["bands take the first upper bound that holds", rules({ bands: [{ upperBound: 10, tone: "success" }, { upperBound: 30, tone: "warning", icon: "flag" }, { tone: "danger", icon: "none" }] }),
      `["a", "b", "d"].map(row => cellOf(row, "amount").querySelector(".cx-fmt-icon")?.textContent ?? "")`, ["✓", "⚑", ""]],
    ["a cell's css and className", rules({ className: "mine", css: { "font-style": "italic" } }), `[cellOf("a", "amount").classList.contains("mine"), ${look("a", "amount", "fontStyle")}]`, [true, "italic"]],
    ["notLike", cues({ column: "name", operator: "notLike", values: ["*a*m*"] }), cued, "abd"],
    ["notMatches", cues({ column: "name", operator: "notMatches", values: ["^b.*"] }), cued, "acd"],
    ["a culture orders text", cues({ column: "name", operator: "gt", values: ["ć"], culture: "pl-PL" }), cued, "cd"]
  ]) test(name, async ({ page }) => {
    await open(page, view);
    await expect(async () => expect(await page.evaluate(read)).toEqual(expected)).toPass({ timeout: 5000 });
  });

  test("a row's css colour covers its pinned cell too", async ({ page }) => {
    for (const [css, opaque] of [[{ "background-color": "rgb(20, 60, 90)" }, true], [{ background: "rgba(20, 60, 90, 0.3)" }, false]]) {
      await open(page, grid({}, { formatRules: [{ id: "r", target: "row", style: { css } }] }));
      const background = () => page.evaluate(() => { const style = getComputedStyle(cellOf("a", "name")); return [style.backgroundImage, style.backgroundColor]; });
      await expect.poll(async () => (await background())[0]).toContain(opaque ? "rgb(20, 60, 90)" : "rgba(20, 60, 90, 0.3)");
      expect((await background())[1]).toBe("rgb(255, 255, 255)");
      // Taking the rule away gives the pinned cell its own background back.
      await page.evaluate(() => api.setFormatRules([]));
      await expect.poll(async () => (await background())[0]).toBe("none");
    }
  });

  test("a pinned cell's own colour stays above its row's", async ({ page }) => {
    const paint = rules => page.evaluate(async rules => { api.setFormatRules(rules); for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); const style = getComputedStyle(cellOf("a", "name")); return [style.backgroundImage, style.backgroundColor]; }, rules);
    await open(page, grid({}, { formatRules: [] }));
    const cell = style => ({ id: "c", target: "columns", columns: ["name"], style }), own = [{ tone: "danger" }, { css: { "background-color": "rgb(200, 220, 240)" } }];
    for (const style of own) {
      const alone = await paint([cell(style)]);
      expect(alone).not.toEqual(await paint([]));
      for (const row of [{ css: { "background-color": "rgb(20, 60, 90)" } }, { tone: "warning" }])
        expect(await paint([{ id: "r", target: "row", style: row }, cell(style)])).toEqual(alone);
    }
  });
});

test.describe("reports", () => {
  const sum = { id: "total", column: "amount", operation: "sum", label: "Total" }, level = (column, direction = "asc", more) => ({ column, direction, ...more });
  const groups = page => page.locator(".cx-row.cx-grid-group").evaluateAll(rows => rows.map(row => row.innerText.replace(/^▾\s*/, "").replace(/\s*\n\s*/g, " ")));
  for (const [showAs, expected] of [
    ["percentParent", ["40.00%", "75.00%", "25.00%", "60.00%", "66.67%", "33.33%"]],
    ["runningTotal", ["40", "30", "40", "100", "40", "60"]],
    ["difference", ["—", "—", "-20", "20", "—", "-20"]],
    ["percentChange", ["—", "—", "-66.67%", "50.00%", "—", "-50.00%"]]
  ]) test("showAs " + showAs + " in nested groups", async ({ page }) => {
    await open(page, grid({}, { reporting: { groupBy: [level("region"), level("status")], aggregates: [{ ...sum, showAs }] } }));
    await expect.poll(async () => (await groups(page)).map(text => text.match(/ \d+ (-?[\d.]+%?|—) /)?.[1])).toEqual(expected);
  });

  for (const [name, id, bucket, expected] of [
    ["day", "placed", { kind: "day" }, ["2025-12-31", "2026-01-04", "2026-01-05", "2026-04-11"]],
    ["day in a zone", "placed", { kind: "day", timeZone: "Asia/Tokyo" }, ["2025-12-31", "2026-01-05", "2026-04-11"]],
    ["year", "placed", { kind: "year" }, ["2025", "2026"]],
    ["weekday", "placed", { kind: "weekday" }, ["Monday", "Wednesday", "Saturday", "Sunday"]],
    ["weekday from Sunday", "placed", { kind: "weekday", firstWeekday: 0 }, ["Sunday", "Monday", "Wednesday", "Saturday"]],
    ["week from Sunday", "placed", { kind: "week", firstWeekday: 0 }, ["2025-W53", "2026-W01", "2026-W14"]],
    ["width from an origin", "amount", { kind: "width", width: 20, origin: 5 }, ["5 – 25", "25 – 45"]]
  ]) test("groups by " + name, async ({ page }) => {
    await open(page, grid({}, { reporting: { groupBy: [level(id, "asc", { bucket })] } }));
    await expect.poll(() => page.locator(".cx-grid-group-text").allTextContents()).toEqual(expected);
  });

  for (const [name, pivot, expected] of [
    ["descending levels", { rows: [level("region", "desc")], columns: [level("status", "desc")] }, ["Region|open|closed|Grand total", "West|20|40|60", "East|10|30|40"]],
    ["sortByTotal descending", { rows: [level("region")], columns: [], sortByTotal: { aggregate: "total", direction: "desc" } }, ["Region|Grand total", "West|60", "East|40"]],
    ["sortByTotal ascending", { rows: [level("region", "desc")], columns: [], sortByTotal: { aggregate: "total", direction: "asc" } }, ["Region|Grand total", "East|40", "West|60"]],
    ["topNColumns", { rows: [level("region")], columns: [level("name")], topNColumns: 2 }, ["Region|beta|delta|Other|Grand total", "East|30|—|10|40", "West|—|40|20|60"]]
  ]) test("pivot " + name, async ({ page }) => {
    await open(page, grid({}, { reporting: { aggregates: [sum], pivot: { values: ["total"], ...pivot } } }));
    await expect.poll(() => page.locator(".cx-pivot-table tr").evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.innerText.trim()).join("|")).filter(text => !/^Total|^Grand/.test(text)))).toEqual(expected);
  });

  test("detail.label names the detail rows' content", async ({ page }) => {
    const view = label => { const result = grid({}, { reporting: { detail: { label } } }); result.rows[0].detail = { type: "properties", items: [{ name: "Owner", value: "Ops" }] }; return result; };
    for (const [label, name] of [[undefined, "Details of alpha"], ["Order lines", "Order lines, alpha"]]) {
      await open(page, view(label));
      await page.getByRole("button", { name: "Show details" }).first().click();
      await expect(page.getByRole("group", { name, exact: true })).toBeVisible();
    }
  });
});

test("a declared view applies its search, sort and filter group", async ({ page }) => {
  const any = (...values) => ({ operator: "or", filters: values.map(value => ({ column: "amount", operator: "eq", values: [value] })), groups: [] });
  for (const [preset, expected] of [[{ search: "ta" }, "bd"], [{ sort: [{ column: "amount", direction: "desc" }] }, "dbca"], [{ filterGroup: any(10, 40) }, "ad"]]) {
    await open(page, grid({}, { viewPresets: [{ id: "p", label: "Preset", ...preset }] }));
    await page.evaluate(() => api.applyViewPreset("p"));
    await expect.poll(() => rowOrder(page)).toBe(expected);
  }
});

test.describe("a grid whose readers can add calculated columns", () => {
  for (const reporting of [undefined, {}]) test((reporting ? "a reporting grid" : "a plain grid") + " applies declared views and restores its state after a reload", async ({ page }) => {
    const declared = grid({}, { calculatedColumnsEditable: true, stateKey: "calculated", reporting, viewPresets: [{ id: "p", label: "Preset", columns: ["name", "amount"], sort: [{ column: "amount", direction: "desc" }], default: true }] });
    const shown = () => page.locator(".cx-hcell[data-cx-column]").evaluateAll(cells => cells.map(cell => cell.dataset.cxColumn).join());
    await open(page, declared);
    await expect.poll(async () => [await shown(), await rowOrder(page)]).toEqual(["name,amount", "dbca"]);
    await page.evaluate(() => api.setCalculatedColumns([{ id: "double", title: "Double", kind: "number", expression: "[amount] * 2" }]));
    await page.evaluate(() => api.setQuery({ sort: [{ column: "double", direction: "asc" }] }));
    await expect.poll(() => rowOrder(page)).toBe("acbd");
    await expect.poll(() => page.evaluate(() => JSON.stringify({ ...sessionStorage }).includes("double"))).toBe(true);
    await page.waitForTimeout(300);
    await page.reload();
    await page.evaluate(() => api.ready);
    await expect.poll(async () => [await rowOrder(page), await page.evaluate(() => api.getCalculatedColumns().map(item => item.id))]).toEqual(["acbd", ["double"]]);
  });
});

test.describe("searchHighlight.ignoreAccents", () => {
  const apart = text => text.normalize("NFD"), marks = page => page.locator("mark").allTextContents();
  // The second cell keeps the row in the result: marking never changes which rows match.
  for (const [name, text, search, expected] of [
    ["accents typed as characters of their own", apart("Café noir"), "cafe noir", [apart("Café noir"), "cafe noir"]],
    ["a search with such accents", apart("Zażółć gęślą"), apart("zażółć"), [apart("Zażółć"), apart("zażółć")]],
    ["a hit after such an accent", apart("Café noir"), "noir", ["noir", "noir"]],
    ["a stroke letter with an accent", "ǿre", "ore", ["ǿre", "ore"]],
    ["ł and ø", "Łódź Ørsted", "lodz orsted", ["Łódź Ørsted", "lodz orsted"]]
  ]) test("marks " + name, async ({ page }) => {
    const view = grid({}, { searchHighlight: { ignoreAccents: true } });
    view.rows = [{ id: "a", cells: { name: text, region: search } }];
    await open(page, view);
    await page.evaluate(search => api.setQuery({ search }), search);
    await expect.poll(() => marks(page)).toEqual(expected);
    expect(await page.evaluate(() => [cellOf("a", "name").textContent, api.getMatches().total])).toEqual([text, 2]);
  });
});
