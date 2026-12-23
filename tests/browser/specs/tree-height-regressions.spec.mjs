import { expect, test } from "@playwright/test";
import { nextFrames, viewPage } from "./support.mjs";

test("initial tree height stays fitted throughout a pressed expander on a scrolled page", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "view", id: "height-background", label: "Background",
    columns: [{ id: "name", title: "Name", width: 320 }], source: { kind: "inline" }, roots: [] };
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(async () => {
    const id = "height-sidecar", base = { protocol: "canopyx/2" };
    CanopyXSidecar.push([id, "manifest", { ...base, type: "manifest", view: id, root: "r/0" }]);
    CanopyXSidecar.push([id, "r/0", { ...base, type: "page", parent: null, offset: 0, total: 1, next: null,
      items: [{ id: "parent", label: "Parent", hasChildren: true }] }]);
    CanopyXSidecar.push([id, "parent", { ...base, type: "page", parent: "parent", offset: 0, total: 1, next: null,
      items: [{ id: "child", label: "Child" }] }]);
    const host = document.createElement("div"); host.id = "height-sidecar"; document.body.appendChild(host);
    window.heightPress = {};
    const observer = new MutationObserver(() => {
      if (host.querySelector('[data-cx-id="parent"]')) {
        heightPress.firstRowsHeight = host.getBoundingClientRect().height;
        observer.disconnect();
      }
    });
    observer.observe(host, { childList: true, subtree: true });
    for (const type of ["pointerdown", "pointerup"]) document.addEventListener(type, event => {
      if (event.button !== 0) return;
      heightPress[type] = { scroll: scrollY, height: host.getBoundingClientRect().height,
        target: event.target.closest(".cx-exp")?.closest(".cx-row")?.dataset.cxId };
    }, true);
    const api = CanopyX.createTreeGrid(host, { view: { ...document.querySelector(".cx-host").canopyx.view,
      id, source: { kind: "sidecar", base: "/data/" } } });
    await api.ready;
  });
  const parent = page.locator('#height-sidecar [data-cx-id="parent"]');
  // A held press spans the old deferred initial fit, as an ordinary pointer press can.
  await parent.locator(".cx-exp").click({ delay: 80 });
  await expect(page.locator('#height-sidecar [data-cx-id="child"]')).toBeVisible();
  await expect(parent).toHaveAttribute("aria-expanded", "true");
  await expect(parent).toBeFocused();
  const result = await page.evaluate(() => heightPress);
  expect(result.pointerdown.scroll).toBeGreaterThan(0);
  expect(result.pointerdown.target).toBe("parent");
  expect(result.pointerup.target).toBe("parent");
  expect(result.firstRowsHeight).toBe(result.pointerdown.height);
  expect(result.pointerup.height).toBe(result.pointerdown.height);
  expect(result.pointerup.scroll).toBe(result.pointerdown.scroll);
});

test("a loading placeholder leaves the first data rows free to fit before they appear", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "view", id: "height-loading", label: "Loading height",
    columns: [{ id: "name", title: "Name", width: 320 }], source: { kind: "inline" }, roots: [] };
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(() => {
    const host = document.createElement("div"); host.id = "height-loading"; document.body.appendChild(host);
    const api = CanopyX.createTreeGrid(host, { view: { ...document.querySelector(".cx-host").canopyx.view,
      id: "height-delayed-data" }, source: { page: () => new Promise(resolve => { window.resolveHeightRoots = resolve; }) } });
    window.heightLoadingReady = api.ready;
  });
  await expect(page.locator('#height-loading [data-cx-status="loading"]')).toBeVisible();
  const firstData = await page.evaluate(async () => {
    const host = document.querySelector("#height-loading");
    const firstRows = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        const last = host.querySelector('[data-cx-id="third"]');
        if (!last) return;
        const grid = host.querySelector(".cx-grid"), rowBox = last.getBoundingClientRect(), gridBox = grid.getBoundingClientRect();
        observer.disconnect();
        resolve({ allRowsFit: rowBox.bottom <= gridBox.bottom - grid.clientTop + 1,
          dataRows: host.querySelectorAll("[data-cx-id]").length });
      });
      observer.observe(host, { childList: true, subtree: true });
    });
    resolveHeightRoots({ items: [{ id: "first", label: "First" }, { id: "second", label: "Second" },
      { id: "third", label: "Third" }], total: 3, next: null });
    await heightLoadingReady;
    return firstRows;
  });
  expect(firstData).toEqual({ allRowsFit: true, dataRows: 3 });
});

test("one root replacing an equal-height loading row finishes its initial fit before later expansion", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "view", id: "height-single-root", label: "Single root height",
    columns: [{ id: "name", title: "Name", width: 320 }], source: { kind: "inline" }, roots: [] };
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(() => {
    const host = document.createElement("div"); host.id = "height-single-root"; document.body.appendChild(host);
    window.singleRootApi = CanopyX.createTreeGrid(host, { view: { ...document.querySelector(".cx-host").canopyx.view,
      id: "height-single-root-data" }, source: { page: parent => parent
        ? Promise.resolve({ items: [{ id: "first-child", label: "First child" }, { id: "second-child", label: "Second child" },
          { id: "third-child", label: "Third child" }], total: 3, next: null })
        : new Promise(resolve => { window.resolveSingleRoot = resolve; }) } });
  });
  await expect(page.locator('#height-single-root [data-cx-status="loading"]')).toBeVisible();
  await nextFrames(page);
  await page.evaluate(async () => {
    resolveSingleRoot({ items: [{ id: "parent", label: "Parent", hasChildren: true, childCount: 3 }], total: 1, next: null });
    await singleRootApi.ready;
  });
  await expect(page.locator('#height-single-root [data-cx-id="parent"]')).toBeVisible();
  await nextFrames(page);
  const expansion = await page.evaluate(async () => {
    const host = document.querySelector("#height-single-root"), height = host.getBoundingClientRect().height;
    const result = await singleRootApi.expandPath(["parent", "first-child"]);
    return { id: result.id, before: height, after: host.getBoundingClientRect().height,
      focus: document.activeElement?.getAttribute("data-cx-id") };
  });
  expect(expansion.id).toBe("first-child");
  expect(expansion.focus).toBe("first-child");
  // Newly revealed rows fit before they can be pressed; the first root still had its own earlier fit.
  expect(expansion.after).toBeGreaterThan(expansion.before);
  await expect(page.locator('#height-single-root [data-cx-id="third-child"]')).toBeVisible();
  await expect(page.locator('#height-single-root [data-cx-id="first-child"]')).toBeFocused();
});

// Everything below a tree moves when its height changes, so a press down there is lost if a fit comes between press and release.
test("a tree whose room changes fits at once, so a press below it still counts", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "view", id: "height-room", label: "Room",
    columns: [{ id: "name", title: "Name", width: 320 }], source: { kind: "inline" }, roots: ["a", "b", "c"].map(id => ({ id, label: "Row " + id })) };
  // The page holds back every short timer once asked to, so a fit that waits for one can only run after the press.
  await page.addInitScript(() => {
    const native = window.setTimeout; window.heldTimers = null;
    window.setTimeout = (run, delay, ...args) => window.heldTimers && delay > 0 && delay < 250 ? (heldTimers.push(() => run(...args)), 0) : native(run, delay, ...args);
  });
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(() => {
    const below = document.createElement("button"); below.id = "below"; below.textContent = "Below"; below.style.cssText = "display:block;height:20px";
    window.presses = 0; below.addEventListener("click", () => presses++); document.querySelector(".cx-host").after(below);
  });
  await expect.poll(() => page.locator(".cx-host").evaluate(host => host.style.maxHeight)).not.toBe("");
  await nextFrames(page);
  const height = () => page.locator(".cx-host").evaluate(host => host.offsetHeight), before = await height();
  await page.evaluate(() => { heldTimers = []; document.querySelector(".cx-host").style.padding = "24px 16px"; });
  await nextFrames(page); await nextFrames(page);
  const box = await page.locator("#below").boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.evaluate(() => { for (const run of heldTimers.splice(0)) run(); heldTimers = null; });
  await nextFrames(page);
  await page.mouse.up();
  expect(await page.evaluate(() => presses)).toBe(1);
  expect(await height()).toBeGreaterThan(before);
});
