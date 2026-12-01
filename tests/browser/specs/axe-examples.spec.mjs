// axe-core over every generated example page, at desktop (1440 x 900) and phone (390 x 844, touch) widths, in light and
// dark: pages with a dark twin (name-dark.html) are scanned in their own theme, and pages that follow the system theme are
// scanned with both colour schemes. Serious and critical violations fail the test; moderate and minor ones are attached
// to the report (docs/accessibility.md).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import { examples, exampleUrl, nextFrames } from "./support.mjs";

// axe-core is injected once per page and run for each colour scheme, which keeps the sweep to one load per width.
const AXE = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const VIEWPORTS = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } };

/** Every example page, relative to the examples folder; the csp/ pages repeat others with a nonce placeholder. */
function pages() {
  if (!fs.existsSync(examples)) return [];
  const found = [];
  const walk = folder => {
    for (const entry of fs.readdirSync(path.join(examples, folder), { withFileTypes: true })) {
      const name = folder ? folder + "/" + entry.name : entry.name;
      if (entry.isDirectory()) { if (!["csp", "checkbox-assets", "assets"].includes(entry.name)) walk(name); }
      else if (entry.name.endsWith(".html")) found.push(name);
    }
  };
  walk("");
  return found.sort();
}

// Each page is scanned in its own browser contexts, so the pages can run on any worker or shard.
test.describe.configure({ mode: "parallel" });

// Pages with 100,000 rows can take minutes to scan in some engines, so they are scale cases: they run with the explicit
// benchmark selection (docs/testing.md). The same grid at 500 rows, as compressed row data in the page and in a bundle
// (large/grid-compact.html, large/bundle-compact/), is scanned in every run; row objects are covered by the other grid pages.
const SCALE_PAGES = new Set(["large/grid-100k.html", "large/grid-100k-objects.html", "large/bundle/index.html"]);

/** Scans one page at one width in the given colour schemes and returns its serious and critical violations. */
async function scan(browser, name, width, schemes, testInfo) {
  const found = [];
  const context = await browser.newContext({ ...VIEWPORTS[width], colorScheme: schemes[0] });
  const page = await context.newPage();
  try {
    await page.goto(exampleUrl(name));
    if (/^contained-grids(?:-dark)?\.html$/.test(name)) {
      await page.getByRole("tab", { name: "Records", exact: true }).click();
      await page.getByRole("button", { name: "Accordion records" }).click();
    }
    // Lifecycle examples hold views in closed disclosures and hidden sections, where they wait to mount.
    await page.evaluate(() => document.querySelectorAll("details,[hidden]").forEach(outer => {
      if (!outer.querySelector("[data-canopyx-host]")) return;
      if (outer.localName === "details") outer.open = true; else outer.hidden = false;
    }));
    // Include deferred views below the fold and views the example mounts itself. An empty host can have zero height.
    // The report mounts 24 grids, which takes a hosted macOS runner more than 15 seconds at phone width.
    const views = page.locator("[data-canopyx-host]");
    await views.evaluateAll(hosts => {
      for (const host of hosts) {
        if (host.dataset.cxMount === "visible" && host.checkVisibility()) window.CanopyX.mount(host);
      }
    });
    await expect.poll(() => views.evaluateAll(hosts => hosts
      .filter(host => host.checkVisibility() && !host.hasAttribute("data-cx-ready") &&
        (host.dataset.cxMount !== "manual" || host.hasAttribute("data-canopyx-mounted")))
      .map(host => host.id || host.className)), { timeout: name === "large/report.html" ? 60000 : 15000 }).toEqual([]);
    // Evaluated, because a page that requires Trusted Types refuses a script element with text.
    await page.evaluate(AXE);
    for (const colorScheme of schemes) {
      await page.emulateMedia({ colorScheme });
      await page.evaluate(() => document.fonts.ready);
      await nextFrames(page);
      const violations = await page.evaluate(tags => axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] })
        .then(result => result.violations.map(violation => ({ id: violation.id, impact: violation.impact, targets: violation.nodes.slice(0, 3).map(node => node.target.join(" ")) }))), TAGS);
      for (const violation of violations) {
        const entry = `${width} ${colorScheme} ${violation.impact} ${violation.id}: ` + violation.targets.join(", ");
        if (violation.impact === "serious" || violation.impact === "critical") found.push(entry);
        else testInfo.annotations.push({ type: "axe " + violation.impact, description: entry });
      }
    }
  } finally {
    try {
      // Stop view-owned observers and animation work before closing the page and its browsing context.
      if (!page.isClosed()) {
        await page.evaluate(() => document.querySelectorAll('[data-canopyx-host]').forEach(host => host.canopyx?.destroy()));
        await page.close();
      }
    } finally { await context.close(); }
  }
  return found;
}

const all = pages();
for (const name of all) for (const width of Object.keys(VIEWPORTS)) {
  const twin = name.endsWith("-dark.html") || all.includes(name.replace(/\.html$/, "-dark.html"));
  const schemes = twin ? [name.endsWith("-dark.html") ? "dark" : "light"] : ["light", "dark"];
  // Each scan of the 24-grid report takes up to a minute on a hosted macOS runner, so each of its schemes is its own test.
  const runs = name === "large/report.html" ? schemes.map(scheme => [scheme]) : [schemes];
  for (const run of runs) {
    const title = `axe finds no serious or critical violations on ${name} at ${width}` + (runs.length > 1 ? ` in ${run[0]}` : "");
    test(title, SCALE_PAGES.has(name) ? { tag: "@benchmark" } : {}, async ({ browser }, testInfo) => {
      // A scale page can take minutes per scan, and a test runs up to two scans (both schemes without a twin).
      if (SCALE_PAGES.has(name)) test.setTimeout(10 * 60000);
      else if (name === "large/report.html") test.setTimeout(120000);
      expect(await scan(browser, name, width, run, testInfo)).toEqual([]);
    });
  }
}

test("the axe sweep found the example pages", () => {
  expect(all.length).toBeGreaterThan(40);
});
