// Documented grid and tree options whose effect on the page no other spec observes. Each case names the option, sets it on a
// view and reads what the reader gets. Add a row here before writing another spec for one option.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo } from "./support.mjs";

const assets = path.join(repo, "CanopyX.Html/Assets"), origin = "https://documented-options.test/";
const when = "2026-03-20T10:00:00Z", address = "https://portal.example.test/hosts/a-rather-long-segment/settings/checkout.example";
const columns = (set = {}) => [
  { id: "name", title: "Name", kind: "text", sortable: true, width: 200 },
  { id: "amount", title: "Amount", kind: "number", sortable: true, width: 120 },
  { id: "state", title: "State", kind: "text", sortable: true, width: 110 },
  { id: "when", title: "When", kind: "datetime", sortable: true, width: 180 },
  { id: "url", title: "Address", kind: "text", sortable: true, width: 90 }
].map(column => ({ ...column, ...set[column.id] }));
const cells = (name, amount, state) => ({ name, amount, state, when, url: "/x/" + name });
const grid = (set, extra) => ({ protocol: "canopyx/2", type: "grid", id: "options", label: "Options", pageSize: 50, selection: "multiple", search: true,
  source: { kind: "inline" }, columns: columns(set), rows: [{ id: "a", cells: cells("alpha", 1234, "ok") }, { id: "b", cells: cells("beta", 20, "bad") },
    { id: "c", cells: cells("gamma", 3, "ok") }], ...extra });
const tree = (set, extra) => ({ protocol: "canopyx/2", type: "view", id: "options", label: "Options", rowHeight: 32, pageSize: 50, selection: "multiple",
  source: { kind: "inline" }, columns: columns(set), roots: [{ id: "a", label: "alpha", cells: cells("alpha", 1234, "ok") }, { id: "b", label: "beta", cells: cells("beta", 20, "bad") }], ...extra });
const cards = { layout: { mode: "cards" } }, high = [{ operator: "above", value: 100, tone: "danger", label: "High" }];
const linked = (set, extra) => { const view = grid(set, extra); view.rows[0].cells.url = address; return view; };
const titled = (id, value) => grid({ [id]: { tooltip: "url" } }, { rows: [{ id: "a", cells: { ...cells("alpha", 1, "ok"), [id]: { value, title: "Own title" } } }] });
const footer = noun => ({ presentation: "paged", pageLength: 2, ...(noun ? { noun } : {}) });

async function open(page, view, width = 1200) {
  await page.setViewportSize({ width, height: 800 });
  await page.route(origin + "**", route => {
    const file = new URL(route.request().url()).pathname.slice(1), runtime = view.reporting ? "canopyx-reporting" : view.type === "grid" ? "canopyx-grid" : "canopyx";
    if (file) return route.fulfill(fs.existsSync(path.join(assets, file)) ? { path: path.join(assets, file), contentType: file.endsWith(".css") ? "text/css" : "text/javascript" } : { status: 404 });
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Options</title><link rel="stylesheet" href="/${runtime}.css">
      <script src="/${runtime}.js"></script></head><body style="margin:0"><div id="host" style="height:500px"></div><script>
      window.api = CanopyX.${view.type === "grid" ? "createDataGrid" : "createTreeGrid"}(document.querySelector("#host"), { view: ${JSON.stringify(view)} });
      window.cellOf = (row, column) => { const head = document.querySelector('.cx-hcell[data-cx-column="' + column + '"]');
        return head && document.querySelector('.cx-row[data-cx-id="' + row + '"] > [aria-colindex="' + head.getAttribute("aria-colindex") + '"]'); };
      </script></body></html>` });
  });
  await page.goto(origin);
  await page.evaluate(() => api.ready);
}
/** The tooltip the browser shows over a cell's text: the innermost title, as the pointer rests on it. */
async function tooltip(page, column) {
  await page.mouse.move(0, 0);
  const cell = (await page.evaluateHandle(column => cellOf("a", column), column)).asElement();
  await cell.hover();
  return cell.evaluate(element => { const inner = element.querySelector(".cx-wrapped-text,.p-when"); return (inner || element).title; });
}

test.describe("a column's tooltip shows what it names", () => {
  for (const [name, view, column, expected] of [
    ["a date", grid({ when: { tooltip: "url" } }), "when", /^\/x\/alpha\n2026-03-20/],
    ["a date in cards", grid({ when: { tooltip: "url" } }, cards), "when", /^\/x\/alpha\n2026-03-20/],
    ["a date in a tree", tree({ when: { tooltip: "url" } }), "when", /^\/x\/alpha\n2026-03-20/],
    ["a cut-off date", grid({ when: { tooltip: "auto", fixed: true, width: 60 } }), "when", /^2026-03-20 10:00 UTC\n/],
    ["a relative time", grid({ when: { tooltip: "url", presenter: { kind: "relativeTime" } } }), "when", /^\/x\/alpha\n2026-03-20 10:00 UTC$/],
    ["wrapped text", grid({ name: { tooltip: "url", wrap: true } }), "name", /^\/x\/alpha\nalpha$/],
    ["a number with a rule", grid({ amount: { tooltip: "url", numericTones: high } }), "amount", /^\/x\/alpha\nHigh$/],
    ["a long-text number with a rule", grid({ amount: { tooltip: "url", numericTones: high, presenter: { kind: "longText" } } }), "amount", /^\/x\/alpha\nHigh$/],
    ["a number with a rule in a tree", tree({ amount: { tooltip: "url", numericTones: high } }), "amount", /^\/x\/alpha\nHigh$/],
    ["a date with its own title", titled("when", when), "when", /^Own title$/]
  ]) test(name, async ({ page }) => {
    await open(page, view);
    // The second hover reads the same: what the first one wrote doesn't add up.
    for (let hover = 0; hover < 2; hover++) await expect.poll(() => tooltip(page, column)).toMatch(expected);
  });
  for (const [name, set] of [["wrapped text", { wrap: true }], ["a relative time", { presenter: { kind: "relativeTime" } }]])
    test(name + " keeps the cell's own title", async ({ page }) => {
      const column = set.wrap ? "name" : "when", view = titled(column, set.wrap ? "alpha" : when);
      Object.assign(view.columns.find(item => item.id === column), set, { tooltip: undefined });
      await open(page, view);
      await expect.poll(() => tooltip(page, column)).toBe("Own title");
    });
});

test.describe("an option changes the page", () => {
  const family = selector => `getComputedStyle(cellOf("a", "state").querySelector("${selector}")).fontFamily`;
  for (const [name, view, read, expected, width] of [
    ["monospace: enum pill", grid({ state: { monospace: true, presenter: { kind: "enum" } } }), family(".p-pill"), /Mono/],
    ["monospace: state pill", grid({ state: { monospace: true, presenter: { kind: "state", style: "pill" } } }), family(".p-pill"), /Mono/],
    ["monospace: the fitted column shows its pill whole", grid({ state: { monospace: true, autoWidth: true, presenter: { kind: "enum" } } },
      { layout: { mode: "scroll" }, rows: [{ id: "a", cells: cells("alpha", 1, "iiiiiiiiiiiiiiiiiiiiiiiiiiiiii") }] }),
      `(() => { const cell = cellOf("a", "state"), pill = cell.querySelector(".p-pill").getBoundingClientRect(); return pill.right <= cell.getBoundingClientRect().right; })()`, true, 640],
    ["truncate: link presenter", linked({ url: { truncate: "middle", fixed: true, width: 160, presenter: { kind: "link" } } }), `cellOf("a", "url").querySelector(".cx-tail")?.dataset.cxTail`, /example$/],
    ["truncate: linkTemplate", linked({ url: { truncate: "middle", fixed: true, width: 160, linkTemplate: "/open/{name}" } }), `cellOf("a", "url").querySelector(".cx-tail")?.dataset.cxTail`, /example$/],
    ["linkNewWindow", grid({ url: { linkTemplate: "/open/{name}", linkNewWindow: true } }), `(({ target, rel }) => target + " " + rel)(cellOf("a", "url").querySelector("a"))`, "_blank noopener noreferrer"],
    ["linkNewWindow: cards", grid({ url: { linkTemplate: "/open/{name}", linkNewWindow: true } }, cards), `cellOf("a", "url").querySelector("a").target`, "_blank"],
    ["columnsMenu: tree", tree({ state: { columnsMenu: false } }), `(() => { const menu = [...document.querySelectorAll(".cx-toolbar summary")].find(item => item.textContent === "Columns"); menu.click();
      return [...document.querySelectorAll("details[open] input[type=checkbox]")].length ? menu.parentNode.innerText.includes("State") : null; })()`, false],
    ["columnDefaults: sortable and filterable", grid({ amount: { sortable: undefined } }, { columnDefaults: [{ targets: ["#amount"], sortable: false, filterable: false }] }),
      `(async () => [!!document.querySelector('.cx-hcell[data-cx-column="amount"] .cx-sort'), await (async () => api.setQuery({ filters: [{ column: "amount", operator: "gt", values: [1] }] }))().then(() => true, () => false)])()`, [false, false]],
    ["dragRows", grid({}, { dragRows: true }), `document.querySelector('.cx-row[data-cx-id="a"]').draggable`, true],
    ["noun: page range", grid({}, footer("servers")), `document.querySelector(".cx-grid-page-range").textContent`, "1–2 of 3 servers"],
    ["noun: page range without one", grid({}, footer()), `document.querySelector(".cx-grid-page-range").textContent`, "1–2 of 3 rows"],
    ["pager.pageInput: default", grid({}, { ...footer(), pager: { firstLast: true } }), `!!document.querySelector(".cx-grid-pager .pg")?.checkVisibility()`, true],
    ["pager.pageInput", grid({}, { ...footer(), pager: { pageInput: false } }), `!!document.querySelector(".cx-grid-pager .pg")?.checkVisibility()`, false],
    ["facets.collapsible", grid({}, { facets: { columns: ["state"], collapsible: false } }), `[...document.querySelectorAll(".cx-facets-toggle")].map(item => item.checkVisibility())`, [false]],
    ["facets.collapsible: default", grid({}, { facets: { columns: ["state"] } }), `[...document.querySelectorAll(".cx-facets-toggle")].map(item => item.checkVisibility())`, [true]],
    ["rowActions.lockedWhen and lockedLabel", grid({}, { rowActions: { actions: [{ id: "open", label: "Open" }], lockedLabel: "System record",
      lockedWhen: { operator: "and", filters: [{ column: "state", operator: "eq", values: ["bad"] }], groups: [] } } }),
      `["a", "b"].map(id => { const row = document.querySelector('.cx-row[data-cx-id="' + id + '"]'), lock = row.querySelector(".cx-ra-lock"); return [lock ? lock.getAttribute("aria-label") || lock.textContent : null, !!row.querySelector(".cx-ra button")]; })`,
      [[null, true], ["System record", false]]],
    ["reporting.minimumCenterWidth", grid({}, { reporting: { minimumCenterWidth: 600 } }), `document.querySelector('.cx-hcell[data-cx-column="name"]').dataset.cxPin ?? null`, null, 700],
    ["reporting.minimumCenterWidth: default", grid({}, { reporting: {} }), `document.querySelector('.cx-hcell[data-cx-column="name"]').dataset.cxPin ?? null`, "left", 700]
  ]) test(name, async ({ page }) => {
    await open(page, view, width);
    // The parts that draw presenters, footers and panels load after the first rows, so a read can find nothing yet.
    await expect(async () => {
      const value = await page.evaluate(read);
      if (expected instanceof RegExp) expect(value).toMatch(expected); else expect(value).toEqual(expected);
    }).toPass({ timeout: 10_000 });
  });
});

test("zebra stripes reach the pinned column, under hover and selection", async ({ page }) => {
  await open(page, grid({}, { zebra: true, layout: { mode: "scroll" } }), 500);
  // The colour drawn at the bottom inner corner of a cell, which its text never reaches.
  const painted = async (id, cell) => {
    const box = await page.locator(`.cx-row[data-cx-id="${id}"] > .cx-cell${cell}`).first().boundingBox();
    const image = await page.screenshot({ clip: { x: Math.round(box.x) + 6, y: Math.round(box.y + box.height) - 6, width: 1, height: 1 } });
    return page.evaluate(async source => {
      const picture = Object.assign(new Image(), { src: source }), canvas = document.createElement("canvas").getContext("2d");
      await picture.decode(); canvas.drawImage(picture, 0, 0);
      return [...canvas.getImageData(0, 0, 1, 1).data].join();
    }, "data:image/png;base64," + image.toString("base64"));
  };
  const both = async id => [await painted(id, "[data-cx-pin]"), await painted(id, ":not([data-cx-pin])")];
  const plain = (await both("a"))[0], [striped] = await both("b");
  expect(striped).not.toBe(plain);
  const matches = async different => { const [pinned, center] = await both("b"); return pinned === center && (different ? pinned !== striped : pinned === striped); };
  await expect.poll(() => matches(false)).toBe(true);
  await page.locator('.cx-row[data-cx-id="b"]').hover();
  await expect.poll(() => matches(true)).toBe(true);
  await page.mouse.move(0, 0);
  await page.evaluate(() => api.setSelection(["b"]));
  await expect.poll(() => matches(true)).toBe(true);
});

test("a focused cut link stands whole in its cell's middle, and ends in an ellipsis where the grid ends", async ({ page }) => {
  const view = linked({ url: { truncate: "middle", fixed: true, width: 160, presenter: { kind: "link" } } });
  view.rows[0].cells.url = "https://portal.example.test/" + "long-segment/".repeat(40) + "checkout.example";
  await open(page, view);
  // Until the presenters load, the cell shows its address as plain text, which is cut in the middle too.
  await expect.poll(() => page.evaluate(() => !!cellOf("a", "url").querySelector("a + .cx-tail"))).toBe(true);
  await page.evaluate(() => cellOf("a", "url").querySelector("a").focus({ focusVisible: true }));
  const shown = await page.evaluate(() => { const link = cellOf("a", "url").querySelector("a"), range = document.createRange(), style = getComputedStyle(link); range.selectNodeContents(link);
    const text = range.getBoundingClientRect(), box = link.getBoundingClientRect();
    return { position: style.position, display: style.display, overflow: style.textOverflow, cut: link.scrollWidth > link.clientWidth, off: Math.abs(text.top + text.bottom - box.top - box.bottom) / 2 }; });
  // text-overflow draws its ellipsis only in a block box, never in a flex one.
  expect(shown).toMatchObject({ position: "absolute", display: "block", overflow: "ellipsis", cut: true });
  expect(shown.off).toBeLessThan(2);
});

for (const direction of ["ltr", "rtl"]) test(`footer cells follow their column's alignment (${direction})`, async ({ page }) => {
  const total = { id: "sum", column: "amount", operation: "sum", label: "Sum" };
  await open(page, grid({ amount: { alignment: "start" }, state: { alignment: "end" }, when: { alignment: "center" } },
    { footers: [{ id: "all", label: "All", scope: "all", aggregates: [total], cells: { state: "x", when: "y" } }] }));
  await page.evaluate(direction => { document.documentElement.dir = direction; }, direction);
  await expect(page.locator('[data-cx-footer] [data-cx-column="amount"]')).toContainText("Sum");
  // Room before and after the text, in the reading direction.
  const room = await page.evaluate(() => Object.fromEntries(["amount", "state", "when"].map(column => {
    const cell = document.querySelector('[data-cx-footer] [data-cx-column="' + column + '"]'), range = document.createRange(); range.selectNodeContents(cell);
    const text = range.getBoundingClientRect(), box = cell.getBoundingClientRect(), sides = [text.left - box.left, box.right - text.right];
    return [column, getComputedStyle(cell).direction === "rtl" ? sides.reverse() : sides];
  })));
  expect(room.amount[0]).toBeLessThan(room.amount[1]);
  expect(room.state[1]).toBeLessThan(room.state[0]);
  expect(Math.abs(room.when[0] - room.when[1])).toBeLessThan(3);
});

test("sparklines with a shared scale compare rows", async ({ page }) => {
  const series = values => ({ value: "h", series: values.map((value, index) => ({ period: "P" + index, value })) });
  const view = shared => { const result = grid({ state: { presenter: { kind: "sparklineBars", ...shared } } }); result.rows[0].cells.state = series([1, 2]); result.rows[1].cells.state = series([10, 20]); return result; };
  const heights = async () => {
    await expect.poll(() => page.evaluate(() => ["a", "b"].every(row => cellOf(row, "state")?.querySelector(".p-spark i")))).toBe(true);
    return page.evaluate(() => ["a", "b"].map(row => Math.max(...[...cellOf(row, "state").querySelectorAll(".p-spark i")].map(bar => bar.getBoundingClientRect().height))));
  };
  await open(page, view({}));
  const [low, tall] = await heights();
  expect(low).toBe(tall);
  await page.unrouteAll();
  await open(page, view({ minimum: 0, scaleMaximum: 20 }));
  const [shared, full] = await heights();
  expect(full).toBe(tall);
  expect(shared).toBeLessThan(full / 2);
});
