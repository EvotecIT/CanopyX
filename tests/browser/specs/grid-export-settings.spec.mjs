import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { viewPage, nextFrames, openGridControl, repo } from "./support.mjs";

// Export settings (docs/data-protocol.md, "Export, clipboard and record details"): the author's exportFileName and a
// declared view's own name decide the download name, and exportHidden decides which hidden columns an export keeps.
const api = "document.querySelector('[data-canopyx-host]').canopyx";
const rows = Array.from({ length: 30 }, (_, i) => ({ id: "d" + String(i).padStart(2, "0"),
  cells: { name: "Device " + i, size: { value: i, text: i + " GB" }, kind: i % 2 ? "laptop" : "desktop", serial: "S-" + i, secret: "k" + i } }));
const definition = (extra = {}) => ({ protocol: "canopyx/2", type: "grid", id: "devices", label: "Devices", source: { kind: "inline" },
  rowHeight: 28, pageSize: 100, selection: "multiple", search: true,
  columns: [{ id: "name", title: "Name", kind: "text", width: 160, sortable: true }, { id: "size", title: "Size", kind: "number", width: 100, sortable: true },
    { id: "kind", title: "Kind", kind: "text", width: 100 }, { id: "serial", title: "Serial", kind: "text", width: 100, hidden: true },
    { id: "secret", title: "Secret", kind: "text", width: 100, hidden: true, exportable: false }],
  rows, ...extra });
// A stand-in workbook writer records the capture it receives, as the XLSX writer would read it.
const fakeXlsx = `window.writes=[];CanopyX.registerExportFormat({id:'xlsx',label:'Download Excel',extension:'xlsx',
  async write(capture,context){const ids=[];for await(const row of capture.rows())ids.push(row.id);
  window.writes.push({fileName:context.fileName,columns:capture.request.columns.map(column=>column.id),requestFileName:capture.request.fileName,rows:ids});
  return new Blob(['xlsx']);}});`;

async function open(page, view, setup = fakeXlsx) {
  const assets = path.join(repo, "CanopyX.Html/Assets");
  await page.route(/http:\/\/canopyx.test\/canopyx-presets\.(js|css)$/, route => route.fulfill({ path: path.join(assets, path.basename(new URL(route.request().url()).pathname)) }));
  await page.route("http://canopyx.test/settings", route => route.fulfill({ contentType: "text/html",
    body: viewPage(view).replace("</head>", "<script>" + setup + "</script></head>") }));
  await page.goto("http://canopyx.test/settings");
  await page.evaluate(code => eval(code).ready, api);
  await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
}
async function download(page, label) {
  const pending = page.waitForEvent("download");
  await page.locator(".cx-grid-export").getByRole("button", { name: label, exact: true }).click();
  const file = await pending;
  return { name: file.suggestedFilename(), text: fs.readFileSync(await file.path(), "utf8") };
}
const csvHeader = text => text.split("\r\n")[0].split(",");
const csvRows = text => text.split("\r\n").filter(Boolean).slice(1).map(line => line.split(",")[0]);

for (const reporting of [false, true]) test(`the grid's exportFileName names ${reporting ? "reporting" : "ordinary"} downloads and writer contexts`, async ({ page }) => {
  const fileName = reporting ? "😀".repeat(51) : "Device inventory";
  await open(page, definition({ exportFileName: fileName, ...(reporting ? { reporting: {} } : {}) }));
  await openGridControl(page, "export");
  expect((await download(page, "CSV")).name).toBe(fileName + ".csv");
  expect((await download(page, "Download Excel")).name).toBe(fileName + ".xlsx");
  expect(await page.evaluate(() => window.writes.at(-1).fileName)).toBe(fileName);
  const named = await page.evaluate(code => eval(code).prepareExport({ scope: "all" }).request.fileName, api);
  expect(named).toBe(fileName);
  if (reporting) expect(await page.evaluate(code => eval(code).prepareExport({ scope: "all", fileName: "Chosen" }).request.fileName, api)).toBe("Chosen");
});

test("a grid without a name keeps its current download names", async ({ page }) => {
  await open(page, definition());
  await openGridControl(page, "export");
  expect((await download(page, "CSV")).name).toBe("devices.csv");
  expect(await page.evaluate(code => Object.hasOwn(eval(code).prepareExport({ scope: "all" }).request, "fileName"), api)).toBe(false);
  await expect(page.locator(".cx-grid-export .cx-export-hidden")).toBeHidden();
});

test("the applied declared view names the export until another state replaces it", async ({ page }) => {
  await open(page, definition({ exportFileName: "devices-all", viewPresets: [
    { id: "laptops", label: "Laptops", filters: [{ column: "kind", operator: "eq", values: ["laptop"] }], exportFileName: "laptops", default: true },
    { id: "everything", label: "Everything" }] }));
  const name = () => page.evaluate(code => eval(code).prepareExport({ scope: "filtered" }).request.fileName, api);
  expect(await name()).toBe("laptops");
  await expect(page.evaluate(code => eval(code).setState({}), api)).rejects.toThrow("invalid grid state");
  expect(await name()).toBe("laptops");
  await openGridControl(page, "export");
  const laptops = await download(page, "CSV");
  expect(laptops.name).toBe("laptops.csv");
  expect(csvRows(laptops.text)).toHaveLength(15);
  await page.evaluate(code => eval(code).applyViewPreset("everything"), api);
  expect(await name()).toBe("devices-all");
  await page.evaluate(code => eval(code).applyViewPreset("laptops"), api);
  expect(await name()).toBe("laptops");
  await page.evaluate(async code => { const grid = eval(code); await grid.setState(grid.getState()); }, api);
  expect(await name()).toBe("devices-all");
  await page.evaluate(code => eval(code).resetView(), api);
  expect(await name()).toBe("laptops");
});

test("exportHidden ask adds a checkbox the menu's CSV, workbook and selected exports follow", async ({ page }) => {
  await open(page, definition({ exportHidden: "ask" }));
  await page.evaluate(code => { const grid = eval(code); grid.setColumnVisible("kind", false); grid.setSelection(["d03", "d01"]); }, api);
  await openGridControl(page, "export");
  const hidden = page.locator(".cx-grid-export").getByRole("checkbox", { name: "Include hidden columns" });
  await expect(hidden).toBeVisible();
  await expect(hidden).not.toBeChecked();
  expect(csvHeader((await download(page, "CSV")).text)).toEqual(["Name", "Size"]);
  await download(page, "Download Excel");
  expect(await page.evaluate(() => window.writes.at(-1).columns)).toEqual(["name", "size"]);

  await hidden.check();
  expect(csvHeader((await download(page, "CSV")).text)).toEqual(["Name", "Size", "Kind", "Serial"]);
  await download(page, "Download Excel");
  expect(await page.evaluate(() => window.writes.at(-1).columns)).toEqual(["name", "size", "kind", "serial"]);
  await page.locator(".cx-grid-export").getByRole("combobox").selectOption("selected");
  const selected = await download(page, "CSV");
  expect(csvHeader(selected.text)).toEqual(["Name", "Size", "Kind", "Serial"]);
  expect(selected.text).toContain("S-3");
  expect(csvRows(selected.text)).toEqual(["Device 1", "Device 3"]);
  // Calls outside the menu keep the column chooser.
  expect(await page.evaluate(code => eval(code).prepareExport({ scope: "all" }).request.columns.map(column => column.id), api)).toEqual(["name", "size"]);

  await hidden.uncheck();
  expect(csvHeader((await download(page, "CSV")).text)).toEqual(["Name", "Size"]);
});

test("print keeps the hidden-column choice after a selection change", async ({ page }) => {
  const view = definition({ exportHidden: "ask" });
  for (const column of view.columns) if (column.id !== "serial") column.exportable = false;
  await open(page, view, `CanopyX.configure('devices',{onPrint({snapshot}) {
    window.printedColumns=snapshot.request.columns.map(column=>column.id);
  }});`);
  await openGridControl(page, "export");
  const menu = page.locator(".cx-grid-export"), print = menu.getByRole("button", { name: "Print" });
  await expect(print).toBeDisabled();
  await menu.getByRole("checkbox", { name: "Include hidden columns" }).check();
  await expect(print).toBeEnabled();
  await page.evaluate(code => eval(code).setSelection(["d01"]), api);
  await expect(print).toBeEnabled();
  await print.click();
  await expect.poll(() => page.evaluate(() => window.printedColumns)).toEqual(["serial"]);
});

test("exportHidden always and declared choose which hidden columns every capture keeps", async ({ page }) => {
  for (const [setting, expected] of [["always", ["name", "size", "kind", "serial"]], ["declared", ["name", "size", "serial"]], ["never", ["name", "size"]]]) {
    await open(page, definition({ exportHidden: setting }));
    const columns = await page.evaluate(code => {
      const grid = eval(code);
      grid.setColumnVisible("kind", false);
      grid.setColumnVisible("serial", true);
      grid.setColumnVisible("serial", false);
      return grid.prepareExport({ scope: "all" }).request.columns.map(column => column.id);
    }, api);
    expect(columns, setting).toEqual(expected);
    await openGridControl(page, "export");
    await expect(page.locator(".cx-grid-export .cx-export-hidden")).toBeHidden();
    expect(csvHeader((await download(page, "CSV")).text).length, setting).toBe(expected.length);
  }
});

test("hosted exports receive the file name and the hidden columns in their request", async ({ page }) => {
  const view = definition({ exportFileName: "devices-hosted", exportHidden: "always" });
  view.source = { kind: "host" }; delete view.rows;
  await open(page, view, `window.exports=[];CanopyX.configure('devices',{onExport:async event=>{window.exports.push(JSON.parse(JSON.stringify(event.request)));},
    source:{async query(query){const all=Array.from({length:30},(_,i)=>({id:'d'+String(i).padStart(2,'0'),cells:{name:'Device '+i,size:i,kind:'laptop',serial:'S-'+i,secret:'k'+i}}));
      return {protocol:'canopyx/2',type:'gridPage',view:'devices',revision:'r1',offset:query.offset,total:30,matched:30,items:all.slice(query.offset,query.offset+query.limit)};}}});`);
  const request = await page.evaluate(async code => { const grid = eval(code); grid.setSelection(["d02", "d05"]);
    await grid.exportToHost("xlsx", { scope: "selected" }); return window.exports.at(-1); }, api);
  expect(request.fileName).toBe("devices-hosted");
  expect(request.scope).toBe("selected");
  expect(request.selection).toEqual(["d02", "d05"]);
  expect(request.columns.map(column => column.id)).toEqual(["name", "size", "kind", "serial"]);
});
