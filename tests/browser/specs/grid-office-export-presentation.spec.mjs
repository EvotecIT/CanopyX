import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { viewPage, nextFrames, openGridControl, repo } from "./support.mjs";
import { zipEntry, pdfRuns, pdfFillColours } from "./office-file-support.mjs";

// What the Office export bridge hands OfficeIMO: tones and badges, the columns the reader chose, warnings instead of
// failures for presentation a document cannot keep, and the PDF row limit.
const api = "document.querySelector('[data-canopyx-host]').canopyx";
// The writers and the OfficeIMO core they require, registered as a page carries them.
const office = () => ["officeimo", "office-export", "pdf-fonts"].map(name => fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-" + name + ".js"), "utf8")).join("\n");
const definition = (extra = {}) => ({ protocol: "canopyx/2", type: "grid", id: "accounts", label: "Accounts", source: { kind: "inline" },
  rowHeight: 28, pageSize: 50, selection: "multiple", search: true, exportFormats: ["xlsx", "pdf"],
  columns: [{ id: "name", title: "Name", kind: "text", width: 200 }, { id: "state", title: "State", kind: "text", width: 120, valueTones: { Locked: "danger" } },
    { id: "age", title: "Age", kind: "number", width: 100 }],
  rows: [{ id: "a", tone: "warning", cells: { name: { value: "Alice", badges: [{ text: "Disabled", tone: "muted" }, { text: "Stale", title: "No sign-in for 90 days" }] }, state: "Active", age: 41 } },
    { id: "b", cells: { name: "Bob", state: "Locked", age: { value: 7, tone: "success" } } }], ...extra });

async function open(page, view, registerOffice = true) {
  await page.route("http://canopyx.test/office", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/office"); await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
  if (registerOffice) await page.addScriptTag({ content: office() });
}
const exportBoth = (page, options = {}) => page.evaluate(async ({ api, options }) => {
  const grid = eval(api), capture = grid.prepareExport({ scope: "all", values: "raw" }), rows = [], result = { files: {}, diagnostics: {} };
  for await (const row of capture.rows()) rows.push(JSON.parse(JSON.stringify(row)));
  for (const format of ["xlsx", "pdf"]) {
    const output = await grid.exportAs(format, { scope: "all", download: false, ...options });
    result.files[format] = [...new Uint8Array(await output.blob.arrayBuffer())];
    result.diagnostics[format] = output.diagnostics.map(item => item.code);
    result.badgeDiagnostics = JSON.parse(JSON.stringify(output.diagnostics));
  }
  return { ...result, rows };
}, { api, options });

for (const [pageLanguage, expectedLanguage] of [["fr-CA", "fr-CA"], ["en_US", "en"]])
test(`a tagged PDF from a plain grid declares ${expectedLanguage} for page language ${pageLanguage}`, async ({ page }) => {
  const view = definition();
  await open(page, view);
  const pdf = await page.evaluate(async ({ view, pageLanguage }) => {
    const host = document.querySelector("[data-canopyx-host]");
    host.canopyx.destroy();
    document.documentElement.lang = pageLanguage;
    const grid = CanopyX.createDataGrid(host, { view, pdfTagged: true });
    await grid.ready;
    const file = await grid.exportAs("pdf", { scope: "all", download: false });
    return file.blob.text();
  }, { view, pageLanguage });
  const language = pdf.match(/\/Lang\s*<(feff[0-9a-f]+)>/i)?.[1];
  expect(Buffer.from(language ?? "", "hex").swap16().toString("utf16le").replace(/^\uFEFF/, "")).toBe(expectedLanguage);
});

for (const reporting of [false, true]) test(`${reporting ? "reporting" : "plain"} grids carry row and cell tones and badges into workbook and PDF fills`, async ({ page }) => {
  await open(page, definition(reporting ? { reporting: {} } : {}));
  const result = await exportBoth(page);
  expect(result.rows[0].tone).toBe("warning");
  expect(result.rows[0].cells.name.badges).toEqual([{ text: "Disabled", tone: "muted" }, { text: "Stale", title: "No sign-in for 90 days" }]);
  expect(result.rows[1].cells.state.tone).toBe("danger");
  expect(result.rows[1].cells.age.tone).toBe("success");
  // Badge pills have no document form: both runtimes report that as a warning on the badge cell and the export still finishes.
  for (const format of ["xlsx", "pdf"]) expect(result.diagnostics[format]).toEqual(["badges"]);
  expect(result.badgeDiagnostics).toEqual([{ code: "badges", columnId: "name", rowId: "a" }]);
  const styles = zipEntry(result.files.xlsx, "xl/styles.xml");
  for (const fill of ["FFF2CC", "FFC7CE", "E2F0D9"]) expect(styles).toContain(fill);
  expect(styles).toContain("9C0006");
  // The badge labels follow the cell's text in both documents.
  const label = "Alice · Disabled · Stale";
  expect(zipEntry(result.files.xlsx, "xl/worksheets/sheet1.xml")).toContain(label);
  expect(pdfRuns(result.files.pdf).map(run => run.text).join(" ")).toContain(label);
  // Fill colours as PDF paints them: warning FFF2CC, danger FFC7CE and success E2F0D9.
  expect(pdfFillColours(result.files.pdf)).toEqual(expect.arrayContaining(["1 0.949 0.8", "1 0.7804 0.8078", "0.8863 0.9412 0.851"]));
});

for (const reporting of [false, true]) test(`${reporting ? "reporting" : "plain"} exports keep the first 64 readable badges of a cell, with a warning`, async ({ page }) => {
  const badges = Array.from({ length: 70 }, (_, index) => ({ text: "B" + index }));
  await open(page, definition({ ...(reporting ? { reporting: {} } : {}),
    columns: [{ id: "name", title: "Name", kind: "text", width: 2000, minWidth: 2000 }, { id: "state", title: "State", kind: "text", width: 120 }],
    rows: [{ id: "a", cells: { name: { value: "Alice", badges: [{ text: " " }, ...badges] }, state: "Active" } }] }));
  const result = await page.evaluate(async api => {
    const output = {};
    for (const format of ["xlsx", "pdf"]) {
      const file = await eval(api).exportAs(format, { scope: "all", download: false });
      output[format] = { bytes: [...new Uint8Array(await file.blob.arrayBuffer())], diagnostics: JSON.parse(JSON.stringify(file.diagnostics)) };
    }
    return output;
  }, api);
  const kept = badges.slice(0, 64).map(badge => badge.text).join(" · ");
  for (const format of ["xlsx", "pdf"]) expect(result[format].diagnostics).toEqual(expect.arrayContaining([
    { code: "BADGES_TRUNCATED:6", columnId: "name", rowId: "a" }, { code: "badges", columnId: "name", rowId: "a" }]));
  // Only the reporting runtime captures column widths; a column wider than Excel's 255 characters is narrowed to fit.
  if (reporting) expect(result.xlsx.diagnostics).toContainEqual({ code: "COLUMN_WIDTH_CLAMPED", columnId: "name" });
  const sheet = zipEntry(result.xlsx.bytes, "xl/worksheets/sheet1.xml");
  expect(sheet).toContain("Alice · " + kept + "<");
  expect(sheet).not.toContain("B64");
  const pdf = pdfRuns(result.pdf.bytes).map(run => run.text).join("");
  expect(pdf).toContain("B63");
  expect(pdf).not.toContain("B64");
});

test("the grid entry exports presenter hyperlinks, highlight fills and declared widths to XLSX", async ({ page }) => {
  await open(page, definition({
    columns: [{ id: "name", title: "Name", kind: "text", width: 2000, minWidth: 2000,
      presenter: { kind: "link", hrefColumn: "url" } }, { id: "url", title: "URL", kind: "text", hidden: true }],
    highlightRules: [{ target: "row", column: "name", operator: "eq", values: ["Atlas"], tone: "warning" }],
    rows: [{ id: "a", cells: { name: "Atlas", url: "https://example.com/report" } }]
  }));
  const output = await page.evaluate(async () => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    const result = await grid.exportAs("xlsx", { scope: "all", download: false });
    return { bytes: [...new Uint8Array(await result.blob.arrayBuffer())], diagnostics: JSON.parse(JSON.stringify(result.diagnostics)) };
  });
  expect(zipEntry(output.bytes, "xl/worksheets/_rels/sheet1.xml.rels")).toContain("https://example.com/report");
  expect(zipEntry(output.bytes, "xl/styles.xml")).toContain("FFF2CC");
  expect(output.diagnostics).toContainEqual({ code: "COLUMN_WIDTH_CLAMPED", columnId: "name" });
});

test("a registered XLSX format still receives the plain grid capture", async ({ page }) => {
  await open(page, definition(), false);
  const value = await page.evaluate(async () => {
    CanopyX.registerExportFormat({ id: "xlsx", label: "Custom workbook", extension: "xlsx",
      write: capture => new Blob([capture.request.presentation]) });
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    return (await grid.exportAs("xlsx", { scope: "all", download: false })).blob.text();
  });
  expect(value).toBe("text");
});

// Each link limit the writers would refuse becomes a warning and the export completes. Links travel through the reporting
// runtime's link presenter; `extra` adds plain columns so a wide PDF prints in bands.
const linked = (rows, extra = 0) => definition({ reporting: {}, pageSize: 200,
  columns: [{ id: "name", title: "Name", kind: "text", width: 200, presenter: { kind: "link", hrefColumn: "url" } }, { id: "url", title: "Url", kind: "text", width: 200 },
    ...Array.from({ length: extra }, (_, index) => ({ id: "c" + index, title: "Column " + index, kind: "text", width: 160 }))],
  rows: rows.map((row, index) => ({ id: "r" + index, cells: { url: "https://example.com/" + index, ...Object.fromEntries(Array.from({ length: extra },
    (_, column) => ["c" + column, "Value " + column])), ...row } })) });
const linkLimits = [
  { name: "XLSX text and badge labels over 32,767 characters move to the linked overflow sheet", format: "xlsx",
    view: () => linked([{ name: { value: "x".repeat(32760), badges: [{ text: "Verified" }] } }, { name: "Short" }]),
    expected: { code: "LINK_ON_LONG_TEXT", columnId: "name", rowId: "r0" } },
  { name: "a PDF link without visible text is dropped", format: "pdf",
    view: () => linked([{ name: "  " }, { name: "Shown" }]), expected: { code: "LINK_WITHOUT_TEXT", columnId: "name", rowId: "r0" } },
  { name: "XLSX links past a worksheet's 65,530 are left out", format: "xlsx",
    view: () => linked(Array.from({ length: 65531 }, (_, index) => ({ name: "Account " + index }))), expected: { code: "LINKS_TRUNCATED:65530" } },
  { name: "PDF first-column links are budgeted for every band they may repeat in", format: "pdf",
    view: () => linked(Array.from({ length: 2600 }, (_, index) => ({ name: "Account " + index })), 38), expected: { code: "LINKS_TRUNCATED:100000" } }
];
for (const limit of linkLimits) test(limit.name, async ({ page }) => {
  test.setTimeout(180000);
  await open(page, limit.view());
  const result = await page.evaluate(async ({ api, format }) => {
    const file = await eval(api).exportAs(format, { scope: "all", download: false });
    return { size: file.blob.size, diagnostics: JSON.parse(JSON.stringify(file.diagnostics)),
      ...(format === "xlsx" ? { bytes: [...new Uint8Array(await file.blob.slice(0, Math.min(file.blob.size, 4000000)).arrayBuffer())] } : {}) };
  }, { api, format: limit.format });
  expect(result.size).toBeGreaterThan(0);
  expect(result.diagnostics).toContainEqual(limit.expected);
  if (limit.expected.code === "LINK_ON_LONG_TEXT") {
    expect(zipEntry(result.bytes, "xl/workbook.xml")).toContain("Text overflow");
    expect(zipEntry(result.bytes, "xl/worksheets/sheet1.xml")).toMatch(/<hyperlink ref="A2"[^>]*location="[^"]*Text overflow/);
    const overflow = zipEntry(result.bytes, "xl/worksheets/sheet2.xml");
    const chunks = [...overflow.matchAll(/<c r="D[2-9][0-9]*"[^>]*><is><t[^>]*>([^<]*)<\/t>/g)];
    expect(chunks.map(chunk => chunk[1]).join("")).toBe("x".repeat(32760) + " · Verified");
  }
});

test("presentation diagnostics stay warnings even when every record repeats one", async ({ page }) => {
  const rows = Array.from({ length: 1200 }, (_, index) => ({ id: "r" + index, className: "host-row",
    cells: { name: { value: "Account " + index, badges: [{ text: "New" }] }, state: { value: "Active", tone: "brand" }, age: index } }));
  await open(page, definition({ reporting: {}, rows, pageSize: 200 }));
  const result = await page.evaluate(async api => {
    const received = [], output = await eval(api).exportAs("xlsx", { scope: "all", download: false, onDiagnostic: item => received.push(item.code) });
    return { size: output.blob.size, received, diagnostics: output.diagnostics.map(item => item.code) };
  }, api);
  expect(result.size).toBeGreaterThan(0);
  expect(result.diagnostics).toHaveLength(1001);
  expect(result.diagnostics.at(-1)).toBe("DIAGNOSTICS_TRUNCATED");
  expect(result.received).toEqual(result.diagnostics);
  expect(new Set(result.diagnostics)).toEqual(new Set(["custom-class", "badges", "UNMAPPED_TONE:brand", "DIAGNOSTICS_TRUNCATED"]));
});

for (const reporting of [false, true]) test(`${reporting ? "reporting" : "plain"} exports keep columns hidden only for a narrow screen and drop chooser-hidden ones`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const columns = ["name", "owner", "region", "state", "notes", "age"].map(id => ({ id, title: id[0].toUpperCase() + id.slice(1), kind: id === "age" ? "number" : "text",
    width: 220, ...(id === "notes" ? { hidden: true } : {}) }));
  await open(page, definition({ columns, rows: [{ id: "a", cells: { name: "Alice", owner: "Ops", region: "North", state: "Active", notes: "x", age: 41 } }],
    ...(reporting ? { reporting: {} } : {}) }));
  const result = await page.evaluate(async api => {
    const grid = eval(api);
    return { shown: [...document.querySelectorAll(".cx-hcell[data-cx-column]")].map(cell => cell.getAttribute("data-cx-column")),
      exported: grid.prepareExport({ scope: "all" }).request.columns.map(column => column.id) };
  }, api);
  expect(result.shown.length).toBeLessThan(5);
  expect(result.exported).toEqual(["name", "owner", "region", "state", "age"]);
});

test("plain Office export retains formats, widths and pins when narrow layout hides fields", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const view = definition({
    columns: [
      { id: "name", title: "Name", kind: "text", width: 200, pinned: "left" },
      { id: "owner", title: "Owner", kind: "text", width: 200 },
      { id: "amount", title: "Amount", kind: "number", width: 480, minWidth: 480, priority: 10000,
        format: { minimumFractionDigits: 2, maximumFractionDigits: 2 } },
      { id: "notes", title: "Internal notes", kind: "text", hidden: true }
    ],
    rows: [{ id: "a", cells: { name: "Atlas", owner: "North", amount: 123.45, notes: "Private" } }],
    formatRules: [{ id: "highlight", column: "amount", when: { operator: "and", filters: [{ column: "amount", operator: "gt", values: [100] }] },
      style: { tone: "danger" } }]
  });
  const formatting = fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-formatting.js"), "utf8");
  const html = viewPage(view).replace("</head>", () => "<script>" + formatting + "</script></head>");
  await page.route("https://canopyx.test/plain-office", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://canopyx.test/plain-office");
  await page.waitForSelector("[data-cx-ready]");
  await nextFrames(page);
  await expect(page.locator('.cx-hcell[data-cx-column="amount"]')).toHaveCount(0);
  await page.addScriptTag({ content: office() });
  const workbook = (resize = false) => page.evaluate(async resize => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    if (resize) {
      grid.setColumnVisible("owner", false);
      grid.setColumnWidth("owner", 800);
    }
    const file = await grid.exportAs("xlsx", { scope: "all", download: false,
      ...(resize ? { columns: ["name", "owner", "amount"] } : {}) });
    return { bytes: [...new Uint8Array(await file.blob.arrayBuffer())], reporting: typeof grid.materializeExport };
  }, resize);
  const result = await workbook();
  expect(result.reporting).toBe("undefined");
  const sheet = zipEntry(result.bytes, "xl/worksheets/sheet1.xml"), styles = zipEntry(result.bytes, "xl/styles.xml");
  expect(sheet).toContain("123.45");
  expect(sheet).not.toContain("Internal notes");
  expect(sheet).toMatch(/<pane [^>]*xSplit="1"/);
  expect(sheet).toMatch(/<col [^>]*width="[4-9][0-9](?:\.[0-9]+)?"/);
  expect(sheet).toContain("<conditionalFormatting");
  expect(styles).toContain("0.00");
  expect(styles).toContain("FFC7CE");
  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(page.locator('.cx-hcell[data-cx-column="owner"]')).toBeVisible();
  const resized = zipEntry((await workbook(true)).bytes, "xl/worksheets/sheet1.xml");
  expect(resized).toMatch(/<col min="2" max="2" width="1[01][0-9](?:\.[0-9]+)?"/);
});

test("Office files retain centered and directional column alignment", async ({ page }) => {
  await open(page, definition({
    columns: [
      { id: "name", title: "Name", kind: "text", alignment: "start", width: 200, fixed: true },
      { id: "amount", title: "Amount", kind: "number", alignment: "end", width: 140, fixed: true },
      { id: "rate", title: "Rate", kind: "number", alignment: "center", width: 140, fixed: true }
    ],
    rows: [{ id: "a", cells: { name: "Atlas", amount: 120, rate: 4 } }]
  }));
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  const { files } = await exportBoth(page);
  const sheet = zipEntry(files.xlsx, "xl/worksheets/sheet1.xml"), styles = zipEntry(files.xlsx, "xl/styles.xml");
  const formats = [...styles.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/xf>)/g)];
  for (const [cell, alignment] of [["A2", "right"], ["B2", "left"], ["C2", "center"]]) {
    const index = Number(new RegExp('<c r="' + cell + '" s="(\\d+)"').exec(sheet)[1]);
    expect(formats[index][0]).toContain('horizontal="' + alignment + '"');
  }
  const left = await page.evaluate(async () => {
    document.documentElement.dir = "ltr";
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    const { blob } = await grid.exportAs("pdf", { scope: "all", download: false });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  const atlas = bytes => pdfRuns(bytes).find(run => run.text === "Atlas").x;
  expect(atlas(files.pdf)).toBeGreaterThan(atlas(left) + 10);
});

test("a PDF above the row limit points to the workbook without loading the Office writers", async ({ page }) => {
  const officeRequests = [];
  await page.route(/canopyx-(office-export|officeimo)\.js$/, route => {
    officeRequests.push(route.request().url());
    return route.abort();
  });
  await open(page, definition(), false);
  await page.evaluate(async api => {
    const host = document.querySelector("[data-canopyx-host]"), view = JSON.parse(JSON.stringify(eval(api).view));
    view.source = { kind: "host" }; delete view.rows;
    eval(api).destroy(); host.replaceChildren(); host.style.height = "450px";
    window.reads = 0;
    const grid = CanopyX.createDataGrid(host, { view, source: { query(query) {
      window.reads++;
      return { protocol: "canopyx/2", type: "gridPage", view: query.view, revision: "large", offset: query.offset, total: 20001, matched: 20001,
        items: Array.from({ length: Math.min(query.limit, 20001 - query.offset) }, (_, index) => ({ id: "r" + (query.offset + index),
          cells: { name: "Account " + (query.offset + index), state: "Active", age: index } })) };
    } } });
    await grid.ready;
  }, api);
  const message = "PDF export holds up to 20,000 rows. Use the Excel workbook (.xlsx) for larger exports.";
  const refused = await page.evaluate(async api => {
    const before = window.reads;
    try { await eval(api).exportAs("pdf", { scope: "all", download: false }); return "exported"; }
    catch (error) { return { message: error.message, reads: window.reads - before }; }
  }, api);
  expect(refused).toEqual({ message, reads: 0 });
  await openGridControl(page, "export");
  const panel = page.locator(".cx-grid-export .cx-grid-panel");
  await panel.getByRole("button", { name: "PDF", exact: true }).click();
  await expect(panel.locator(".cx-grid-delivery-status")).toHaveText(message);
  await expect(panel.getByRole("button", { name: "Excel workbook (.xlsx)", exact: true })).toBeEnabled();
  expect(officeRequests).toEqual([]);
});
