// Wrapped text (wrap, maxLines) and relative times link to a cell's href or the column's linkTemplate as plain cells do: in
// recycled rows, after the relative time repaints, with cell navigation and in the record drawer.
import path from "node:path";
import { expect, test } from "@playwright/test";
import { nextFrames, repo } from "./support.mjs";

const now = Date.parse("2026-11-11T12:00:00Z");
const ROWS = 200, key = i => "r" + String(i).padStart(3, "0");
function definition() {
  return { protocol: "canopyx/2", type: "grid", id: "links", label: "Linked notes", rowHeight: 32, pageSize: 250, selection: "single",
    source: { kind: "inline" }, timeZone: "utc",
    columns: [
      { id: "id", title: "Id", kind: "text", width: 90 },
      { id: "note", title: "Note", kind: "text", width: 180, wrap: true, linkTemplate: "/notes/{id}",
        valueTones: { "Note 0 with enough words to wrap onto another line": "danger" } },
      { id: "summary", title: "Summary", kind: "text", width: 180, wrap: true, maxLines: 3 },
      { id: "seen", title: "Seen", kind: "datetime", width: 140, presenter: { kind: "relativeTime" }, linkTemplate: "/seen/{id}" },
      { id: "last", title: "Last run", kind: "datetime", width: 140, presenter: { kind: "relativeTime" } }],
    rows: Array.from({ length: ROWS }, (_, i) => ({ id: key(i), cells: {
      id: "n" + i, note: "Note " + i + " with enough words to wrap onto another line",
      summary: { value: "Summary " + i, href: "https://example.com/summary/" + i },
      seen: new Date(now - 27e3).toISOString(),
      last: { value: new Date(now - 36e5).toISOString(), text: "", href: "#run-" + i } } })) };
}
async function open(page, decorateSummary = false) {
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Links</title>
    <link rel="stylesheet" href="/assets/canopyx-grid.css"><script src="/assets/canopyx-grid.js" defer></script>
    </head><body><main><div id="host" data-cx-theme="light"></div></main></body></html>`;
  await page.clock.setFixedTime(now);
  await page.route("http://127.0.0.1:8961/assets/*", route => {
    const asset = path.posix.basename(new URL(route.request().url()).pathname);
    return route.fulfill({ path: path.join(repo, "CanopyX.Html/Assets", asset) });
  });
  await page.route("http://127.0.0.1:8961/links", route => route.fulfill({ contentType: "text/html", body }));
  await page.goto("http://127.0.0.1:8961/links");
  await page.evaluate(async ({ view, decorateSummary }) => {
    window.links = [];
    const host = document.querySelector("#host");
    host.addEventListener("canopyx:link", event => { window.links.push([event.detail.href, event.detail.column]); event.preventDefault(); });
    const renderers = decorateSummary ? { summary(row, element) {
      if (row.id === "r002") element.title = "Host summary";
      return false;
    } } : {};
    window.grid = CanopyX.createDataGrid(host, { view, renderers }); await grid.ready;
  }, { view: definition(), decorateSummary });
  await nextFrames(page);
}
const cell = (page, row, column) => page.locator('.cx-row[data-cx-id="' + row + '"] [aria-colindex="' + column + '"]');
async function expectLinks(page, i) {
  await expect(cell(page, key(i), 2).locator("a.p-link")).toHaveAttribute("href", "/notes/n" + i);
  await expect(cell(page, key(i), 3).locator("a.p-link")).toHaveAttribute("href", "https://example.com/summary/" + i);
  await expect(cell(page, key(i), 4).locator("a.p-link")).toHaveAttribute("href", "/seen/n" + i);
  await expect(cell(page, key(i), 5).locator("a.p-link")).toHaveAttribute("href", "#run-" + i);
  // The link carries the text, and like a plain cell's link it is no Tab stop of its own.
  await expect(cell(page, key(i), 2).locator("a.p-link .cx-wrapped-text")).toContainText("Note " + i + " with");
  await expect(cell(page, key(i), 4).locator("a.p-link time")).toHaveText("27 sec. ago");
  for (const column of [2, 3, 4, 5]) await expect(cell(page, key(i), column).locator("a.p-link")).toHaveAttribute("tabindex", "-1");
}

test("wrapped and relative time cells link through recycling, repaints and cell navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  await open(page);
  const note = cell(page, "r000", 2), link = note.getByRole("link");
  await expect(link).toHaveCSS("color", await note.evaluate(element => getComputedStyle(element).color));
  await expect(link).toHaveCSS("text-decoration-line", "underline");
  await expectLinks(page, 0);
  // Scrolling recycles the rows; the far rows and the first rows again keep their links.
  await expect.poll(async () => {
    await page.evaluate(() => { document.querySelector(".cx-grid").scrollTop = 1e6; }); await nextFrames(page);
    return page.locator('.cx-row[data-cx-id="' + key(ROWS - 1) + '"]').count();
  }).toBe(1);
  await expect(page.locator('.cx-row[data-cx-id="r000"]')).toHaveCount(0);
  await expectLinks(page, ROWS - 1);
  await page.evaluate(() => { document.querySelector(".cx-grid").scrollTop = 0; }); await nextFrames(page);
  await expectLinks(page, 0);
  // The relative time repaints inside its link.
  await page.clock.setFixedTime(now + 1000);
  await expect(cell(page, "r000", 4).locator("a.p-link time")).toHaveText("28 sec. ago");
  await expect(cell(page, "r000", 4).locator("a.p-link")).toHaveAttribute("href", "/seen/n0");
  // A click asks the host first, as plain cell links do.
  await cell(page, "r000", 3).locator("a.p-link").click();
  const lastLink = cell(page, "r000", 5).locator("a.p-link"), time = lastLink.locator("time");
  const textBefore = await time.evaluateHandle(element => element.firstChild);
  const box = await lastLink.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  try {
    // Repaint during the press, with the pointer still over the text inside the link.
    await page.clock.setFixedTime(now + 36e5);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(time).toHaveText("2 hr. ago");
    expect(await time.evaluate((element, before) => element.firstChild === before, textBefore)).toBe(true);
  } finally {
    await page.mouse.up();
    await textBefore.dispose();
  }
  await expect.poll(() => page.evaluate(() => window.links)).toEqual([
    ["https://example.com/summary/0", "summary"], ["http://127.0.0.1:8961/links#run-0", "last"]]);
  // Cell navigation reaches the wrapped cell's link, and Enter follows it.
  await page.locator('.cx-row[data-cx-id="r001"]').focus();
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight");
  await expect(cell(page, "r001", 2)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cell(page, "r001", 2).locator("a.p-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.links.at(-1))).toEqual(["http://127.0.0.1:8961/notes/n1", "note"]);
  await expect(page).toHaveURL("http://127.0.0.1:8961/links");
});

test("the record drawer links wrapped and relative time fields and follows them through the host", async ({ page }) => {
  await open(page);
  await page.evaluate(() => grid.openRecord("r002"));
  const field = id => page.locator('dialog.cx-drawer dd[data-cx-field="' + id + '"] a.p-link');
  await expect(field("note")).toHaveAttribute("href", "/notes/n2");
  await expect(field("summary")).toHaveAttribute("href", "https://example.com/summary/2");
  await expect(field("seen")).toHaveAttribute("href", "/seen/n2");
  await expect(field("last")).toHaveAttribute("href", "#run-2");
  await expect(field("last").locator("time")).toHaveText("1 hr. ago");
  // Drawer links are ordinary Tab stops.
  await expect(field("note")).not.toHaveAttribute("tabindex", /.*/);
  await field("seen").click();
  await expect.poll(() => page.evaluate(() => window.links)).toEqual([["http://127.0.0.1:8961/seen/n2", "seen"]]);
});

test("a host-decorated drawer field retains its text and tooltip without adding a link", async ({ page }) => {
  await open(page, true);
  await page.evaluate(() => grid.openRecord("r002"));
  const summary = page.locator('dialog.cx-drawer dd[data-cx-field="summary"]');
  await expect(summary).toHaveText("Summary 2");
  await expect(summary).toHaveAttribute("title", "Host summary");
  await expect(summary.getByRole("link")).toHaveCount(0);

  await page.keyboard.press("ArrowDown");
  await expect(summary.getByRole("link")).toHaveAttribute("href", "https://example.com/summary/3");
});
