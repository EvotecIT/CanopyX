import { test, expect } from "@playwright/test";
import { api, definition, drawer } from "./record-panel-fixtures.mjs";
import { settleOverlayMotion, viewPage } from "./support.mjs";
import { openUi } from "./ui-support.mjs";

const plainTree = {
  protocol: "canopyx/2", type: "view", id: "plain-tree", label: "Plain tree", rowHeight: 28, pageSize: 100, selection: "single",
  columns: [{ id: "name", title: "Name", kind: "text", width: 200 }, { id: "owner", title: "Owner", kind: "text", width: 120 }],
  source: { kind: "inline" },
  roots: [{ id: "a", label: "Alpha", cells: { owner: "Team A" } }]
};
const views = {
  "grid record panel": () => definition(),
  "plain grid": () => { const view = definition(); delete view.record; return view; },
  "plain tree": () => plainTree
};
const opened = { "grid record panel": "c001", "plain grid": "c001", "plain tree": "a" };

async function openView(page, name, theme = "light", width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await page.route("http://canopyx.test/resize.html", route => route.fulfill({ contentType: "text/html", body: viewPage(views[name](), theme) }));
  await page.goto("http://canopyx.test/resize.html");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(api + ".ready");
}

async function openRecord(page, name) {
  await page.evaluate(`${api}.openDetails(${JSON.stringify(opened[name])})`);
  const sheet = drawer(page);
  await expect(sheet).toBeVisible();
  await settleOverlayMotion(sheet);
  return sheet;
}

const shownWidth = sheet => sheet.evaluate(dialog => Math.round(dialog.getBoundingClientRect().width));

for (const name of Object.keys(views)) for (const theme of ["light", "dark"]) {
  test(`the ${name} drawer resizes by dragging and remembers the width (${theme})`, async ({ page }) => {
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await openView(page, name, theme);
    let sheet = await openRecord(page, name);
    const handle = sheet.getByRole("separator", { name: "Resize panel" });
    await expect(handle).toBeVisible();
    await expect(handle).toHaveAttribute("aria-orientation", "vertical");
    const before = await shownWidth(sheet);
    await expect(handle).toHaveAttribute("aria-valuenow", String(before));
    // The line on the edge shows while the reader points at it, in either theme.
    await handle.hover();
    await expect.poll(() => handle.evaluate(element => getComputedStyle(element, "::after").backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");

    // The handle is on the drawer's left edge: dragging it left widens the drawer, past the record panel's own maximum.
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 300, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    const wider = await shownWidth(sheet);
    expect(Math.abs(wider - (before + 300))).toBeLessThanOrEqual(2);
    await expect(handle).toHaveAttribute("aria-valuenow", String(wider));

    // The next drawer of the same view opens at the reader's width, also after the page reloads.
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await page.reload();
    await page.waitForSelector("[data-cx-ready]");
    await page.evaluate(api + ".ready");
    sheet = await openRecord(page, name);
    expect(Math.abs(await shownWidth(sheet) - wider)).toBeLessThanOrEqual(2);

    // A double-click returns it to the drawer's own width and forgets the reader's.
    await sheet.getByRole("separator", { name: "Resize panel" }).dblclick();
    expect(await shownWidth(sheet)).toBe(before);
    expect(await page.evaluate(id => localStorage.getItem("canopyx:drawer-width:" + id), views[name]().id)).toBeNull();
    expect(errors).toEqual([]);
  });
}

test("the drawer handle resizes from the keyboard within its bounds", async ({ page }) => {
  await openView(page, "grid record panel");
  const sheet = await openRecord(page, "grid record panel");
  const handle = sheet.getByRole("separator", { name: "Resize panel" });
  const start = await shownWidth(sheet);
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  expect(await shownWidth(sheet)).toBe(start + 16);
  await page.keyboard.press("Shift+ArrowLeft");
  expect(await shownWidth(sheet)).toBe(start + 80);
  await page.keyboard.press("ArrowRight");
  expect(await shownWidth(sheet)).toBe(start + 64);
  await page.keyboard.press("Home");
  expect(await shownWidth(sheet)).toBe(320);
  await expect(handle).toHaveAttribute("aria-valuemin", "320");
  await page.keyboard.press("End");
  expect(await shownWidth(sheet)).toBe(1440 - 48);
  await expect(handle).toHaveAttribute("aria-valuemax", String(1440 - 48));
  await expect(handle).toHaveAttribute("aria-valuenow", String(1440 - 48));
  // Arrow keys on the handle don't step to another record, and the handle keeps the focus.
  await expect(sheet.locator("h4")).toHaveText(/host1\.example\.test/);
  await expect(handle).toBeFocused();
  // A remembered width larger than a later window is held inside it.
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect.poll(() => shownWidth(sheet)).toBe(1000 - 48);
});

test("a phone-width drawer stays full width without a handle, and keeps the wide width for wide screens", async ({ page }) => {
  await openView(page, "grid record panel");
  await page.evaluate(() => localStorage.setItem("canopyx:drawer-width:certificates", "900"));
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = await openRecord(page, "grid record panel");
  await expect(sheet).toHaveAttribute("data-phone", "true");
  await expect(sheet.locator(".cx-drawer-resize")).toBeHidden();
  expect(await shownWidth(sheet)).toBe(390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(sheet.getByRole("separator", { name: "Resize panel" })).toBeVisible();
  await expect.poll(() => shownWidth(sheet)).toBe(900);
});

test("a markup drawer opts in with data-resizable and a start drawer widens to the right", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openUi(page, `<button id="filters-trigger">Open filters</button>
    <dialog id="filters" class="cx-drawer" data-cx-drawer data-cx-trigger="filters-trigger" data-side="start" data-resizable="true" aria-labelledby="filters-title">
      <header data-cx-part="header"><h2 id="filters-title">Filters</h2><button class="cx-overlay-close" data-cx-close aria-label="Close"></button></header>
      <div data-cx-part="body">Body</div></dialog>
    <dialog id="plain" class="cx-drawer" data-cx-drawer data-side="end" aria-labelledby="plain-title"><h2 id="plain-title">Plain</h2></dialog>`);
  await page.getByRole("button", { name: "Open filters" }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await settleOverlayMotion(sheet);
  const handle = sheet.getByRole("separator", { name: "Resize panel" });
  const start = await shownWidth(sheet), box = await handle.boundingBox();
  expect(box.x + box.width).toBeGreaterThan(start - 12);
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  expect(await shownWidth(sheet)).toBe(start + 16);
  expect(await page.evaluate(() => localStorage.getItem("canopyx:drawer-width:filters"))).toBe(String(start + 16));
  await expect(page.locator("#plain .cx-drawer-resize")).toHaveCount(0);
});
