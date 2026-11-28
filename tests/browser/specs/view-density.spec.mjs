// A view's declared density wins over the page's data-hfx-density; "default" follows the page. Rows, header, cell padding
// and virtual row positions must agree, with the shared role stylesheet and with the standalone fallbacks.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo, viewPage } from "./support.mjs";

const hfxHostCss = fs.readFileSync(path.join(repo, "tests/fixtures/hfx-role-host.css"), "utf8");
const HEIGHT = { compact: 32, comfortable: 40 }, PADDING = { compact: "8px", comfortable: "12px" };

function records(type, density) {
  const rows = Array.from({ length: 200 }, (_, index) => String(index).padStart(3, "0")).map(key => ({ id: "record-" + key, cells: { name: "Record " + key, count: Number(key) } }));
  const view = { protocol: "canopyx/2", type: type === "tree" ? "view" : "grid", id: "density", label: "Records", source: { kind: "inline" },
    pageSize: 500, selection: "single", columns: [{ id: "name", title: "Name", kind: "text", rowHeader: true }, { id: "count", title: "Count", kind: "number" }] };
  // Trees declare a density through their layout options; flat grids through density.
  if (density && type === "tree") view.layout = { density };
  else if (density) view.density = density;
  return type === "tree" ? { ...view, roots: rows.map(row => ({ ...row, label: row.cells.name })) } : { ...view, rows };
}

async function open(page, { type, density, pageDensity, roles = true }) {
  const html = viewPage(records(type, density)).replace('<html lang="en">', `<html lang="en" data-hfx-density="${pageDensity}"${roles ? ' data-hfx-style="evotec"' : ""}>`)
    .replace("</head>", (roles ? `<style>${hfxHostCss}</style>` : "") + "<style>[data-canopyx-host]{height:420px}</style></head>");
  await page.route("http://canopyx.test/density", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/density");
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.ready);
  await expect(page.locator(".cx-canvas .cx-row[data-cx-id]").first()).toBeVisible();
}

// Every rendered row is one row height tall and one row height below the previous index, also after scrolling far into
// the virtual range, where the scrolled-to row starts at the top of the scroll area.
async function expectGeometry(page, height) {
  const row = page.locator(".cx-canvas .cx-row[data-cx-id]").first();
  await expect(row).toHaveCSS("height", height + "px");
  await expect(page.locator(".cx-hrow")).toHaveCSS("height", height + "px");
  await expect(page.locator(".cx-canvas .cx-cell").first()).toHaveCSS("padding-left", PADDING[height === 32 ? "compact" : "comfortable"]);
  for (const index of [0, 120]) {
    await page.locator(".cx-grid").evaluate((grid, top) => { grid.scrollTop = top; }, index * height);
    await expect(page.locator(`.cx-row[data-cx-id="record-${String(index).padStart(3, "0")}"]`)).toBeVisible();
    const layout = await page.locator(".cx-grid").evaluate((grid, index) => {
      const rows = [...grid.querySelectorAll(".cx-canvas .cx-row[data-cx-id]")].map(row => {
        const box = row.getBoundingClientRect();
        return { index: Number(row.dataset.cxId.slice(7)), top: box.top, height: box.height };
      }).sort((a, b) => a.index - b.index);
      return { rows, start: rows.find(row => row.index === index).top - grid.querySelector(".cx-hrow").getBoundingClientRect().bottom };
    }, index);
    expect(layout.rows.length).toBeGreaterThan(5);
    expect(Math.abs(layout.start)).toBeLessThanOrEqual(1);
    for (const item of layout.rows) {
      expect(item.height).toBe(height);
      expect(Math.abs(item.top - layout.rows[0].top - (item.index - layout.rows[0].index) * height)).toBeLessThanOrEqual(1);
    }
  }
}

for (const type of ["grid", "tree"]) {
  for (const roles of [true, false]) {
    const styles = roles ? "shared roles" : "standalone fallbacks";
    for (const [density, pageDensity] of [["compact", "comfortable"], ["comfortable", "compact"]]) {
      test(`a ${density} ${type} keeps its density on a ${pageDensity} page with ${styles}`, async ({ page }) => {
        await open(page, { type, density, pageDensity, roles });
        await expectGeometry(page, HEIGHT[density]);
        // A later page change leaves the declared density alone.
        await page.evaluate(value => { document.documentElement.dataset.hfxDensity = value; }, density);
        await page.evaluate(value => { document.documentElement.dataset.hfxDensity = value; }, pageDensity);
        await expectGeometry(page, HEIGHT[density]);
      });
    }
    for (const pageDensity of ["compact", "comfortable"]) {
      test(`a default ${type} follows a ${pageDensity} page with ${styles}`, async ({ page }) => {
        await open(page, { type, density: type === "tree" ? undefined : "default", pageDensity, roles });
        await expectGeometry(page, HEIGHT[pageDensity]);
        const other = pageDensity === "compact" ? "comfortable" : "compact";
        await page.evaluate(value => { document.documentElement.dataset.hfxDensity = value; }, other);
        await expectGeometry(page, HEIGHT[other]);
        await expect(page.locator("[data-canopyx-host]")).not.toHaveAttribute("data-hfx-density", /./);
      });
    }
  }
}

test("switching a declared density to default follows the page and gives the host its own attribute back", async ({ page }) => {
  await open(page, { type: "tree", density: "compact", pageDensity: "comfortable" });
  const host = page.locator("[data-canopyx-host]");
  await expect(host).toHaveAttribute("data-hfx-density", "compact");
  await expectGeometry(page, 32);
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.setLayout({ density: "default" }));
  await expect(host).not.toHaveAttribute("data-hfx-density", /./);
  await expectGeometry(page, 40);
  await page.evaluate(() => { document.documentElement.dataset.hfxDensity = "compact"; });
  await expectGeometry(page, 32);
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.setLayout({ density: "comfortable" }));
  await expect(host).toHaveAttribute("data-hfx-density", "comfortable");
  await expectGeometry(page, 40);
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.destroy());
  await expect(host).not.toHaveAttribute("data-hfx-density", /./);
});
