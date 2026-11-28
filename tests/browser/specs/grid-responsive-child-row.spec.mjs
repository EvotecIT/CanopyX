// Inline responsive details: "+N" expands a child row under the record that lists the fields the width hid.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pinTestFont } from "./visual-font.mjs";
import { viewPage, settleGrid } from "./support.mjs";

test.beforeEach(async ({ page }) => { await pinTestFont(page); });

const TONES = ["good", "warning", "danger"];
const rows = Array.from({ length: 2000 }, (_, i) => ({
  id: "r" + String(i).padStart(4, "0"),
  cells: {
    name: "server-" + String(i).padStart(4, "0"), state: { value: ["Pass", "Warn", "Fail"][i % 3], tone: TONES[i % 3] },
    owner: "owner" + (i % 7), region: ["North", "South", "East"][i % 3], site: { value: "Site " + (i % 9), href: "https://example.test/site/" + (i % 9) },
    amount: i * 3, note: i % 4 ? "Note " + i : null
  }
}));
// Only the name stays at every width; the rest give way, so a phone hides five fields and a wide page none.
const columns = (width = 160) => [
  { id: "name", title: "Name", kind: "text", width: 180, sortable: true, alwaysVisible: true },
  { id: "state", title: "State", kind: "text", width, sortable: true },
  { id: "owner", title: "Owner", kind: "text", width },
  { id: "region", title: "Region", kind: "text", width },
  { id: "site", title: "Site", kind: "text", width },
  { id: "amount", title: "Amount", kind: "number", width },
  { id: "note", title: "Note", kind: "text", width }
];
const definition = (patch = {}) => ({ protocol: "canopyx/2", type: "grid", id: "servers", label: "Servers", pageSize: 200, selection: "single",
  source: { kind: "inline" }, columns: columns(), rows, reporting: { responsive: true, responsiveDetails: "inline" }, ...patch });

async function open(page, width, patch, theme = "light", setup = "") {
  await page.setViewportSize({ width, height: 844 });
  await page.route("http://canopyx.test/child", route => route.fulfill({ contentType: "text/html", body: viewPage(definition(patch), theme).replace("</head>", "<script>" + setup + "</script></head>") }));
  await page.goto("http://canopyx.test/child");
  await page.locator("[data-canopyx-host]").evaluate(host => host.canopyx.ready);
  await settleGrid(page);
}
const record = (page, id) => page.locator(`.cx-row[data-cx-id="${id}"]`);
const toggleOf = (page, id) => record(page, id).locator(".cx-hidden-fields");
const childOf = (page, id) => page.locator(`.cx-detail-row[data-cx-detail="${id}"]`);
const api = (page, source) => page.locator("[data-canopyx-host]").evaluate((host, text) => new Function("api", "return " + text)(host.canopyx), source);
// The titles "+N" names, and the hidden columns as the reader sees them in the header.
const hiddenTitles = page => page.evaluate(() => {
  const shown = [...document.querySelectorAll(".cx-hcell")].map(cell => cell.textContent.trim());
  const line = [...document.querySelector(".cx-row[data-cx-id]").querySelectorAll(".cx-phone-field-title")].map(item => item.textContent.replace(/:$/, ""));
  return { shown, line };
});

for (const theme of ["light", "dark"]) {
  test("at 390 px a click toggles the child row with the hidden fields, presenters and links (" + theme + ")", async ({ page }) => {
    await open(page, 390, theme === "light" ? { live: {} } : {}, theme);
    const toggle = toggleOf(page, "r0001");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    const named = (await toggle.getAttribute("title")).split(", ");
    await toggle.click();
    const child = childOf(page, "r0001");
    await expect(child).toHaveAttribute("role", "row");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(child.locator(".cx-detail-body")).toHaveAttribute("aria-label", "Hidden columns of server-0001");
    // The child row lists exactly the fields "+N" counts, in column order, none of them shown in the header or the record line.
    const terms = await child.locator("dt").allTextContents();
    expect(terms).toEqual(named);
    const { shown, line } = await hiddenTitles(page);
    expect(terms.some(title => shown.includes(title) || line.includes(title))).toBe(false);
    expect(terms.length + line.length + shown.length).toBe(7);
    const value = title => child.locator(".cx-detail-field").filter({ has: page.locator("dt", { hasText: new RegExp("^" + title + "$") }) }).locator("dd");
    if (terms.includes("State")) { await expect(value("State")).toHaveText("Warn"); await expect(value("State")).toHaveClass(/warn/); }
    if (terms.includes("Site")) await expect(value("Site").locator("a")).toHaveAttribute("href", "https://example.test/site/1");
    if (terms.includes("Amount")) await expect(value("Amount")).toHaveText("3");
    // The child row sits directly under its record and pushes the next record down by its measured height.
    await settleGrid(page);
    const layout = await page.evaluate(() => {
      const child = document.querySelector(".cx-detail-row").getBoundingClientRect(), owner = document.querySelector('.cx-row[data-cx-id="r0001"]').getBoundingClientRect();
      const next = document.querySelector('.cx-row[data-cx-id="r0002"]').getBoundingClientRect(), grid = document.querySelector(".cx-grid");
      return { above: child.top - owner.bottom, below: next.top - child.bottom, height: child.height, overflow: grid.scrollWidth - grid.clientWidth };
    });
    expect(Math.abs(layout.above)).toBeLessThan(2); expect(Math.abs(layout.below)).toBeLessThan(2);
    expect(layout.height).toBeGreaterThan(60); expect(layout.overflow).toBeLessThanOrEqual(1);
    const axe = await new AxeBuilder({ page }).include(".cx-host").analyze();
    expect(axe.violations).toEqual([]);
    if (theme === "light") {
      await api(page, "api.updateRows([{ id: 'r0001', cells: { name: 'renamed-server' } }])");
      await expect(child.locator(".cx-detail-body")).toHaveAttribute("aria-label", "Hidden columns of renamed-server");
    }
    // A click on "+N" never opens the record drawer; a second click collapses.
    await expect(page.locator(".cx-drawer")).toHaveCount(0);
    await toggle.click();
    await expect(child).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
  });
}

test("child-row links are keyboard reachable and follow the grid's cancellable link event", async ({ page }) => {
  const linkedRows = rows.map(row => row.id === "r0000" ? { ...row, cells: { ...row.cells,
    amount: { value: 0, href: "/amount/0" } } } : row);
  const fillers = Array.from({ length: 48 }, (_, index) => ({ id: "extra" + index, title: "Extra " + index, kind: "text", width: 160 }));
  const fields = columns().map(column => column.id === "site" ? { ...column, wrap: true } : column);
  fields.splice(5, 0, ...fillers);
  await open(page, 390, { rows: linkedRows, columns: fields });
  const host = page.locator("[data-canopyx-host]");
  await host.evaluate(element => {
    window.detailLinks = [];
    element.addEventListener("canopyx:link", event => {
      event.preventDefault();
      const { id, column, href } = event.detail;
      window.detailLinks.push({ id, column, href });
    });
  });
  await toggleOf(page, "r0000").click();
  const child = childOf(page, "r0000"), site = child.getByRole("link", { name: "Site 0" });
  const amount = child.getByRole("link", { name: "0", exact: true });
  await child.focus();
  await page.keyboard.press("Enter");
  await expect(site).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("http://canopyx.test/child");
  await expect(amount).not.toBeInViewport();
  await page.keyboard.press("Tab");
  await expect(amount).toBeFocused();
  await expect(amount).toBeInViewport();
  await page.keyboard.press("Shift+Tab");
  await expect(site).toBeFocused();
  await expect(site).toBeInViewport();
  await amount.click();
  expect(await page.evaluate(() => window.detailLinks)).toEqual([
    { id: "r0000", column: "site", href: "https://example.test/site/0" },
    { id: "r0000", column: "amount", href: "http://canopyx.test/amount/0" }
  ]);
  await expect(page).toHaveURL("http://canopyx.test/child");
});

test("keyboard: cell navigation reaches the toggle, Enter and Space toggle, focus moves into the child and back", async ({ page }) => {
  await open(page, 390);
  const events = [];
  await page.exposeFunction("childEvent", detail => events.push(detail));
  await page.locator("[data-canopyx-host]").evaluate(host => host.addEventListener("canopyx:detail", event => window.childEvent(event.detail)));
  await record(page, "r0000").focus();
  await page.keyboard.press("F2");
  for (let step = 0; step < 4 && !await page.evaluate(() => document.activeElement.matches(".cx-hidden-fields")); step++) await page.keyboard.press("ArrowRight");
  await expect(toggleOf(page, "r0000")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(childOf(page, "r0000")).toBeVisible();
  await expect(toggleOf(page, "r0000")).toHaveAttribute("aria-expanded", "true");
  await expect(toggleOf(page, "r0000")).toBeFocused();
  await expect(page.locator(".cx-drawer")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(childOf(page, "r0000")).toHaveCount(0);
  await expect(toggleOf(page, "r0000")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(childOf(page, "r0000")).toBeVisible();
  expect(events).toEqual([{ id: "r0000", expanded: true }, { id: "r0000", expanded: false }, { id: "r0000", expanded: true }]);
  // The child row is the next row of the grid, and its content takes focus with Enter.
  await page.keyboard.press("Escape");
  await expect(record(page, "r0000")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(childOf(page, "r0000")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => !!document.activeElement.closest(".cx-detail-body.cx-detail-fields"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(childOf(page, "r0000")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(record(page, "r0000")).toBeFocused();
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
  await expect(record(page, "r0001")).toBeFocused();
});

test("expanded child rows survive scrolling far away and back, and collapse when the columns fit again", async ({ page }) => {
  await open(page, 390);
  for (const id of ["r0000", "r0002", "r0005"]) await api(page, "api.expandDetail('" + id + "')");
  await settleGrid(page);
  expect(await api(page, "api.getExpandedDetails()")).toEqual(["r0000", "r0002", "r0005"]);
  await expect(page.locator(".cx-detail-row")).toHaveCount(3);
  const grid = page.locator(".cx-grid");
  await grid.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await settleGrid(page);
  await expect(page.locator(".cx-detail-row")).toHaveCount(0);
  await grid.evaluate(element => { element.scrollTop = 0; });
  await settleGrid(page);
  await expect(page.locator(".cx-detail-row")).toHaveCount(3);
  await expect(toggleOf(page, "r0002")).toHaveAttribute("aria-expanded", "true");
  await expect(childOf(page, "r0002").locator("dt").first()).toBeVisible();
  // At 1440 px every column fits: no "+N", no child rows, and the grid counts only its records again.
  await childOf(page, "r0002").focus();
  await page.setViewportSize({ width: 1440, height: 844 });
  await settleGrid(page);
  await expect(page.locator(".cx-hidden-fields")).toHaveCount(0);
  await expect(page.locator(".cx-detail-row")).toHaveCount(0);
  expect(await api(page, "api.getExpandedDetails()")).toEqual([]);
  await expect(record(page, "r0002")).toBeFocused();
  // Narrow again: the records come back collapsed.
  await page.setViewportSize({ width: 390, height: 844 });
  await settleGrid(page);
  await expect(toggleOf(page, "r0002")).toHaveAttribute("aria-expanded", "false");
});

test("at 1440 px a grid too wide for the page lists its hidden fields inline as well", async ({ page }) => {
  // Optional columns give way on a wide page too (fit to width) and wait behind "+N".
  await open(page, 1440, { columns: columns(520).map(({ width, ...column }, index) => index > 2 ? { ...column, priority: "optional" } : { ...column, width, fixed: index > 0 }) });
  const toggle = toggleOf(page, "r0003");
  await expect(toggle).toBeVisible();
  const named = (await toggle.getAttribute("title")).split(", ");
  expect(named.length).toBeGreaterThan(0);
  await toggle.click();
  await expect(childOf(page, "r0003").locator("dt")).toHaveText(named);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const axe = await new AxeBuilder({ page }).include(".cx-host").analyze();
  expect(axe.violations).toEqual([]);
});

test("inline details reopen on return to the same result page and can close from another page", async ({ page }) => {
  await open(page, 390, { presentation: "paged", pageLength: 4, pageSize: 4, rows: rows.slice(0, 5) });
  const expanded = ["r0000", "r0001", "r0002"];
  for (const id of expanded) await api(page, "api.expandDetail('" + id + "')");
  await expect(page.locator(".cx-detail-row .cx-detail-body")).toHaveCount(3);
  await api(page, "api.nextPage()");
  await expect(record(page, "r0004")).toBeVisible();
  expect(await api(page, "api.getExpandedDetails()")).toEqual(expanded);
  await api(page, "api.previousPage()");
  for (const id of expanded) await expect(childOf(page, id).locator("dt").first()).toBeVisible();
  await api(page, "api.nextPage()");
  await api(page, "api.collapseDetail('r0000')");
  await api(page, "api.previousPage()");
  await expect(toggleOf(page, "r0000")).toHaveAttribute("aria-expanded", "false");
  await expect(childOf(page, "r0000")).toHaveCount(0);
});

test("projected host renderers fall back to text and dispose their resources when recycled", async ({ page }) => {
  const presented = columns().map(column => column.id === "site" ? { ...column, presenter: { kind: "link" } } : column);
  await open(page, 390, { columns: presented, pageSize: 20 }, "light", `
    window.activeNotes = 0;
    CanopyX.configure('servers', { cachePageLimit: 2, renderers: {
      site() { return false; },
      note(row, element, context) {
        element.textContent = row.cells.note; activeNotes++;
        context.onDispose(() => activeNotes--);
        return true;
      }
    } });
  `);
  await api(page, "api.expandDetail('r0001')");
  const child = childOf(page, "r0001");
  await expect(child.getByText("Site 1")).toBeVisible();
  await expect(child.getByText("Note 1")).toBeVisible();
  expect(await page.evaluate(() => window.activeNotes)).toBe(1);
  await api(page, "api.scrollToRow(1900)");
  await expect(child).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.activeNotes)).toBe(0);
  expect(await api(page, "api.getExpandedDetails()")).toEqual(["r0001"]);
  await api(page, "api.collapseDetail('r0001')");
  await api(page, "api.scrollToRow(0)");
  await expect(toggleOf(page, "r0001")).toHaveAttribute("aria-expanded", "false");
});

test("switching from Fit to Cards closes inline details and keeps the wide card layout", async ({ page }) => {
  await open(page, 1000, { layout: { modes: ["fit", "cards"] },
    columns: columns(360).map(({ width, ...column }, index) => index > 2 ?
      { ...column, priority: "optional" } : { ...column, width, fixed: index > 0 }) });
  const grid = page.locator(".cx-grid"), count = await grid.getAttribute("aria-rowcount");
  await toggleOf(page, "r0000").click();
  await expect(childOf(page, "r0000")).toBeVisible();
  await expect(grid).toHaveAttribute("aria-rowcount", String(Number(count) + 1));
  await api(page, "api.setLayout({ mode: 'cards' })");
  await settleGrid(page);
  await expect(childOf(page, "r0000")).toHaveCount(0);
  await expect(grid).toHaveAttribute("aria-rowcount", count);
  expect(await api(page, "api.getExpandedDetails()")).toEqual([]);
  const first = await record(page, "r0000").boundingBox(), second = await record(page, "r0001").boundingBox();
  expect(second.x).toBeGreaterThan(first.x);
  expect(second.y).toBeCloseTo(first.y);
  await api(page, "api.setLayout({ mode: 'fit' })");
  await expect(toggleOf(page, "r0000")).toHaveAttribute("aria-expanded", "false");
});

test("the default keeps +N on the record drawer", async ({ page }) => {
  await open(page, 390, { reporting: { responsive: true } });
  const toggle = toggleOf(page, "r0001");
  await expect(toggle).not.toHaveAttribute("aria-expanded", /./);
  await toggle.click();
  await expect(page.locator(".cx-detail-row")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
});
