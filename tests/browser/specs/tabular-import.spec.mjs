import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { serveExamples } from "../tools/example-server.mjs";
import { pdfRuns, zipEntry } from "./office-file-support.mjs";
import { closeGridOverflow, examples, openGridControl } from "./support.mjs";

let server;
test.beforeAll(async () => { server = await serveExamples(examples); });
test.afterAll(async () => { await server.close(); });

async function open(page) {
  await page.goto(server.url + "tabular-import.html");
  await expect(page.getByRole("region", { name: "Import a data file" })).toBeVisible();
}

async function selectCsv(page, content) {
  await page.getByLabel("Data file", { exact: true }).setInputFiles({
    name: "records.csv", mimeType: "text/csv", buffer: Buffer.from(content)
  });
}

async function download(page, scope, label) {
  await openGridControl(page, "export");
  const menu = page.locator(".cx-grid-export");
  await menu.getByRole("combobox").selectOption(scope);
  const event = page.waitForEvent("download");
  await menu.getByRole("button", { name: label, exact: true }).click();
  return fs.readFile(await (await event).path());
}

test("a local CSV becomes an editable report and exports the filtered Excel and selected tagged PDF", async ({ page }) => {
  const requests = [];
  page.on("request", request => requests.push([request.url(), request.method()]));
  await open(page);
  await selectCsv(page, "Asset;Amount;Enabled;Renewal;Note\r\n" +
    "North 001;12.5;true;2026-03-15;=1+2\r\n" +
    'South 002;78.5;false;2026-03-14;"<b>literal</b>"\r\n' +
    'North 003;42;true;2026-04-02;"Kept in Excel\r\nLine 2\tEnd"\r\n');
  await page.getByLabel("Delimiter").selectOption(";");
  await expect(page.getByLabel("Column 1 name")).toHaveValue("Asset");
  await expect(page.getByRole("cell", { name: "<b>literal</b>" })).toBeVisible();
  await page.getByLabel("Column 2 type").selectOption("number");
  await page.getByLabel("Column 3 type").selectOption("boolean");
  await page.getByLabel("Column 4 type").selectOption("datetime");
  await page.getByRole("button", { name: "Validate and load" }).click();
  await expect(page.locator(".cx-tabular-status")).toHaveText("Loaded 3 records.");
  const grid = page.locator(".cx-tabular-grid");
  await grid.getByRole("searchbox").fill("North");
  await expect(grid.locator('.cx-row[data-cx-id="record-3"]')).toHaveCount(0);
  expect(await grid.evaluate(host => {
    const cell = host.canopyx.getLoadedRows(["record-4"])[0].cells["column-5"];
    return cell?.value ?? cell;
  })).toBe("Kept in Excel\r\nLine 2\tEnd");
  await grid.evaluate(async host => {
    await host.canopyx.setCellValue("record-2", "column-2", 99.25);
    await host.canopyx.commitChanges();
    host.canopyx.setSelection(["record-2"]);
  });
  const workbook = await download(page, "filtered", "Excel workbook (.xlsx)");
  const sheet = zipEntry(workbook, "xl/worksheets/sheet1.xml");
  expect(sheet).toContain("North 001");
  expect(sheet).toContain("North 003");
  expect(sheet).not.toContain("South 002");
  expect(sheet).toMatch(/<c\b[^>]*\br="B2"[^>]*>\s*<v>99\.25<\/v>/);
  expect(sheet).toMatch(/<c\b[^>]*\br="C2"[^>]*\bt="b"[^>]*>\s*<v>1<\/v>/);
  expect(sheet).toMatch(/<c\b[^>]*\br="D2"[^>]*\bs="\d+"[^>]*>\s*<v>46096<\/v>/);
  expect(sheet).toMatch(/<c\b[^>]*\br="E2"[^>]*\bt="inlineStr"[^>]*>[\s\S]*?<t[^>]*>=1\+2<\/t>/);

  const report = await download(page, "selected", "PDF");
  expect(report.toString("latin1")).toMatch(/\/Marked true[^\r\n]*\/StructTreeRoot \d+ 0 R/);
  const rendered = pdfRuns(report).map(run => run.text).join(" ");
  expect(rendered).toContain("North 001");
  expect(rendered).toContain("99.25");
  expect(rendered).not.toMatch(/North 003|South 002/);
  expect(requests.every(([url, method]) => url.startsWith(server.url) && method === "GET")).toBe(true);
});

test("validation checks beyond the preview and leaves the prior report available", async ({ page }) => {
  await open(page);
  await selectCsv(page, "Asset,Count\nExisting,3\n");
  await expect(page.getByLabel("Column 1 name")).toHaveValue("Asset");
  await page.getByRole("button", { name: "Validate and load" }).click();
  await expect(page.locator(".cx-tabular-status")).toHaveText("Loaded 1 record.");
  await expect(page.locator(".cx-tabular-grid")).toContainText("Existing");

  await selectCsv(page, "Asset,Count\n" +
    Array.from({ length: 8 }, (_, index) => "Replacement " + index + ",2\n").join("") +
    "Extra field,3,ignored\nBad number,NaN\nBad\u0000text,3\nLarge number,1e16\n");
  await expect(page.getByRole("cell", { name: "Replacement 7" })).toBeVisible();
  await page.getByLabel("Column 2 type").selectOption("number");
  const headingsLocked = await page.getByRole("button", { name: "Validate and load" }).evaluate(button => {
    button.click();
    return button.closest(".cx-tabular-import").querySelector("input[type=checkbox]").disabled;
  });
  expect(headingsLocked).toBe(true);
  await expect(page.getByRole("alert")).toContainText("Record 10 has 3 fields; expected 2.");
  await expect(page.getByRole("alert")).toContainText("Record 11, column 2: expected number.");
  await expect(page.getByRole("alert")).toContainText("Record 12, column 1: contains an unsupported character.");
  await expect(page.getByRole("alert")).toContainText("Record 13, column 2: number exceeds the grid's supported range. Choose Text to keep the value.");
  const file = page.getByLabel("Data file", { exact: true });
  await file.setInputFiles({ name: "unreadable.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("Unreadable workbook") });
  await expect(page.locator(".cx-tabular-status")).toHaveText("The file could not be loaded.");
  await expect(file).toHaveValue("");
  await expect(page.locator(".cx-tabular-grid")).toContainText("Existing");
  await expect(page.locator(".cx-tabular-grid")).not.toContainText("Replacement");
});

test("a local workbook preserves selected-sheet values and validates source cell errors with their coordinates", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  // The hand-authored OOXML package has stored formula results, shared strings, a date style, sparse coordinates and an ignored hidden sheet.
  await page.getByLabel("Data file", { exact: true })
    .setInputFiles(fileURLToPath(new URL("../../fixtures/tabular-import.xlsx", import.meta.url)));
  const worksheets = page.getByLabel("Worksheet", { exact: true });
  await expect(worksheets.getByRole("option")).toHaveText(["Cover", "Inventory", "Problems"]);
  await worksheets.selectOption({ label: "Inventory" });
  await expect(page.getByLabel("Column 1 name")).toHaveValue("Asset");
  await expect(page.getByLabel("Column 2 type")).toHaveValue("number");
  await expect(page.getByLabel("Column 3 type")).toHaveValue("boolean");
  await expect(page.getByLabel("Column 4 type")).toHaveValue("datetime");
  const preview = page.getByRole("region", { name: "Column mapping and record preview" });
  await expect(preview.getByRole("rowheader")).toHaveText(["5", "9"]);
  await expect(page.getByText("Scroll to see more columns.")).toBeVisible();
  await preview.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => preview.evaluate(region => region.scrollLeft)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Validate and load" }).click();
  await expect(page.getByRole("alert")).toContainText("Column 6 has mixed values. Choose a type to import it.");
  await expect(page.locator(".cx-tabular-grid")).toHaveCount(0);
  await page.getByLabel("Column 6 type").selectOption("text");
  await page.getByRole("button", { name: "Validate and load" }).click();
  await expect(page.locator(".cx-tabular-status")).toHaveText("Loaded 2 records.");
  const grid = page.locator(".cx-tabular-grid");
  const workbook = await download(page, "all", "Excel workbook (.xlsx)");
  const sheet = zipEntry(workbook, "xl/worksheets/sheet1.xml");
  expect(sheet).toMatch(/<c\b[^>]*\br="B2"[^>]*>\s*<v>42<\/v>/);
  expect(sheet).not.toContain("<f>");
  expect(sheet).toMatch(/<c\b[^>]*\br="C3"[^>]*\bt="b"[^>]*>\s*<v>0<\/v>/);
  expect(sheet).toMatch(/<c\b[^>]*\br="D2"[^>]*\bs="\d+"[^>]*>\s*<v>46096<\/v>/);
  expect(sheet).toMatch(/<c\b[^>]*\br="E3"[^>]*\bt="inlineStr"[^>]*>[\s\S]*?<t[^>]*>Sparse row<\/t>/);
  expect(sheet).toMatch(/<c\b[^>]*\br="F2"[^>]*\bt="inlineStr"[^>]*>[\s\S]*?<t[^>]*>42<\/t>/);
  expect(sheet).toMatch(/<c\b[^>]*\br="F3"[^>]*\bt="inlineStr"[^>]*>[\s\S]*?<t[^>]*>unknown<\/t>/);

  await grid.evaluate(host => host.canopyx.setSelection(["record-9"]));
  const report = await download(page, "selected", "PDF");
  expect(report.toString("latin1")).toMatch(/\/Marked true[^\r\n]*\/StructTreeRoot \d+ 0 R/);
  const rendered = pdfRuns(report).map(run => run.text).join(" ");
  expect(rendered).toContain("South 009");
  expect(rendered).toContain("Sparse row");
  expect(rendered).not.toContain("North 005");

  await page.locator(".cx-grid-export").getByRole("button", { name: "PDF", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Export", exact: true })).toBeHidden();
  await closeGridOverflow(page);
  await worksheets.selectOption({ label: "Problems" });
  await expect(page.getByLabel("Column 2 name")).toHaveValue("Calculation");
  await page.getByRole("button", { name: "Validate and load" }).click();
  await expect(page.getByRole("alert")).toContainText("Record 7, column 2: Formula has no saved result.");
  await expect(page.getByRole("alert")).toContainText("Record 7, column 3: Excel reports a cell error: #DIV/0!");
  await expect(page.getByRole("alert")).toContainText("Record 7, column 4: number exceeds the grid's supported range. Choose Text to keep the value.");
  await expect(grid).toContainText("North 005");
  await expect(grid).not.toContainText("Broken entry");
});
