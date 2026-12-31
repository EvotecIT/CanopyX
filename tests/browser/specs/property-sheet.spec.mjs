import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { exampleUrl, viewPage } from "./support.mjs";

async function open(page, name = "property-sheet.html") {
  await page.goto(exampleUrl(name));
  await expect(page.locator(".cx-row[data-cx-id]").first()).toBeVisible();
}
const row = (page, id) => page.locator('.cx-row[data-cx-id="' + id + '"]');

test("a property sheet keeps the host's section order and names each state", async ({ page }) => {
  await open(page);
  const texts = await page.locator(".cx-grid [role=row]").evaluateAll(rows => rows.map(item => item.innerText.replace(/\s+/g, " ").trim()));
  const at = text => texts.findIndex(item => item.includes(text));
  // By label, History would come before Mail delivery and Service.
  expect([at("Service 3"), at("Mail delivery 6"), at("History 4")].every((place, index, all) => place > 0 && (!index || place > all[index - 1]))).toBe(true);
  expect(at("Service name")).toBeLessThan(at("Management address"));
  await expect(row(page, "Mail.Host")).toContainText("Set");
  await expect(row(page, "Mail.Port").getByText("Default", { exact: true })).toBeVisible();
  await expect(row(page, "Service.Started").locator(".cx-badge")).toHaveCount(0);
  // Wrapped cells keep their own tone, so a value left at its default is quieter than one that was set.
  const color = id => row(page, id).locator(".cx-wrapped-text").nth(1).evaluate(item => getComputedStyle(item).color);
  expect(await color("Mail.Port")).not.toBe(await color("Mail.Host"));
});

test("the Set here filter reads in words and keeps only explicit values", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /Set here/ }).click();
  await expect(page.locator(".cx-row[data-cx-id]")).toHaveCount(5);
  await expect(page.locator(".cx-grid-chip")).toContainText("State = Set");
  await expect(row(page, "Mail.Tls")).toBeVisible();
  await expect(row(page, "Mail.Port")).toHaveCount(0);
  // Part of a value isn't a category, so it stays as typed.
  await page.evaluate(() => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    return grid.setQuery({ ...grid.getQuery(), filters: [{ column: "state", operator: "contains", values: ["set"] }] });
  });
  await expect(page.locator(".cx-grid-chip")).toContainText(/set/);
  await expect(page.locator(".cx-grid-chip")).not.toContainText("Set");
});

test("the record panel adds the description and further facts", async ({ page }) => {
  await open(page);
  await row(page, "Service.Endpoint").getByText("Management address").dblclick();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("Where administrators and monitoring reach the service.");
  await expect(drawer).toContainText("Service restart");
});

test("print keeps every section, including a collapsed one", async ({ page }) => {
  await open(page);
  await page.locator(".cx-grid [role=row]", { hasText: "Mail delivery" }).locator("[aria-expanded]").first().click();
  await expect(row(page, "Mail.Host")).toHaveCount(0);
  const printed = await page.evaluate(() => {
    dispatchEvent(new Event("beforeprint"));
    const rows = [...document.querySelectorAll(".cx-grid-paper tbody tr")].map(item => ({ heading: item.matches(".cx-grid-papergroup"), text: item.firstChild.textContent }));
    dispatchEvent(new Event("afterprint"));
    return rows;
  });
  expect(printed.filter(item => item.heading).map(item => item.text)).toEqual(["Service (3)", "Mail delivery (6)", "History (4)"]);
  expect(printed).toHaveLength(16);
  expect(printed[printed.findIndex(item => item.text === "Mail delivery (6)") + 1].text).toBe("Server");
});

test("print puts dates that name the same instant under one heading", async ({ page }) => {
  const at = ["2026-01-01T00:00:00Z", "2026-01-01T01:00:00+01:00", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"];
  const html = viewPage({ protocol: "canopyx/2", type: "grid", id: "dates", label: "Dates", rowHeight: 34, pageSize: 50, selection: "none", source: { kind: "inline" },
    reporting: { grouping: { column: "at", direction: "asc" }, aggregates: [] }, columns: [{ id: "name", title: "Name", kind: "text" }, { id: "at", title: "At", kind: "datetime", sortable: true }],
    rows: at.map((value, index) => ({ id: "r" + index, cells: { name: "Row " + index, at: value } })) });
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  const rows = await page.evaluate(() => {
    dispatchEvent(new Event("beforeprint"));
    return [...document.querySelectorAll(".cx-grid-paper tbody tr")].map(item => item.matches(".cx-grid-papergroup") ? "heading" : item.firstChild.textContent);
  });
  expect(rows).toEqual(["heading", "Row 0", "Row 1", "Row 2", "heading", "Row 3"]);
});

test("a CSV export carries the section and state of each setting", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Export" }).or(page.locator("summary", { hasText: "Export" })).first().click();
  const download = page.waitForEvent("download");
  await page.getByText(/CSV/).first().click();
  const csv = fs.readFileSync(await (await download).path(), "utf8");
  expect(csv.split(/\r?\n/)[0]).toContain("Section");
  expect(csv).toMatch(/Require TLS.*Mail delivery.*Set/);
});

test("a phone shows the source and default under the setting without breaking words", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const source = row(page, "Mail.Host").locator(".cx-phone-field", { hasText: "Configuration file" }).locator(".cx-wrapped-text");
  const lines = await source.evaluate(item => { const range = document.createRange(); range.selectNodeContents(item); return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size; });
  expect(lines).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
