// Date column formats: days stay the same day in every time zone, and the reader formats follow the page's language.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo, viewPage } from "./support.mjs";

const part = '<script data-canopyx-part="cell-formats">' + fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-cell-formats.js"), "utf8") + "</script>";

test.use({ timezoneId: "America/New_York" });

const view = extra => ({ protocol: "canopyx/2", type: "grid", id: "dates", label: "Dates", rowHeight: 34, pageSize: 20, selection: "none", source: { kind: "inline" }, ...extra,
  columns: [{ id: "name", title: "Name", kind: "text", width: 120 }, ...["plain", "date", "readerDate", "readerDateTime"].map(id =>
    ({ id, title: id, kind: "datetime", width: 260, sortable: true, ...(id === "plain" ? {} : { format: id }) }))],
  rows: [{ id: "a", cells: { name: "First", plain: "2026-03-20T02:05:00Z", date: "2026-03-20T00:00:00Z", readerDate: "2026-03-20T00:00:00Z", readerDateTime: "2026-03-20T02:05:00Z" } }] });

async function texts(page, definition, lang) {
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage(definition).replace('<html lang="en">', `<html lang="${lang}">`).replace("</head>", () => part + "</head>") }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await expect(page.locator('.cx-row[data-cx-id="a"]')).toBeVisible();
  return page.locator('.cx-row[data-cx-id="a"] .cx-cell').evaluateAll(cells => Object.fromEntries(cells.map((cell, index) => [["name", "plain", "date", "readerDate", "readerDateTime"][index], cell.textContent.replace(/\s+/g, " ").trim()])));
}

for (const [lang, timeZone, expected] of [
  ["en", "utc", { plain: "2026-03-20 02:05 UTC", date: "2026-03-20", readerDate: "Mar 20, 2026", readerDateTime: "Mar 20, 2026, 2:05 AM UTC" }],
  ["en", "local", { plain: "2026-03-19 22:05", date: "2026-03-20", readerDate: "Mar 20, 2026", readerDateTime: "Mar 19, 2026, 10:05 PM" }],
  ["de", "utc", { date: "2026-03-20", readerDate: "20.03.2026", readerDateTime: "20.03.2026, 02:05 UTC" }]
]) test(`date formats in ${lang} with ${timeZone} time`, async ({ page }) => {
  expect(await texts(page, view(timeZone === "utc" ? {} : { timeZone }), lang)).toMatchObject(expected);
});

test("a language the browser doesn't know still writes dates", async ({ page }) => {
  expect(await texts(page, view(), "en_US")).toMatchObject({ readerDate: expect.stringMatching(/2026/), readerDateTime: expect.stringMatching(/2026.* UTC$/) });
});

test.describe("at the end of the calendar", () => {
  test.use({ timezoneId: "Asia/Tokyo" });
  test("a time the zone moves past the year 9999 keeps its whole year", async ({ page }) => {
    const definition = view({ timeZone: "local" });
    definition.rows[0].cells.readerDateTime = "9999-12-31T23:30:00Z";
    expect((await texts(page, definition, "en")).readerDateTime).toBe("10000-01-01 08:30");
  });
});

test("a day has no other time zone in its tooltip", async ({ page }) => {
  await texts(page, view(), "en");
  const cell = index => page.locator('.cx-row[data-cx-id="a"] .cx-cell').nth(index);
  await expect(cell(1)).toHaveAttribute("title", /2026-03-19 22:05/);
  await expect(cell(3)).not.toHaveAttribute("title", /./);
});

test("an export keeps a date format, so a day exports as a day", async ({ page }) => {
  await texts(page, view({ timeZone: "local" }), "en");
  const formats = await page.evaluate(() => Object.fromEntries(document.querySelector("[data-canopyx-host]").canopyx.prepareExport({ scope: "all" }).request.columns.map(column => [column.id, column.format ?? null])));
  expect(formats).toMatchObject({ plain: null, date: "date", readerDate: "readerDate", readerDateTime: "readerDateTime" });
});
