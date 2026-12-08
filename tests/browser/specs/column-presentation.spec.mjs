// Column presentation for report and admin grids: row header cells, monospace columns, cell links from a cell's href or a
// column's linkTemplate, byte-size and duration number formats, and a named display time zone.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { nextFrames, viewPage } from "./support.mjs";

const api = "document.querySelector('[data-canopyx-host]').canopyx";
function definition(extra = {}) {
  return { protocol: "canopyx/2", type: "grid", id: "hosts", label: "Hosts", rowHeight: 32, pageSize: 50, selection: "single",
    source: { kind: "inline" },
    columns: [
      { id: "name", title: "Host", kind: "text", width: 180, rowHeader: true, linkTemplate: "/hosts/{id}?site={site}" },
      { id: "id", title: "Id", kind: "text", width: 140, monospace: true },
      { id: "site", title: "Site", kind: "text", width: 120 },
      { id: "size", title: "Size", kind: "number", width: 120, sortable: true, format: { style: "bytes", base: 1024, minimumFractionDigits: 1, maximumFractionDigits: 1 } },
      { id: "uptime", title: "Uptime", kind: "number", width: 120, format: { style: "duration", unit: "seconds", minimumFractionDigits: 0, maximumFractionDigits: 0 } },
      { id: "seen", title: "Last seen", kind: "datetime", width: 200 }],
    rows: [
      { id: "a", cells: { name: "Server one", id: "srv 01/a", site: "Kraków", size: 1536, uptime: 7500, seen: "2026-01-15T12:00:00Z" } },
      { id: "b", cells: { name: { value: "Server two", href: "https://example.com/two" }, id: "srv-02", site: "Lab", size: 5368709120, uptime: 273600, seen: "2026-07-15T12:30:00Z" } },
      { id: "c", cells: { name: { value: "Unsafe", href: "javascript:alert(1)" }, id: "srv-03", site: "", size: 512, uptime: 45 } }],
    ...extra };
}
async function open(page, view) {
  await page.route("http://127.0.0.1:8961/presentation", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://127.0.0.1:8961/presentation");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(api + ".ready"); await nextFrames(page);
}
const cell = (page, row, column) => page.locator('[data-cx-id="' + row + '"] [aria-colindex="' + column + '"]');

test("the row header column's cells are row headers, and the grid stays free of axe violations", async ({ page }) => {
  await open(page, definition());
  await expect(page.getByRole("rowheader", { name: "Server one" })).toBeVisible();
  await expect(cell(page, "a", 1)).toHaveAttribute("role", "rowheader");
  await expect(cell(page, "a", 2)).toHaveAttribute("role", "gridcell");
  expect(await page.locator(".cx-row [role=rowheader]").count()).toBe(3);
  const result = await new AxeBuilder({ page }).include(".cx-grid").withTags(["wcag2a", "wcag2aa", "wcag21aa", "best-practice"]).analyze();
  expect(result.violations.map(violation => violation.id)).toEqual([]);
});

test("a monospace column draws its cells, not its header, in the theme's monospace font", async ({ page }) => {
  await open(page, definition());
  const fonts = await page.evaluate(() => {
    const head = document.querySelector('.cx-hrow [data-cx-column="id"]'), body = document.querySelector('[data-cx-id="a"] [aria-colindex="2"]');
    const plain = document.querySelector('[data-cx-id="a"] [aria-colindex="3"]');
    return { body: getComputedStyle(body).fontFamily, plain: getComputedStyle(plain).fontFamily, head: getComputedStyle(head).fontFamily,
      mono: body.classList.contains("cx-mono"), headMono: head.classList.contains("cx-mono") };
  });
  expect(fonts.mono).toBe(true);
  expect(fonts.headMono).toBe(false);
  expect(fonts.body).toMatch(/mono/i);
  expect(fonts.body).not.toBe(fonts.plain);
  expect(fonts.head).toBe(fonts.plain);
});

test("a host-rendered row header keeps its role and font, and a declined cell keeps its link", async ({ page }) => {
  const view = definition();
  view.columns[0].monospace = true;
  await open(page, view);
  await page.evaluate(() => {
    const host = document.querySelector("[data-canopyx-host]"), view = host.canopyx.view;
    host.canopyx.destroy();
    return CanopyX.createDataGrid(host, { view, renderers: { name(row, element) {
      if (row.id !== "a") return false;
      element.textContent = "Host-rendered server";
      return true;
    } } }).ready;
  });
  const rendered = page.getByRole("rowheader", { name: "Host-rendered server" });
  await expect(rendered).toHaveCSS("font-family", /mono/i);
  await expect(rendered.locator("a")).toHaveCount(0);
  await expect(page.getByRole("rowheader", { name: "Server two" }).getByRole("link")).toHaveAttribute("href", "https://example.com/two");
});

test("cells link to their href or the column template, refuse other schemes, and Enter follows a focused link", async ({ page }) => {
  await open(page, definition());
  await expect(cell(page, "a", 1).locator("a")).toHaveAttribute("href", "/hosts/srv%2001%2Fa?site=Krak%C3%B3w");
  await expect(cell(page, "b", 1).locator("a")).toHaveAttribute("href", "https://example.com/two");
  // An unsafe href keeps plain text and does not fall back to the template.
  await expect(cell(page, "c", 1).locator("a")).toHaveCount(0);
  await expect(cell(page, "c", 1)).toHaveText("Unsafe");
  // Links are no Tab stops of their own.
  await expect(cell(page, "a", 1).locator("a")).toHaveAttribute("tabindex", "-1");
  await page.evaluate(api => {
    window.links = [];
    document.querySelector("[data-canopyx-host]").addEventListener("canopyx:link", event => { window.links.push([event.detail.href, event.detail.column]); event.preventDefault(); });
  });
  await page.locator('[data-cx-id="a"]').focus();
  // Right moves to the first cell, Enter goes into its link, as cell navigation reaches the link presenter's links.
  await page.keyboard.press("ArrowRight");
  await expect(cell(page, "a", 1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cell(page, "a", 1).locator("a")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.links)).toEqual([["http://127.0.0.1:8961/hosts/srv%2001%2Fa?site=Krak%C3%B3w", "name"]]);
  await expect(page).toHaveURL("http://127.0.0.1:8961/presentation");
});

test("byte sizes and durations show units while sorting and raw exports keep numbers", async ({ page }) => {
  await open(page, definition());
  await expect(cell(page, "a", 4)).toHaveText("1.5 KB");
  await expect(cell(page, "b", 4)).toHaveText("5.0 GB");
  await expect(cell(page, "c", 4)).toHaveText("512 B");
  await expect(cell(page, "a", 5)).toHaveText("2 h 05 m");
  await expect(cell(page, "b", 5)).toHaveText("3 d 4 h");
  await expect(cell(page, "c", 5)).toHaveText("45 s");
  await page.evaluate(api + ".setQuery({ sort: [{ column: 'size', direction: 'desc' }] })"); await nextFrames(page);
  expect(await page.locator(".cx-row[data-cx-id]").evaluateAll(rows => rows.map(row => row.dataset.cxId))).toEqual(["b", "a", "c"]);
  const raw = await page.evaluate(api + ".toCsv({ scope: 'all', values: 'raw' })");
  expect(raw).toContain("5368709120");
  expect(await page.evaluate(api + ".toCsv({ scope: 'all' })")).toContain("5.0 GB");
});

test("a millisecond duration shows milliseconds under a second and tenths of a second under a minute", async ({ page }) => {
  const view = definition();
  view.columns[4].format = { style: "duration", unit: "milliseconds" };
  view.rows[0].cells.uptime = 27.6;
  view.rows[1].cells.uptime = 0.84;
  view.rows[2].cells.uptime = 1560;
  view.rows.push(
    { id: "below-second", cells: { name: "Below one second", uptime: 999.9999999999999 } },
    { id: "below-minute", cells: { name: "Below one minute", uptime: 59999.99999999999 } },
  );
  await open(page, view);
  await expect(cell(page, "a", 5)).toHaveText("27 ms");
  await expect(cell(page, "b", 5)).toHaveText("0.8 ms");
  await expect(cell(page, "c", 5)).toHaveText("1.5 s");
  await expect(cell(page, "below-second", 5)).toHaveText("999 ms");
  await expect(cell(page, "below-minute", 5)).toHaveText("59.9 s");
});

test("a byte format accepts an explicit minimum with the default maximum precision", async ({ page }) => {
  const view = definition();
  view.columns[3].format = { style: "bytes", base: 1024, minimumFractionDigits: 2 };
  await open(page, view);
  await expect(cell(page, "a", 4)).toHaveText("1.50 KB");
});

test("an unencodable template value keeps its row and other links usable", async ({ page }) => {
  const view = definition();
  view.rows[0].cells.id = "\ud800";
  await open(page, view);
  await expect(cell(page, "a", 1)).toHaveText("Server one");
  await expect(cell(page, "a", 1).locator("a")).toHaveCount(0);
  await expect(cell(page, "b", 1).locator("a")).toHaveAttribute("href", "https://example.com/two");
});

test("number and date columns link with their formatted text and keep numeric sorting", async ({ page }) => {
  const view = definition();
  view.columns[3].presenter = { kind: "link", hrefColumn: "report" };
  view.columns[5].linkTemplate = "/seen/{id}";
  view.columns.push({ id: "report", title: "Report", kind: "text", width: 100, hidden: true });
  view.rows[0].cells.report = "https://reports.example/a";
  view.rows[1].cells.report = "https://reports.example/b";
  await open(page, view);
  await expect(cell(page, "a", 4).locator("a")).toHaveAttribute("href", "https://reports.example/a");
  await expect(cell(page, "a", 4).locator("a")).toHaveText("1.5 KB");
  await expect(cell(page, "a", 6).locator("a")).toHaveAttribute("href", "/seen/srv%2001%2Fa");
  await expect(cell(page, "a", 6).locator("a")).toHaveText("2026-01-15 12:00 UTC");
  await page.evaluate(api + ".setQuery({ sort: [{ column: 'size', direction: 'asc' }] })"); await nextFrames(page);
  expect(await page.locator(".cx-row[data-cx-id]").evaluateAll(rows => rows.map(row => row.dataset.cxId))).toEqual(["c", "a", "b"]);
  expect(await page.evaluate(api + ".toCsv({ scope: 'all', values: 'raw' })")).toContain("1536");
});

test("unit labels translate through the grid's labels", async ({ page }) => {
  await open(page, definition({ labels: { gridSizeKilobytes: "{value} Ko", gridDurationMinutes: "{value} min" } }));
  await expect(cell(page, "a", 4)).toHaveText("1.5 Ko");
  await expect(cell(page, "a", 5)).toHaveText("2 h 05 min");
});

test("a named time zone shows dates in that zone with their offset, and the UTC and local switch still works", async ({ page }) => {
  await open(page, definition({ timeZoneName: "Europe/Warsaw" }));
  await expect(cell(page, "a", 6)).toHaveText("2026-01-15 13:00 UTC+1");
  await expect(cell(page, "b", 6)).toHaveText("2026-07-15 14:30 UTC+2");
  await expect(cell(page, "a", 6)).toHaveAttribute("title", "2026-01-15 12:00 UTC");
  expect(await page.evaluate(api + ".getTimeZone()")).toBe("utc");
  expect(await page.evaluate(api + ".getTimeZoneName()")).toBe("Europe/Warsaw");
  const state = await page.evaluate(api + ".getState()");
  expect(state).toMatchObject({ timeZone: "utc", timeZoneName: "Europe/Warsaw" });
  await page.evaluate(api + ".setTimeZone('utc')"); await nextFrames(page);
  await expect(cell(page, "a", 6)).toHaveText("2026-01-15 12:00 UTC");
  await page.evaluate(api + ".setTimeZone('America/New_York')"); await nextFrames(page);
  await expect(cell(page, "a", 6)).toHaveText("2026-01-15 07:00 UTC-5");
  await page.evaluate(state => document.querySelector("[data-canopyx-host]").canopyx.setState(state), state);
  await expect(cell(page, "a", 6)).toHaveText("2026-01-15 13:00 UTC+1");
  await expect(page.evaluate(api + ".setTimeZone('Mars/Base')")).rejects.toThrow(/IANA/);
});

test("a UTC grid switches to a named zone and handles wall date boundaries", async ({ page }) => {
  const view = definition({
    columns: [{ id: "seen", title: "Last seen", kind: "datetime", width: 200 }],
    rows: [
      { id: "a", cells: { seen: "0099-01-01T00:00:00Z" } },
      { id: "b", cells: { seen: "9999-12-31T23:59:59Z" } }
    ]
  });
  await open(page, view);
  await page.evaluate(api + ".setTimeZone('UTC')");
  await expect.poll(() => page.evaluate(api + ".getTimeZoneName()")).toBe("UTC");
  await expect(cell(page, "a", 1)).toHaveText("0099-01-01 00:00 UTC");
  await page.evaluate(api + ".setTimeZone('Asia/Tokyo')");
  await expect(cell(page, "b", 1)).toHaveText("9999-12-31 23:59 UTC");
});

test("a grid rejects an unknown time zone and a malformed byte format", async ({ page }) => {
  const url = "http://127.0.0.1:8961/invalid";
  for (const [view, diagnostic] of [
    [definition({ timeZoneName: "Not/AZone" }), /timeZone/],
    [definition({ columns: [{ id: "n", title: "N", kind: "number", width: 100, format: { style: "bytes" } }], rows: [] }), /number format/]
  ]) {
    await page.route(url, route => route.fulfill({ contentType: "text/html", body: viewPage(view) }), { times: 1 });
    await page.goto(url);
    await expect(page.getByRole("alert")).toHaveText(diagnostic);
  }
});
