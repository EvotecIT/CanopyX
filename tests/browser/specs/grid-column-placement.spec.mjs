import { pinTestFont } from "./visual-font.mjs";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { viewPage, nextFrames, openExample, settleGrid } from "./support.mjs";

// Stable glyph metrics keep width and projection contracts independent of installed platform fonts.
test.beforeEach(async ({ page }) => { await pinTestFont(page); });

const columns = ["name", "region", "owner", "notes", "action"].map(id => ({ id, title: id, kind: "text", width: 160, sortable: true }));
const view = { protocol: "canopyx/2", type: "grid", id: "placement", label: "Responsive inventory", rowHeight: 28,
  pageSize: 100, selection: "multiple", search: true, source: { kind: "inline" }, columns,
  reporting: { columnReorder: true, layout: { name: { minimum: 100, maximum: 300, pin: "left", priority: 0, alwaysVisible: true },
    notes: { minimum: 40, maximum: 600, priority: 20 }, action: { minimum: 80, maximum: 240, pin: "right", priority: 1 } } },
  rows: Array.from({ length: 100 }, (_, i) => ({ id: "r" + i, cells: { name: "Record " + i, region: "West", owner: "Alex",
    notes: "Find this hidden field " + i, action: "Inspect" } })) };
async function open(page, patch = {}) {
  await page.route("http://canopyx.test/placement", route => route.fulfill({ contentType: "text/html", body: viewPage({ ...view, ...patch })
    .replace('<body class="cx-page">', '<body class="cx-page"><main><h1>Responsive inventory</h1>').replace('</body>', '</main></body>') }));
  await page.goto("http://canopyx.test/placement"); await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.ready); await settleGrid(page);
}
const api = (page, run) => page.evaluate(run);
const header = (page, id) => page.locator('.cx-hcell[data-cx-column="' + id + '"]');
const layout = page => api(page, () => document.querySelector('[data-canopyx-host]').canopyx.getColumnLayout());
const headerOrder = page => page.locator(".cx-hcell").evaluateAll(cells => cells.map(cell => cell.dataset.cxColumn));

test("desktop hides optional, then normal columns instead of scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 700 });
  const wideColumns = ["name", "first", "second", "third", "extra"].map(id => ({
    id, title: "Detailed " + id + " column heading", kind: "text", ...(id === "extra" ? { priority: "optional" } : {})
  }));
  const cells = Object.fromEntries(wideColumns.map(column => [column.id, "A long value for " + column.id + " that needs space"]));
  await open(page, { selection: "single", columns: wideColumns, reporting: { responsive: true }, rows: [{ id: "one", cells }] });
  await expect(header(page, "extra")).toHaveCount(0);
  // Optional columns hide first; normal text narrows; the rightmost normal column hides only when that is not enough.
  expect((await layout(page)).filter(column => column.visible).map(column => column.id)).toEqual(["name", "first", "second"]);
  const grid = page.locator(".cx-grid");
  expect(await grid.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false);
  const more = page.locator('.cx-row[data-cx-id="one"] .cx-hidden-fields');
  // A desktop row shows only the count; its name keeps the full label and the hidden columns.
  await expect(more).toHaveText("+2");
  await expect(more).toHaveAttribute("aria-label", "+2 columns: Detailed third column heading, Detailed extra column heading");
  const room = await more.evaluate(button => {
    const cell = button.closest(".cx-cell"), content = button.previousElementSibling, range = document.createRange();
    range.selectNodeContents(content);
    return { cell: cell.getBoundingClientRect().toJSON(), button: button.getBoundingClientRect().toJSON(),
      content: content.getBoundingClientRect().toJSON(), text: range.getBoundingClientRect().toJSON() };
  });
  expect(room.button.right).toBeLessThanOrEqual(room.cell.right + 1);
  expect(room.text.width).toBeLessThanOrEqual(room.content.width + 1);
  await more.click();
  await expect(page.locator("dialog.cx-drawer")).toContainText("A long value for extra");
  await expect(page.locator("dialog.cx-drawer")).toContainText("A long value for third");
  await page.keyboard.press("Escape");
});

test("native Tab reveals every scrolling-center header control between pinned edges", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 700 }); await open(page, { reporting: { ...view.reporting, headerFilters: true } });
  await header(page, "name").locator(".cx-column-move").focus();
  for (let step = 0; step < 22; step++) {
    await page.keyboard.press("Tab");
    const box = await page.evaluate(() => {
      const active = document.activeElement, cell = active.closest(".cx-hcell");
      if (!cell || cell.hasAttribute("data-cx-pin")) return null;
      return { active: active.getBoundingClientRect().toJSON(),
        left: document.querySelector('.cx-hcell[data-cx-column=name]').getBoundingClientRect().right,
        right: document.querySelector('.cx-hcell[data-cx-column=action]').getBoundingClientRect().left };
    });
    if (box) { expect(box.active.left).toBeGreaterThanOrEqual(box.left - 1); expect(box.active.right).toBeLessThanOrEqual(box.right + 1); }
  }
});

for (const [destination, pin] of [["action", "right"], ["name", "left"]]) test(`pointer drops choose the exposed ${pin} pinned header`, async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 700 }); await open(page);
  const control = await header(page, "region").locator(".cx-column-move").boundingBox();
  const target = await header(page, destination).boundingBox();
  await page.mouse.move(control.x + control.width / 2, control.y + control.height / 2); await page.mouse.down();
  await page.mouse.move(target.x + 8, target.y + target.height / 2, { steps: 8 }); await page.mouse.up(); await nextFrames(page);
  expect((await layout(page)).find(column => column.id === "region").requestedPin).toBe(pin);
  const order = await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.getState().columns.map(column => column.id));
  expect(order.indexOf("region")).toBe(order.indexOf(destination) - 1);
});

test("a cross-pin move that responsively hides its own column retains a surviving header focus", async ({ page }) => {
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 532, height: 700 });
  await open(page, { columns: columns.filter(column => column.id !== "notes"),
    rows: view.rows.map(row => ({ id: row.id, cells: { name: row.cells.name, region: row.cells.region, owner: row.cells.owner, action: row.cells.action } })),
    reporting: { responsive: true, columnReorder: true, layout: {
      name: { minimum: 40, maximum: 300, pin: "left", priority: 0, alwaysVisible: true },
      region: { minimum: 40, maximum: 300, pin: "left", priority: 1 },
      owner: { minimum: 40, maximum: 300, priority: 1 }, action: { minimum: 40, maximum: 300, pin: "right", priority: 0 }
    } } });
  expect(await headerOrder(page)).toEqual(["name", "region", "action"]);
  await header(page, "region").locator(".cx-column-move").focus(); await page.keyboard.press("ArrowRight");
  expect(await headerOrder(page)).toEqual(["name", "owner", "action"]); expect(errors).toEqual([]);
  await expect(header(page, "action").locator(".cx-column-move")).toBeFocused();
});

test("left and right cells stay aligned with headers while the center scrolls and receives keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 700 }); await open(page, { columns: columns.map(column => ({ ...column, fixed: true })) });
  const start = await header(page, "name").boundingBox(), end = await header(page, "action").boundingBox();
  await page.locator(".cx-grid").evaluate(grid => grid.scrollLeft = 200); await nextFrames(page);
  expect((await header(page, "name").boundingBox()).x).toBeCloseTo(start.x, 0);
  expect((await header(page, "action").boundingBox()).x).toBeCloseTo(end.x, 0);
  const row = page.locator('.cx-row[data-cx-id="r0"]');
  for (const [id, index] of [["name", 0], ["action", 4]]) {
    expect((await row.getByRole("gridcell").nth(index).boundingBox()).x).toBeCloseTo((await header(page, id).boundingBox()).x, 0);
  }
  await row.press("F2"); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight");
  const box = await page.evaluate(() => ({ cell: document.activeElement.getBoundingClientRect().toJSON(),
    left: document.querySelector('.cx-hcell[data-cx-column=name]').getBoundingClientRect().right,
    right: document.querySelector('.cx-hcell[data-cx-column=action]').getBoundingClientRect().left }));
  expect(box.cell.left).toBeGreaterThanOrEqual(box.left - 1); expect(box.cell.right).toBeLessThanOrEqual(box.right + 1);
  await expect(page.locator(".cx-grid")).toHaveAttribute("aria-colcount", "5");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("responsive hiding retains searchable and exported fields while user hiding remains separate", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 }); await open(page, { reporting: { ...view.reporting, responsive: true } });
  expect(await headerOrder(page)).toEqual(["name", "action"]);
  const current = await layout(page); expect(current.find(column => column.id === "notes")).toMatchObject({ visible: false, responsiveHidden: true });
  await page.getByRole("searchbox").fill("hidden field 17"); await page.getByRole("searchbox").press("Enter");
  await expect(page.locator('.cx-row[data-cx-id="r17"]')).toBeVisible();
  const request = await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.prepareExport({ scope: "filtered" }).request);
  expect(request.columns.map(column => column.id)).toEqual(["name", "region", "owner", "notes", "action"]);
  await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.setColumnVisible("owner", false));
  await page.setViewportSize({ width: 1200, height: 700 }); await nextFrames(page);
  expect(await headerOrder(page)).toEqual(["name", "region", "notes", "action"]);
  expect((await layout(page)).find(column => column.id === "owner")).toMatchObject({ visible: false, responsiveHidden: false });
  await page.locator(".cx-grid-columns > summary").click();
  await expect(page.locator(".cx-grid-columns").getByRole("checkbox", { name: "owner", exact: true })).not.toBeChecked();
});

test("pin intent and widths survive compact suspension, state restoration and reset", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 }); await open(page);
  const saved = await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.getState());
  let placement = await layout(page); expect(placement.find(c => c.id === "name")).toMatchObject({ requestedPin: "left", pin: "left" });
  expect(placement.find(c => c.id === "action")).toMatchObject({ requestedPin: "right", pin: "none" });
  expect(saved.columns.find(c => c.id === "action").width).toBe(160);
  await page.setViewportSize({ width: 1200, height: 700 }); await nextFrames(page);
  expect((await layout(page)).find(c => c.id === "action").pin).toBe("right");
  await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.setColumnPinned("owner", "left"));
  expect(await headerOrder(page)).toEqual(["name", "owner", "region", "notes", "action"]);
  await page.evaluate(state => document.querySelector('[data-canopyx-host]').canopyx.setState(state), saved); await nextFrames(page);
  expect(await headerOrder(page)).toEqual(["name", "region", "owner", "notes", "action"]);
  const rejected = await api(page, () => { const grid = document.querySelector('[data-canopyx-host]').canopyx, state = grid.getState();
    state.columns[0].pin = "elsewhere"; return grid.setState(state).then(() => false, () => true); });
  expect(rejected).toBe(true); expect((await layout(page))[0].requestedPin).toBe("left");
  await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.resetView()); await nextFrames(page);
  expect((await layout(page)).find(c => c.id === "owner").requestedPin).toBe("none");
});

test("header moves cross pinned groups and the column chooser preserves its own focused control", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 }); await open(page);
  await header(page, "region").locator(".cx-column-move").press("ArrowLeft");
  expect((await layout(page)).find(c => c.id === "region").requestedPin).toBe("left");
  expect(await headerOrder(page)).toEqual(["region", "name", "owner", "notes", "action"]);
  await expect(header(page, "region").locator(".cx-column-move")).toBeFocused();
  await header(page, "owner").hover(); await page.getByRole("button", { name: "Menu for owner", exact: true }).click();
  await page.getByRole("menuitem", { name: "Pin right", exact: true }).click();
  expect(await headerOrder(page)).toEqual(["region", "name", "notes", "owner", "action"]);
  await page.locator(".cx-grid-columns > summary").click();
  const chooser = page.locator(".cx-grid-columns").getByRole("checkbox", { name: "owner", exact: true }); await chooser.press("Alt+ArrowUp");
  await expect(chooser).toBeFocused(); expect((await layout(page)).find(c => c.id === "owner").requestedPin).toBe("none");
});

test("responsive layout returns focus to the record when its entered field disappears", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 }); await open(page, { reporting: { ...view.reporting, responsive: true } });
  await page.locator('.cx-row[data-cx-id="r0"]').press("F2"); await page.keyboard.press("End"); await page.keyboard.press("ArrowLeft");
  expect(await page.evaluate(() => document.activeElement.textContent)).toContain("hidden field 0");
  await page.setViewportSize({ width: 390, height: 700 }); await nextFrames(page);
  await expect(page.locator('.cx-row[data-cx-id="r0"]')).toBeFocused();
  const bounds = await page.evaluate(() => ({ x: scrollX, width: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }));
  expect(bounds.x).toBe(0); expect(bounds.width).toBeLessThanOrEqual(bounds.viewport);
});

test("an oversized outer pin suspends its whole edge prefix and leaves center navigation available", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 700 });
  await open(page, { columns: columns.map(c => c.id === "name" ? { ...c, width: 550, fixed: true } : c), reporting: { layout: {
    name: { minimum: 100, maximum: 800, pin: "left" }, region: { minimum: 40, maximum: 400, pin: "left" },
    action: { minimum: 40, maximum: 400, pin: "right" } } } });
  expect((await layout(page)).filter(c => c.requestedPin === "left").map(c => c.pin)).toEqual(["none", "none"]);
  expect((await layout(page)).find(c => c.id === "action").pin).toBe("right");
  await page.locator('.cx-row[data-cx-id="r0"]').press("F2"); await page.keyboard.press("ArrowRight");
  const frame = await page.locator(".cx-grid").boundingBox(), focused = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON());
  expect(focused.left).toBeGreaterThanOrEqual(frame.x - 1); expect(focused.right).toBeLessThanOrEqual((await header(page, "action").boundingBox()).x + 1);
});

test("growing a pinned edge leaves the focused center header control uncovered", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 700 }); await open(page);
  const grip = header(page, "notes").getByRole("separator"); await grip.focus(); await grip.press("ArrowLeft");
  await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.setColumnWidth("action", 240)); await nextFrames(page);
  await expect(grip).toBeFocused();
  const focused = await grip.boundingBox(), edge = await header(page, "action").boundingBox();
  expect(focused.x + focused.width).toBeLessThanOrEqual(edge.x + 1);
});

test("growing a pinned edge also reveals the entered center cell", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 700 }); await open(page);
  await page.locator('.cx-row[data-cx-id="r0"]').press("F2"); await page.keyboard.press("End"); await page.keyboard.press("ArrowLeft");
  await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.setColumnWidth("action", 240)); await nextFrames(page);
  const focused = await page.evaluate(() => document.activeElement.getBoundingClientRect().toJSON()), edge = await header(page, "action").boundingBox();
  expect(focused.right).toBeLessThanOrEqual(edge.x + 1);
  expect(await page.evaluate(() => document.activeElement.textContent)).toContain("hidden field 0");
});

test("pin changes preserve the same reachable host control and reject after disposal", async ({ page }) => {
  await open(page);
  await api(page, () => {
    const host = document.querySelector('[data-canopyx-host]'), definition = host.canopyx.view;
    host.canopyx.destroy(); host.replaceChildren();
    host.canopyx = CanopyX.createDataGrid(host, { view: definition, renderers: { owner: (_, cell) => {
      const hidden = document.createElement("button"); hidden.hidden = true; cell.append(hidden);
      const input = document.createElement("input"); input.setAttribute("aria-label", "Owner note"); input.value = "Alex"; cell.append(input); return true;
    } } }); return host.canopyx.ready;
  });
  await settleGrid(page);
  const note = page.locator('.cx-row[data-cx-id="r0"]').getByLabel("Owner note"); await note.focus();
  // Native End scrolls on macOS; arrange the caret before testing focus across the pin change.
  await note.evaluate(input => input.setSelectionRange(input.value.length, input.value.length));
  await api(page, () => document.querySelector('[data-canopyx-host]').canopyx.setColumnPinned("owner", "right"));
  await settleGrid(page);
  await expect(note).toBeFocused(); await page.keyboard.type("x"); await settleGrid(page); await expect(note).toHaveValue("Alexx");
  expect(await api(page, () => { const grid = document.querySelector('[data-canopyx-host]').canopyx; grid.destroy();
    try { grid.setColumnPinned("owner", "none"); return false; } catch { return true; } })).toBe(true);
});

test("responsive record details receive complete immutable cells, including fields absent from the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 }); await open(page, { reporting: { ...view.reporting, responsive: true } });
  await api(page, () => {
    const host = document.querySelector('[data-canopyx-host]'), definition = host.canopyx.view;
    host.canopyx.destroy(); host.replaceChildren();
    host.canopyx = CanopyX.createDataGrid(host, { view: definition, onDetails({ row, query, returnFocus }) {
      window.detailProof = { row, query, frozen: Object.isFrozen(row.cells), connected: returnFocus.isConnected };
    } }); return host.canopyx.ready;
  });
  await page.locator('.cx-row[data-cx-id="r0"]').press("Control+Enter");
  await expect.poll(() => page.evaluate(() => window.detailProof)).toMatchObject({ row: { id: "r0", cells: {
    owner: "Alex", notes: "Find this hidden field 0" } }, frozen: true, connected: true });
});

test("row keyboard focus stays visible on pinned cells in forced colors", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" }); await open(page);
  await page.locator('.cx-row[data-cx-id="r0"]').press("ArrowDown");
  const row = page.locator('.cx-row[data-cx-id="r1"]'); await expect(row).toBeFocused();
  const focus = await row.evaluate(element => ({ visible: element.matches(":focus-visible"),
    outlines: [...element.querySelectorAll("[data-cx-pin]")].map(cell => getComputedStyle(cell).outlineStyle) }));
  expect(focus.visible).toBe(true); expect(focus.outlines).toEqual(["solid", "solid"]);
});

for (const mode of ["", "-continuous"]) for (const theme of ["", "-dark"]) test("responsive example retains identity and status information and exposes complete details " + mode + theme, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 }); await openExample(page, "responsive-grid" + mode + theme + ".html");
  const shown = await headerOrder(page);
  expect(shown[0]).toBe('name'); expect(shown.every(id => ['name', 'status'].includes(id))).toBe(true);
  const row = page.locator('.cx-row[data-cx-id="record-000"]');
  if (!shown.includes('status')) await expect(row.locator('.cx-phone-fields')).toContainText('Status:');
  await expect(row).toContainText('Complete'); await row.press("Control+Enter");
  await expect(page.locator("#record-details")).toBeVisible();
  await expect(page.locator("#record-fields")).toContainText("Alex, Sam, Kim, Pat");
  await expect(page.locator("#record-fields")).toContainText("without interpreting markup");
  const colors = await page.locator("#record-details").evaluate(dialog => ({ background: getComputedStyle(dialog).backgroundColor,
    foreground: getComputedStyle(dialog).color }));
  expect(colors).toEqual(theme ? { background: "rgb(22, 24, 28)", foreground: "rgb(242, 243, 245)" } :
    { background: "rgb(255, 255, 255)", foreground: "rgb(22, 24, 28)" });
  await page.keyboard.press("Escape"); await expect(row).toBeFocused();
  await page.locator(".cx-grid-columns > summary").click();
  await expect(page.getByText("Hidden at this width", { exact: true })).toHaveCount(6 - shown.length);
});
