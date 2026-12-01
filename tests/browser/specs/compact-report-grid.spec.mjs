import { test, expect } from "@playwright/test";
import { settleGrid, viewPage } from "./support.mjs";

const nonce = "Y29tcGFjdC1yZXBvcnQ";
const cardUrl = "http://canopyx.test/report-card";
const fields = ["Owner", "Region", "Site", "Window", "Tier", "Note"];
const rows = Array.from({ length: 16 }, (_, index) => ({
  id: "r" + index,
  cells: { name: (index ? "Backup " : "Primary ") + "gateway " + (index + 1), score: 9200 + index,
    ...Object.fromEntries(fields.map(field => [field, ({ Owner: "Infrastructure", Region: "West Europe", Site: "Harbour", Window: "Sunday", Tier: "Core", Note: "Renewed" })[field]])) }
}));
const view = (patch = {}) => ({ protocol: "canopyx/2", type: "grid", id: "inventory", label: "Gateway inventory", rowHeight: 32,
  pageSize: 4, selection: "multiple", search: true, source: { kind: "inline" }, toolbarMode: "compact",
  columns: [
    { id: "name", title: "Gateway", kind: "text", width: 165, fixed: true, rowHeader: true, alwaysVisible: true, filterable: true },
    { id: "score", title: "Score", kind: "number", width: 80, fixed: true, alwaysVisible: true, filterable: true },
    ...fields.map((id, index) => ({ id, title: id, kind: "text", width: 150, fixed: true, priority: index + 1 }))
  ],
  rows: rows.slice(0, 6), reporting: { responsive: true, responsiveDisclosure: "compact" }, ...patch
});

async function open(page, { definition = view(), width = 360, theme = "light", setup = "", hostContent = "", hiddenContents = false, beforeSettle } = {}) {
  const html = viewPage(definition, theme)
    .replace("<style>", `<style nonce="${nonce}">:root{--hfx-card-padding-x:12px;color-scheme:${theme}}body{background:Canvas}.report-card{width:min(100%,${width}px);margin:16px auto;background:Canvas}.report-card[data-test-concealed]{content-visibility:hidden}`)
    .replace("<script>", `<script nonce="${nonce}">`)
    .replace("</title>", `</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E">`)
    .replace("</head>", `<script nonce="${nonce}">${setup}</script></head>`)
    .replace('class="cx-host" data-canopyx-host', 'class="cx-host" data-canopyx-host data-cx-chrome="embedded" data-cx-height="640px"')
    .replace('<body class="cx-page">', `<body class="cx-page" data-hfx-theme="${theme}"><section class="report-card" aria-label="Gateway availability">`)
    .replace('<script type="application/json" class="cx-config">', hostContent + '<script type="application/json" class="cx-config">')
    .replace("</body>", "</section></body>");
  const markup = hiddenContents ? html.replace('<section class="report-card"', '<section class="report-card" data-test-concealed') : html;
  const violations = [];
  page.on("pageerror", error => violations.push(error.message));
  await page.addInitScript(() => {
    window.cspErrors = [];
    document.addEventListener("securitypolicyviolation", event => window.cspErrors.push(event.effectiveDirective));
  });
  await page.route(cardUrl, route => route.fulfill({ contentType: "text/html", body: markup,
    headers: { "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; font-src data:` } }));
  await page.goto(cardUrl);
  const host = page.locator("[data-canopyx-host]");
  await expect(host).toHaveAttribute("data-cx-ready", "true");
  if (beforeSettle) await beforeSettle(host);
  await settleGrid(page);
  return async () => expect([...violations, ...await page.evaluate(() => window.cspErrors)]).toEqual([]);
}

function gridLocators(page) {
  const row = page.locator('.cx-row[data-cx-id="r0"]');
  return { row, toggle: row.getByRole("button", { name: /^\+\d+ columns?:/ }),
    tools: page.getByRole("button", { name: "Grid tools", exact: true }), toolbar: page.locator(".cx-toolbar") };
}

async function expectTrailingTarget(row, toggle, size) {
  const bounds = await toggle.boundingBox();
  const last = row.locator(".cx-cell").last();
  const cell = await last.boundingBox();
  const value = await last.locator(".cx-text").boundingBox();
  expect(bounds.width).toBeGreaterThanOrEqual(size);
  expect(bounds.height).toBeGreaterThanOrEqual(size);
  expect(bounds.x).toBeGreaterThanOrEqual(value.x + value.width);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(cell.x + cell.width);
  const rowBox = await row.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(rowBox.y);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(rowBox.y + rowBox.height);
}

test("a 360 px card keeps the disclosure beside the last value and opens the drawer from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const check = await open(page);
  const { row, toggle, tools, toolbar } = gridLocators(page);
  await expectTrailingTarget(row, toggle, 24);
  await expect(toolbar.getByRole("button")).toHaveCount(1);
  await expect(tools).toBeVisible();
  await expect(row.locator(".cx-cell").last().getByText("9,200")).toBeVisible();
  const title = await toggle.getAttribute("title");
  expect(title).toContain("Note");
  await expect(toggle).toHaveAccessibleName(new RegExp(title + "$"));
  await row.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog", { name: /Primary gateway 1/ });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await check();
});

test.describe("touch phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the 44 px trailing target expands inline fields in dark mode without a disclosure line", async ({ page }) => {
    const reporting = { responsive: true, responsiveDetails: "inline", responsiveDisclosure: "compact" };
    const check = await open(page, { width: 390, theme: "dark", definition: view({ reporting }) });
    const { row, toggle } = gridLocators(page);
    await expectTrailingTarget(row, toggle, 44);
    await expect(row.locator(".cx-phone-fields .cx-hidden-fields")).toHaveCount(0);
    const names = (await toggle.getAttribute("title")).split(", ");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.tap();
    const child = page.locator('.cx-detail-row[data-cx-detail="r0"]');
    await expect(child.locator("dt")).toHaveText(names);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Space");
    await expect(child).toHaveCount(0);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await check();
  });
});

test("the tools panel opens under its button before the next frame", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { definition: view({ toolbar: { more: false, views: false, count: false } }) });
  const { tools } = gridLocators(page);
  // Opening the details queues its toggle event, and a frame can come first. The panel is placed before then, or, while the
  // overlay part loads on the first open, transparent.
  const toolsBottom = await tools.boundingBox().then(box => box.y + box.height);
  const opened = () => page.evaluate(async () => {
    const details = document.querySelector(".cx-grid-compact-tools"), panel = details.querySelector(".cx-grid-panel");
    details.open = true;
    await null;
    return { shown: panel.checkVisibility({ opacityProperty: true }), top: panel.getBoundingClientRect().top };
  });
  const first = await opened();
  if (first.shown) expect(Math.abs(first.top - toolsBottom)).toBeLessThan(16);
  const menu = page.getByRole("dialog", { name: "Grid tools", exact: true });
  await expect(menu).toBeVisible();
  expect(Math.abs((await menu.boundingBox()).y - toolsBottom)).toBeLessThan(16);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  const again = await opened();
  expect(again.shown).toBe(true);
  expect(Math.abs(again.top - toolsBottom)).toBeLessThan(16);
});

test("the compact tools work by keyboard while search, filters and selection remain visible", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ forcedColors: "active" });
  const check = await open(page, { definition: view({ toolbar: { more: false, views: false, count: false } }),
    hostContent: '<span data-cx-slot="end">Gateway inventory controls</span>' });
  const { row, toggle, tools, toolbar } = gridLocators(page);
  await expect(toolbar.getByText("Gateway inventory controls")).toBeVisible();
  if (await page.evaluate(() => matchMedia("(forced-colors: active)").matches)) {
    await expect(toggle).toHaveCSS("border-top-style", "solid");
  }
  await tools.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: "Grid tools", exact: true });
  await expect(menu).toBeVisible();
  const menuBounds = await menu.boundingBox();
  const toolsBounds = await tools.boundingBox();
  expect(menuBounds.width).toBeLessThanOrEqual(360);
  expect(Math.abs(menuBounds.y - (toolsBounds.y + toolsBounds.height))).toBeLessThan(16);
  await page.keyboard.press("Tab");
  await expect(menu.getByRole("searchbox")).toBeFocused();
  await expect(menu.getByRole("button", { name: "Export", exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Views", exact: true })).toHaveCount(0);
  const columns = menu.getByRole("button", { name: "Columns", exact: true });
  await columns.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Columns", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(columns).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();

  await row.focus();
  await page.keyboard.press("/");
  const search = menu.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("Primary");
  await expect(page.getByRole("button", { name: "Clear search: Primary" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tools).toBeFocused();
  await expect(menu).toBeHidden();
  await page.locator("[data-canopyx-host]").evaluate(async host => {
    await host.canopyx.setQuery({ search: "Primary", filters: [{ column: "score", operator: "ge", values: [9200] }] });
    host.canopyx.setSelection(["r0"]);
  });
  await expect(page.getByRole("button", { name: /^Remove condition: Score/ })).toBeVisible();
  await expect(toolbar.getByRole("status")).toContainText("1");
  await expect(toolbar.getByRole("button", { name: "Clear selection" })).toBeVisible();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Primary");
  await expect(menu.getByRole("button", { name: /Filters/ })).toBeVisible();
  await check();
});

test("auto holds its first count and width decision through live arrivals and filters", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const { width, count, compact } of [
    { width: 360, count: 6, compact: true },
    { width: 1440, count: 6, compact: false },
    { width: 360, count: 16, compact: false }
  ]) {
    const check = await open(page, { width, definition: view({ toolbarMode: "auto", rows: rows.slice(0, count), live: {} }) });
    const { tools, toolbar } = gridLocators(page);
    await expect(tools).toHaveCount(compact ? 1 : 0);
    if (!compact) await expect(toolbar.getByRole("searchbox")).toBeVisible();
    const height = (await toolbar.boundingBox()).height;
    const header = page.getByRole("columnheader", { name: "Gateway" });
    const headerTop = (await header.boundingBox()).y;
    const host = page.locator("[data-canopyx-host]");
    if (compact) {
      await host.evaluate((element, allRows) => element.canopyx.setRows(allRows), rows);
      await expect(page.getByRole("grid")).toHaveAttribute("aria-rowcount", "17");
      await expect(tools).toBeVisible();
      expect((await header.boundingBox()).y).toBe(headerTop);
    }
    await host.evaluate(element => element.canopyx.setQuery({ search: "Primary" }));
    await expect(page.getByRole("button", { name: "Clear search: Primary" })).toBeVisible();
    await settleGrid(page);
    await expect(tools).toHaveCount(compact ? 1 : 0);
    expect((await toolbar.boundingBox()).height).toBe(height);
    await check();
    await page.unroute(cardUrl);
  }
});

test("a reporting action can close the compact menu and return focus to its trigger", async ({ page }) => {
  const check = await open(page, { setup: `
    CanopyX.configure("inventory", { actions: [{ label: "Report options", render(body, { close }) {
      const button = body.appendChild(document.createElement("button"));
      button.textContent = "Apply options";
      button.onclick = close;
    } }] });
  ` });
  const { tools } = gridLocators(page);
  await tools.click();
  const menu = page.getByRole("dialog", { name: "Grid tools", exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(menu).toHaveCSS("width", "390px");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => {
    const trigger = await tools.boundingBox(), panel = await menu.boundingBox();
    return panel && Math.abs(panel.x + panel.width - trigger.x - trigger.width) < 2;
  }).toBe(true);
  await menu.getByRole("button", { name: "Report options" }).click();
  const apply = menu.getByRole("button", { name: "Apply options" });
  await expect(apply).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(tools).toBeFocused();
  await check();
});

test("the disclosure reserve hides eligible columns without inflating the data column's resize value", async ({ page }) => {
  const definition = view();
  definition.columns[1].maxWidth = 80;
  // Without the disclosure, 165 + 80 + 90 fits at 350 px. The other context fields are already hidden.
  definition.columns[2].width = 90;
  const check = await open(page, { width: 350, definition });
  const { row, toggle } = gridLocators(page);
  await expectTrailingTarget(row, toggle, 24);
  await expect(page.getByRole("columnheader", { name: "Owner" })).toHaveCount(0);
  const grid = page.getByRole("grid");
  expect(await grid.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  const resize = page.getByRole("separator", { name: "Resize Score" });
  await expect(resize).toHaveAttribute("aria-valuenow", "80");
  await expect(resize).toHaveAttribute("aria-valuemax", "80");
  await check();
});

test("host-rendered values keep their original context and their compact disclosure", async ({ page }) => {
  const setup = `
    CanopyX.configure("inventory", { renderers: {
      name(row, element) { element.textContent = row.cells.name; return true; },
      score(row, element) { element.textContent = "Score " + row.cells.score; return true; }
    } });
  `;
  for (const responsiveDisclosure of ["compact", "line"]) {
    const definition = view({ reporting: { responsive: true, responsiveDisclosure } });
    const check = await open(page, { definition, setup });
    const { row, toggle } = gridLocators(page);
    await expect(row.getByText("Primary gateway 1")).toBeVisible();
    await expect(row.getByText("Score 9200")).toBeVisible();
    await expect(row.getByText("Infrastructure")).toBeVisible();
    const cell = responsiveDisclosure === "compact" ? row.locator(".cx-cell").last() : row.locator(".cx-cell").first();
    await expect(cell.getByRole("button", { name: /^\+\d+ columns?:/ })).toBeVisible();
    await expect(toggle).toHaveAttribute("title", /Note/);
    await check();
    await page.unroute(cardUrl);
  }
});

test("compact density keeps the disclosure inside a short fixed desktop row", async ({ page }) => {
  const definition = view({ rowHeight: 26, layout: { mode: "fit", modes: ["fit"], density: "compact" } });
  definition.columns.slice(2).forEach(column => {
    delete column.fixed;
    column.minWidth = 150;
    column.priority = "optional";
  });
  const check = await open(page, { width: 710, definition });
  const { row, toggle } = gridLocators(page);
  await expectTrailingTarget(row, toggle, 24);
  await check();
});

test("auto can choose while a card has a width and its contents are hidden", async ({ page }) => {
  const check = await open(page, { definition: view({ toolbarMode: "auto" }), hiddenContents: true,
    beforeSettle: async host => {
      expect(await host.evaluate(element => element.clientWidth)).toBe(360);
      await expect(host.locator(".cx-toolbar")).toHaveJSProperty("hidden", false);
      await host.evaluate(element => element.closest(".report-card").removeAttribute("data-test-concealed"));
    } });
  await expect(gridLocators(page).tools).toBeVisible();
  await check();
});

test("changing hidden-column membership refreshes the disclosure even when the same columns fit", async ({ page }) => {
  const check = await open(page);
  const { tools, toggle } = gridLocators(page);
  await expect(toggle).toHaveAttribute("title", /Note/);
  await page.locator("[data-canopyx-host]").evaluate(host => host.canopyx.setColumnVisible("Note", false));
  await expect(toggle).not.toHaveAttribute("title", /Note/);

  await tools.click();
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await expect(toggle).toHaveAttribute("title", /Note/);
  await check();
});

test("Reset columns restores the disclosure fields for ordinal rows without changing the visible columns", async ({ page }) => {
  const definition = view({ rowIdentity: "ordinal", selection: "none",
    rows: rows.slice(0, 6).map((row, index) => ({ ...row, id: String(index) })) });
  const check = await open(page, { definition });
  const host = page.locator("[data-canopyx-host]");
  const row = host.locator('.cx-row[data-cx-id="0"]');
  const toggle = row.getByRole("button", { name: /^\+\d+ columns?:/ });
  const headers = host.getByRole("columnheader");
  await expect(headers).toHaveCount(2);
  await expect(toggle).toHaveAttribute("title", /Note/);
  await host.evaluate(element => element.canopyx.setColumnVisible("Note", false));
  await expect(toggle).not.toHaveAttribute("title", /Note/);
  await host.evaluate(element => element.canopyx.resetColumns());
  await expect(headers).toHaveCount(2);
  await expect(toggle).toHaveAttribute("title", /Note/);
  await check();
});

test("Show all preserves an unsaved host cell while column visibility is unchanged", async ({ page }) => {
  const check = await open(page, { setup: `
    CanopyX.configure("inventory", { renderers: { score(row, element) {
      const input = element.appendChild(document.createElement("input"));
      input.setAttribute("aria-label", "Score draft");
      input.value = row.cells.score;
      return true;
    } } });
  ` });
  const { row, tools } = gridLocators(page);
  const input = row.getByRole("textbox", { name: "Score draft" });
  await tools.click();
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  const showAll = page.getByRole("button", { name: "Show all", exact: true });
  await showAll.focus();
  // Set the draft after opening the menus, so the check measures Show all itself.
  await input.evaluate(element => { element.value = "Unsaved"; });
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("Unsaved");
  await check();
});
