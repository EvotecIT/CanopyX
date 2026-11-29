import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

// A grid in a host's own panel: pinned cells match the rows around them, and a short host on a phone still shows rows.
const columns = [{ id: "name", title: "Name", kind: "text", rowHeader: true, pin: "left", width: 160 }, ...["site", "state", "started", "note"].map(id => ({ id, title: id, kind: "text", width: 150 }))];
const rows = Array.from({ length: 12 }, (_, i) => ({ id: "r" + i, cells: { name: "Windows Update " + i, site: "EMEA-London", state: "Degraded", started: "2026-11-15", note: "Pending reboot after update " + i } }));
const view = { protocol: "canopyx/2", type: "grid", id: "g", label: "Incidents", rowHeight: 40, pageSize: 100, selection: "single", search: true, source: { kind: "inline" }, columns, rows };
async function open(page, width, style = "", scheme = "light") {
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width, height: 800 });
  const html = viewPage(view, "auto").replace('<div class="cx-host" data-canopyx-host', '<div class="cx-host" data-canopyx-host data-cx-chrome="embedded" style="' + style + '"').replace('<body class="cx-page">', '<body class="cx-page" style="background:rgb(120,130,140)">');
  await page.route("http://canopyx.test/card", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/card"); await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
}
const background = (page, selector) => page.locator(selector).first().evaluate(element => getComputedStyle(element).backgroundColor);

for (const scheme of ["light", "dark"]) test(`an embedded grid's pinned cells match its rows until columns scroll under them (${scheme})`, async ({ page }) => {
  await open(page, 1400, "", scheme);
  const pinned = ".cx-row [data-cx-pin]";
  await expect(page.locator(".cx-data-grid")).not.toHaveClass(/cx-scroll-x/);
  expect(await background(page, pinned)).toBe("rgba(0, 0, 0, 0)");
  await page.locator(pinned).nth(1).hover();
  expect(await background(page, ".cx-row:hover [data-cx-pin]")).toBe("rgba(0, 0, 0, 0)");
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.setSelection(["r3"]));
  expect(await background(page, '.cx-row[aria-selected="true"] [data-cx-pin]')).toBe("rgba(0, 0, 0, 0)");

  await open(page, 700, "--cx-embedded-surface:rgb(120,130,140)", scheme);
  await expect(page.locator(".cx-data-grid")).toHaveClass(/cx-scroll-x/);
  expect(await background(page, pinned)).toBe("rgb(120, 130, 140)");
  await open(page, 700, "", scheme);
  expect(await background(page, pinned)).not.toBe("rgba(0, 0, 0, 0)");
});

test("a short host on a phone keeps room for the header and more than two rows", async ({ page }) => {
  await open(page, 390, "height:200px");
  const room = () => page.evaluate(() => {
    const grid = document.querySelector(".cx-grid"), head = grid.querySelector(".cx-head") || grid.firstElementChild, row = document.querySelector(".cx-row").getBoundingClientRect().height;
    return (grid.clientHeight - document.querySelector(".cx-hrow").getBoundingClientRect().height) / row;
  });
  await expect.poll(room).toBeGreaterThanOrEqual(2);
  const settled = await page.locator(".cx-data-grid").evaluate(host => host.offsetHeight);
  await nextFrames(page);
  expect(await page.locator(".cx-data-grid").evaluate(host => host.offsetHeight)).toBe(settled);
});
