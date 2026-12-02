import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

// A wrapping column gives way to more lines before the grid scrolls sideways: its floor is its longest word (or about two
// dozen characters), not its whole value on one line. Plain text is cut short instead, with its full value on hover.
const finding = "Signing is not required on this controller; channel binding is off and the certificate expires in 12 days";

async function open(page, width, wrap = true) {
  const view = { protocol: "canopyx/2", type: "grid", id: "wrapfloor", label: "Controllers", pageSize: 50, selection: "none", search: false,
    columns: [
      { id: "name", title: "Controller", kind: "text" },
      { id: "site", title: "Site", kind: "text" },
      { id: "signing", title: "Signing required", kind: "text" },
      { id: "binding", title: "Channel binding", kind: "text" },
      { id: "findings", title: "Findings", kind: "text", wrap }
    ],
    source: { kind: "inline" },
    rows: Array.from({ length: 4 }, (_, i) => ({ id: "r" + i,
      cells: { name: "DC" + i + ".ad.example.com", site: "Default-First-Site", signing: "Not collected", binding: "Never", findings: finding } }))
  };
  await page.route("http://canopyx.test/wrapfloor", route => route.fulfill({ contentType: "text/html", body: viewPage(view)
    .replace('<div class="cx-host"', '<div style="width:' + width + 'px" class="cx-host"')
    .replace("</body>", "<script>window.getApi=()=>document.querySelector('[data-canopyx-host]').canopyx;</script></body>") }));
  await page.goto("http://canopyx.test/wrapfloor"); await page.evaluate(() => getApi().ready); await nextFrames(page);
  return page.evaluate(() => {
    const grid = document.querySelector(".cx-grid"), head = grid.querySelector(".cx-head");
    const cell = grid.querySelector('.cx-row [data-cx-column="findings"], .cx-row .cx-cell:last-child');
    return { overflow: head.scrollWidth - grid.clientWidth, findingsWidth: grid.querySelector('.cx-hcell[data-cx-column="findings"]').getBoundingClientRect().width, cellHeight: cell.getBoundingClientRect().height,
      text: cell.textContent, rowHeights: Array.from(grid.querySelectorAll(".cx-row")).map(row => row.getBoundingClientRect().height) };
  });
}

test("a wrapping column wraps its text instead of scrolling the grid sideways", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const wrapped = await open(page, 800);
  expect(wrapped.overflow).toBeLessThanOrEqual(1);
  expect(wrapped.text).toContain(finding);
  // The finding takes more than one line, and its row grows to show it.
  const oneLine = Math.min(...wrapped.rowHeights);
  expect(wrapped.cellHeight).toBeGreaterThan(oneLine * 0.9);
  expect(Math.max(...wrapped.rowHeights)).toBeGreaterThan(40);
});

test("a column that does not wrap is cut short with its full value on hover instead of scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  const plain = await open(page, 800, false);
  expect(plain.overflow).toBeLessThanOrEqual(1);
  const cell = page.locator('.cx-row [aria-colindex="5"]').first();
  expect(await cell.evaluate(element => { const text = element.querySelector(".cx-text") || element; return text.scrollWidth > text.clientWidth + 1; })).toBe(true);
  await cell.hover();
  await expect(cell).toHaveAttribute("title", finding);
});

test("a wrapping column with room keeps its full width", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  const wide = await open(page, 1500);
  const narrow = await open(page, 800);
  expect(wide.overflow).toBeLessThanOrEqual(1);
  // The floor only applies when space is short: with room, the column is as wide as its measured value allows.
  expect(wide.findingsWidth).toBeGreaterThanOrEqual(320);
  expect(narrow.findingsWidth).toBeLessThan(wide.findingsWidth);
});
