// Right to left in the cell editors, the record drawer, the path view, the live-update bar, the pager and the failure
// banner. Left is the reading direction's next, and what sits at the start sits at the right. rtl.spec.mjs covers trees
// and plain grids, rtl-reporting.spec.mjs the grid's chrome and reporting views.
import { test, expect } from "@playwright/test";
import { serveGrid } from "./column-groups-support.mjs";
import { assetView } from "./editing-support.mjs";
import { definition } from "./record-panel-fixtures.mjs";
import { settleOverlayMotion } from "./support.mjs";

test.use({ viewport: { width: 1200, height: 700 } });

const rect = locator => locator.evaluate(element => { const box = element.getBoundingClientRect(); return { left: box.left, right: box.right, middle: (box.left + box.right) / 2 }; });
const near = (actual, expected, tolerance = 1.5) => expect(Math.abs(actual - expected), actual + " is near " + expected).toBeLessThanOrEqual(tolerance);
const style = (locator, ...names) => locator.evaluate((element, names) => names.map(name => getComputedStyle(element)[name]), names);
/** Whether an icon is drawn mirrored. */
const mirrored = locator => locator.evaluate(element => { const transform = getComputedStyle(element).transform; return transform !== "none" && new DOMMatrix(transform).a < 0; });
const cell = (page, row, column) => page.locator('.cx-row[data-cx-id="' + row + '"] .cx-cell').nth(column);
const edit = (page, dir = "rtl", settings = {}) => serveGrid(page, assetView(), { dir, ...settings });
const openRecord = async (page, tab) => {
  await serveGrid(page, definition(), { dir: "rtl" });
  await page.evaluate(() => window.api.openDetails("c001"));
  await expect(page.locator(".cx-record-tab").first()).toBeVisible();
  await settleOverlayMotion(page.locator(".cx-record-drawer"));
  if (tab) await page.getByRole("tab", { name: tab, exact: true }).click();
};

test("changed and invalid cells carry their marks at the right", async ({ page }) => {
  await edit(page);
  await page.evaluate(async () => { await window.api.setCellValue("a3", "name", "Changed"); await window.api.setCellValue("a4", "tag", "bad"); });
  await expect(cell(page, "a3", 1)).toHaveClass(/cx-dirty/);
  await expect(cell(page, "a4", 0)).toHaveClass(/cx-invalid/);
  // The gradient starts in the corner opposite to its angle: 225 degrees runs from the top right.
  for (const marked of [cell(page, "a3", 1), cell(page, "a4", 0)]) expect((await style(marked, "backgroundImage"))[0]).toContain("225deg");
  await page.locator('.cx-row[data-cx-id="a5"]').evaluate(row => row.classList.add("cx-row-invalid"));
  expect((await style(cell(page, "a5", 0), "boxShadow"))[0]).toContain("-3px 0px 0px");
});

test("a number editor aligns as its column does, and a check box starts at the right", async ({ page }) => {
  await edit(page);
  await cell(page, "a2", 2).dblclick();
  const number = cell(page, "a2", 2).locator(".cx-editor");
  await expect(number).toBeFocused();
  expect((await style(number, "textAlign"))[0]).toBe("end");
  await page.keyboard.press("Escape");
  await cell(page, "a2", 6).dblclick();
  const toggle = cell(page, "a2", 6).locator(".cx-editor-toggle");
  await expect(toggle).toBeVisible();
  expect((await rect(cell(page, "a2", 6))).right - (await rect(toggle)).right).toBeLessThan(12);
});

for (const dir of ["rtl", "ltr"]) test("an editing message lines up with the start of its cell (" + dir + ")", async ({ page }) => {
  await edit(page, dir);
  const side = dir === "rtl" ? "right" : "left", tip = page.locator(".cx-edit-tip");
  await page.evaluate(async () => { await window.api.setCellValue("a4", "tag", "bad"); await window.api.setCellValue("a4", "name", ""); });
  for (const column of [0, 1]) {
    await cell(page, "a4", column).click();
    await expect(tip).toBeVisible();
    near((await rect(tip))[side], (await rect(cell(page, "a4", column)))[side]);
  }
  expect(await style(tip, "borderLeftWidth", "borderRightWidth")).toEqual(dir === "rtl" ? ["1px", "3px"] : ["3px", "1px"]);
});

for (const dir of ["rtl", "ltr"]) test("an editing message without room above goes to the end side of its cell (" + dir + ")", async ({ page }) => {
  await edit(page, dir, { options: "{toolbar:false}" });
  await page.evaluate(async () => {
    // The first row sits so close to the top of the window that its message cannot open above it.
    document.body.style.padding = "0"; document.getElementById("host").style.marginTop = "-20px";
    await window.api.setCellValue("a0", "cost", -5);
  });
  await cell(page, "a0", 2).click();
  const tip = page.locator(".cx-edit-tip");
  await expect(tip).toBeVisible();
  const message = await rect(tip), at = await rect(cell(page, "a0", 2));
  if (dir === "rtl") near(message.right, at.left - 4); else near(message.left, at.right + 4);
});

test("the edit bar and the edit form's footer read from the right", async ({ page }) => {
  await edit(page);
  await page.evaluate(() => window.api.setCellValue("a3", "name", "Changed"));
  const bar = page.locator(".cx-editbar");
  await expect(bar).toBeVisible();
  expect(await style(bar, "paddingLeft", "paddingRight")).toEqual(["4px", "10px"]);
  expect(await style(bar.locator(".cx-editbar-text"), "marginLeft", "marginRight")).toEqual(["4px", "0px"]);
  for (const icon of [0, 1]) expect(await mirrored(bar.locator(".icon .cx-ico").nth(icon))).toBe(true);
  // The summary keeps the start of the footer and the buttons its end.
  const footer = await page.locator(".cx-data-grid").evaluate(host => {
    const box = host.appendChild(document.createElement("div")); box.className = "cx-drawer-f"; box.innerHTML = '<p class="cx-drawer-summary">One error</p><button>Save</button>';
    const edge = box.getBoundingClientRect(), text = box.firstChild.getBoundingClientRect(), button = box.lastChild.getBoundingClientRect(); box.remove();
    return { text: edge.right - text.right, button: button.left - edge.left };
  });
  expect(footer.text).toBeLessThan(20); expect(footer.button).toBeLessThan(20);
});

test("record tabs follow Left as the next tab", async ({ page }) => {
  await openRecord(page);
  const tab = name => page.getByRole("tab", { name, exact: true });
  await tab("Overview").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tab("Fields")).toBeFocused();
  await expect(tab("Fields")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(tab("Overview")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tab("History")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tab("Overview")).toBeFocused();
});

test("closed record sections and Back point the reading way", async ({ page }) => {
  await openRecord(page);
  const toggle = page.locator(".cx-record-toggle").first();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => mirrored(toggle.locator(".cx-ico"))).toBe(true);
  await toggle.click();
  await page.locator(".cx-record-drawer .cx-record-link").first().click();
  const back = page.locator(".cx-record-back");
  await expect(back).toBeVisible();
  expect(await mirrored(back.locator(".cx-ico"))).toBe(true);
  expect(await style(back, "paddingLeft", "paddingRight")).toEqual(["4px", "0px"]);
});

test("a record's nested values are inset from their rule, and the timeline's line runs through its dots", async ({ page }) => {
  await openRecord(page, "Fields");
  const object = page.locator(".cx-record-object").first();
  await expect(object).toBeVisible();
  expect(await style(object, "borderRightWidth", "paddingRight", "paddingLeft")).toEqual(["2px", "10px", "0px"]);
  await page.getByRole("tab", { name: "History", exact: true }).click();
  const item = page.locator(".cx-timeline-item").first(), dot = await rect(item.locator(".cx-timeline-dot"));
  const line = await item.evaluate(element => { const mark = getComputedStyle(element, "::before"); return element.getBoundingClientRect().left + parseFloat(mark.left) + parseFloat(mark.width) / 2; });
  near(line, dot.middle);
});

const pathView = { protocol: "canopyx/2", type: "grid", id: "path", label: "Approval", pageSize: 10, selection: "none", source: { kind: "inline" },
  columns: [{ id: "title", title: "Title", kind: "text" }], rows: [0, 1, 2].map(index => ({ id: "r" + index, cells: { title: "Step " + index } })),
  path: { chains: [{ id: "route", label: "Route", hops: [{ record: "r0" }, { record: "r1" }, { record: "r2" }, { record: "r0", flags: ["cycle"] }] }] } };

test("the path's steps follow Left as the next step, and Up and Down stay", async ({ page }) => {
  await serveGrid(page, pathView, { dir: "rtl" });
  const steps = page.locator(".cx-path-title");
  await steps.first().focus();
  for (const [key, index] of [["ArrowLeft", 1], ["ArrowLeft", 2], ["ArrowRight", 1], ["ArrowDown", 2], ["ArrowUp", 1], ["End", 3], ["Home", 0]]) {
    await page.keyboard.press(key);
    await expect(steps.nth(index)).toBeFocused();
  }
});

for (const dir of ["rtl", "ltr"]) test("the path's arrows point to the next step (" + dir + ")", async ({ page }) => {
  await serveGrid(page, pathView, { dir });
  // The arrow is the corner of two borders, at the top of the end side; the transform turns that corner to its direction.
  const points = () => page.locator(".cx-path-hop").nth(1).evaluate((hop, end) => {
    const turn = new DOMMatrix(getComputedStyle(hop, "::after").transform);
    return [Math.sign(Math.round(turn.a * end - turn.c)), Math.sign(Math.round(turn.b * end - turn.d))];
  }, dir === "rtl" ? -1 : 1);
  expect(await points()).toEqual([dir === "rtl" ? -1 : 1, 0]);
  expect(await mirrored(page.locator(".cx-path-return svg"))).toBe(dir === "rtl");
  await page.setViewportSize({ width: 390, height: 700 });
  await expect.poll(points).toEqual([0, 1]);
  // On paper the steps are a numbered list, inset from the side its numbers stand on.
  await page.setViewportSize({ width: 1200, height: 700 });
  await expect(page.locator(".cx-path-host")).not.toHaveClass(/cx-phone/);
  await page.emulateMedia({ media: "print" });
  expect(await style(page.locator(".cx-path-hops").first(), "paddingLeft", "paddingRight")).toEqual(dir === "rtl" ? ["0px", "28px"] : ["28px", "0px"]);
});

const pagedView = (extra = {}) => ({ protocol: "canopyx/2", type: "grid", id: "paged", label: "Jobs", pageSize: 100, selection: "none", presentation: "paged", pageLength: 10, search: true, source: { kind: "inline" },
  columns: [{ id: "name", title: "Name", kind: "text", sortable: true }, { id: "score", title: "Score", kind: "number", sortable: true }],
  rows: Array.from({ length: 60 }, (_, index) => ({ id: "w" + index, cells: { name: "Row " + index, score: 100 - index } })), ...extra });

test("the pager's arrows point the reading way and its page size sits beside them", async ({ page }) => {
  await serveGrid(page, pagedView(), { dir: "rtl" });
  const icons = page.locator(".cx-grid-pager .cx-pager .cx-ico");
  await expect(icons).toHaveCount(4);
  for (let index = 0; index < 4; index++) expect(await mirrored(icons.nth(index))).toBe(true);
  // As left to right, the free width is between the row count and the page size.
  const size = await rect(page.locator(".cx-rpp")), pages = await rect(page.locator(".cx-grid-pager .cx-pager")), count = await rect(page.locator(".cx-grid-page-range"));
  expect(size.left - pages.right).toBeLessThan(40);
  expect(count.left - size.right).toBeGreaterThan(100);
});

test("the live-update bar keeps its wider side before the icon", async ({ page }) => {
  await serveGrid(page, pagedView({ query: { sort: [{ column: "score", direction: "desc" }] }, live: {} }), { dir: "rtl" });
  await page.evaluate(() => window.api.updateRows([{ id: "w3", cells: { score: 999 } }]));
  const bar = page.locator(".cx-live-bar");
  await expect(bar).toBeVisible();
  expect(await style(bar, "paddingLeft", "paddingRight")).toEqual(["2px", "10px"]);
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(page.locator(".cx-data-grid")).toHaveClass(/cx-phone/);
  expect(await style(bar, "paddingLeft", "paddingRight")).toEqual(["0px", "8px"]);
});

for (const kind of ["failed", "timeout"]) test("a failure banner starts at the right with Retry at the left (" + kind + ")", async ({ page }) => {
  const error = kind === "timeout" ? 'Object.assign(new Error("Late"),{status:504,name:"TimeoutError"})' : 'new Error("Down.")';
  await serveGrid(page, pagedView({ source: { kind: "host" }, rows: undefined, pageSize: 10 }), { dir: "rtl", options: `{source:{query:async query=>{if(window.down)throw ${error};
    return {protocol:"canopyx/2",type:"gridPage",view:"paged",revision:"r1",total:60,matched:60,offset:query.offset,items:Array.from({length:Math.min(query.limit,60-query.offset)},(_,i)=>({id:"r"+(query.offset+i),cells:{name:"Row",score:i}}))}}}}` });
  await page.evaluate(async () => { window.down = true; await window.api.nextPage().catch(() => {}); });
  const banner = page.locator(".cx-banner");
  await expect(banner).toHaveAttribute("data-cx-failure", kind);
  expect((await rect(banner.locator(".cx-grid-retry"))).left - (await rect(banner)).left).toBeLessThan(20);
  const [shadow, image] = await style(banner, "boxShadow", "backgroundImage");
  if (kind === "timeout") { expect(shadow).toBe("none"); expect(image).toContain("to left"); }
  else expect(shadow).toContain("-3px 0px 0px");
});

test("loading rows keep their short bars at the end of the column", async ({ page }) => {
  await serveGrid(page, pagedView(), { dir: "rtl" });
  const gap = await page.locator(".cx-data-grid").evaluate(host => {
    const row = host.appendChild(document.createElement("div")); row.className = "cx-skel"; row.style.width = "300px"; row.innerHTML = '<span style="width:100px"><i></i></span>'.repeat(3);
    const last = row.lastChild, bar = last.firstChild.getBoundingClientRect(), box = last.getBoundingClientRect(), style = getComputedStyle(last); row.remove();
    return [bar.left - box.left, box.right - bar.right];
  });
  expect(gap[0]).toBeLessThan(gap[1]);
});
