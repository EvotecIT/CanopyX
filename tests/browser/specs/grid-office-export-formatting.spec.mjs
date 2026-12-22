import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { formattingPage, healthView, read } from "./formatting-support.mjs";
import { zipEntry } from "./office-file-support.mjs";
import { nextFrames } from "./support.mjs";

// Formatting rules in an exported workbook: native conditional formatting with the bounds, clock and theme colours the
// grid used, and fixed cell styles where Excel has no equivalent. OfficeIMO's own tests cover each condition.
const office = ["officeimo", "office-export"].map(name => read("canopyx-" + name + ".js")).join("\n");
const where = (column, operator, ...values) => ({ operator: "and", filters: [{ column, operator, values }] });

async function open(page, view, script = "") {
  await page.route("http://canopyx.test/office-formatting", route => route.fulfill({ contentType: "text/html", body: formattingPage(view, { script }) }));
  await page.goto("http://canopyx.test/office-formatting"); await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
  await page.addScriptTag({ content: office });
}
async function workbook(page, options = {}, setup = "") {
  const result = await page.evaluate(async ({ options, setup }) => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx;
    await new Function("grid", "return (async () => {" + setup + "})()")(grid);
    const output = await grid.exportAs("xlsx", { scope: "all", download: false, ...options });
    return { bytes: [...new Uint8Array(await output.blob.arrayBuffer())], codes: output.diagnostics.map(item => item.code) };
  }, { options, setup });
  const bytes = Buffer.from(result.bytes), sheet = zipEntry(bytes, "xl/worksheets/sheet1.xml"), styles = zipEntry(bytes, "xl/styles.xml");
  const rules = [...sheet.matchAll(/<conditionalFormatting sqref="([^"]+)">(.*?)<\/conditionalFormatting>/g)].flatMap(([, range, body]) =>
    [...body.matchAll(/<cfRule type="(\w+)"/g)].map(([, type]) => ({ range, type })));
  const fills = [...(/<fills[^>]*>(.*?)<\/fills>/.exec(styles)[1]).matchAll(/<fill>(.*?)<\/fill>/g)].map(match => /fgColor rgb="FF(\w+)"/.exec(match[1])?.[1]);
  const cells = [...(/<cellXfs[^>]*>(.*?)<\/cellXfs>/.exec(styles)[1]).matchAll(/<xf [^>]*fillId="(\d+)"/g)].map(match => fills[Number(match[1])]);
  const fixed = [...sheet.matchAll(/<c r="([A-Z]+\d+)"[^>]* s="(\d+)"/g)].filter(match => !/^[A-Z]+1$/.test(match[1]) && cells[Number(match[2])]).map(match => match[1] + ":" + cells[Number(match[2])]);
  return { bytes, sheet, styles, rules, fixed, codes: result.codes };
}
const save = (info, name, file, native) => {
  const path = info.outputPath(name + ".xlsx");
  fs.writeFileSync(path, file.bytes);
  fs.writeFileSync(path + ".json", JSON.stringify({ expectedCount: 0, formatting: { native } }));
};

for (const reporting of [false, true]) test(`a ${reporting ? "reporting" : "plain"} grid's rules stay live in the workbook`, async ({ page }, info) => {
  await open(page, healthView(40, { exportFormats: ["xlsx"], ...(reporting ? { reporting: {} } : {}) }));
  const all = await workbook(page);
  expect(all.codes).toEqual([]);
  expect(new Set(all.rules.map(rule => rule.type))).toEqual(new Set(["expression", "dataBar", "colorScale"]));
  expect(all.fixed).toEqual([]);
  expect(all.sheet).toContain('<x14:dataBar minLength="0" maxLength="100" showValue="1" gradient="0"');
  // Automatic bounds are the ones on screen: every loaded row, whichever rows the export takes.
  const scale = /<colorScale><cfvo type="num" val="(\d+)"\/>.*?<cfvo type="num" val="(\d+)"\/><color/;
  const latencies = healthView(40).rows.map(row => row.cells.latency);
  expect(scale.exec(all.sheet).slice(1).map(Number)).toEqual([Math.min(...latencies), Math.max(...latencies)]);
  const selected = await workbook(page, { scope: "selected" }, 'grid.setSelection(["srv-00001", "srv-00005"]);');
  expect(scale.exec(selected.sheet).slice(1)).toEqual(scale.exec(all.sheet).slice(1));
  expect(selected.rules.every(rule => rule.range.split(" ").every(range => /^[A-Z]2:[A-Z]3$/.test(range)))).toBe(true);
  const filtered = await workbook(page, { scope: "filtered" }, 'await grid.setQuery({ search: "North" });');
  expect(filtered.rules.every(rule => /^[A-Z]2:[A-Z]11$/.test(rule.range))).toBe(true);
  for (const [name, file] of Object.entries({ all, selected, filtered })) save(info, name, file, true);
});

test("rules without an Excel form keep their look as fixed styles beside the native ones", async ({ page }, info) => {
  const view = healthView(12, { exportFormats: ["xlsx"], formatRules: [
    { id: "named", column: "name", when: where("name", "matches", "-00[13]$"), style: { tone: "danger" } },
    { id: "region", column: "region", when: where("region", "eq", "north"), style: { tone: "brand" } },
    { id: "status", column: "status", when: where("status", "eq", "Down"), style: { tone: "success" } },
    { id: "memory", column: "memory", when: where("name", "matches", "."), style: { scale: { stops: [{ type: "number", value: 0, tone: "success" }, { type: "number", value: 100, tone: "danger" }] } } }] });
  // A label beside the value is what the workbook cell holds, so a rule on that column cannot read the value there.
  view.rows[5].cells.status = { value: "Down", badges: [{ text: "Paged" }] };
  await open(page, view, 'document.addEventListener("DOMContentLoaded", () => document.querySelector("[data-canopyx-host]").style.setProperty("--hfx-color-status-brand-fg", "rgb(124, 58, 237)"));');
  const file = await workbook(page);
  expect(file.codes).toEqual(expect.arrayContaining(["UNSUPPORTED_RULE_FILTER:matches:named", "RULE_COLUMN_EXPORTS_LABELS:status:status", "UNSUPPORTED_RULE_FILTER:matches:memory"]));
  // A text column writes its icon as a rule of its own, for text short enough to show it.
  expect(file.rules).toEqual([{ range: "G2:G13", type: "expression" }, { range: "G2:G13", type: "expression" }]);
  expect(file.fixed.filter(cell => !cell.startsWith("D"))).toEqual(["A3:FFC7CE", "A5:FFC7CE", "B7:E2F0D9"]);
  expect(file.fixed.filter(cell => cell.startsWith("D"))).toHaveLength(12);
  // The host's violet, readable on its own tint.
  const [, font, fill] = /<dxf>.*?<font>.*?rgb="FF(\w{6})".*?<\/font>.*?rgb="FF(\w{6})"/.exec(file.styles);
  const [red, green, blue] = [0, 2, 4].map(at => parseInt(fill.slice(at, at + 2), 16));
  expect(blue).toBeGreaterThan(red); expect(red).toBeGreaterThan(green); expect(font).not.toBe(fill);
  save(info, "fallback", file, true);
});

test("hidden and moved columns, grouped rows and later rule changes leave the exported rules correct", async ({ page }, info) => {
  const view = healthView(16, { exportFormats: ["xlsx"], reporting: { groupable: true, groupBy: [{ column: "region", direction: "asc" }] } });
  await open(page, view);
  const grouped = await workbook(page, { scope: "filtered" });
  expect(grouped.rules.length).toBeGreaterThan(0);
  expect(grouped.rules.every(rule => rule.range.split(" ").length === 4)).toBe(true);
  save(info, "grouped", grouped, true);

  // The server-down rule reads a hidden column: its rows are painted, and the CPU rules stay live in the column's new place.
  const moved = await workbook(page, {}, 'await grid.setQuery({ groupBy: [] }); grid.setColumnOrder(["cpu", "name", "latency", "status", "memory", "checked", "region"]); grid.setColumnVisible("status", false);');
  expect(moved.codes).toContain("RULE_COLUMN_NOT_EXPORTED:status:down");
  expect(moved.sheet).toMatch(/<c r="A1"[^>]*>.*?CPU %/);
  expect(moved.rules.some(rule => rule.type === "dataBar")).toBe(true);
  expect(moved.fixed.some(cell => cell.endsWith(":FFC7CE"))).toBe(true);
  save(info, "moved", moved, true);

  const kept = await page.evaluate(async () => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx, capture = grid.prepareExport({ scope: "all", values: "raw" });
    await grid.setFormatRules([]);
    const rows = []; for await (const row of capture.rows()) rows.push(row);
    return { rules: capture.request.formatRules.length, scale: rows[0].cells.latency.format.scale, emphasis: rows.map(row => row.cells.cpu.format?.emphasis).filter(Boolean) };
  });
  expect(kept.rules).toBe(6); expect(kept.scale).toEqual({ from: "success", to: "warning", fraction: 0 }); expect(new Set(kept.emphasis)).toEqual(new Set(["text"]));
});

test("a cell's own tone stays above a row rule's tint", async ({ page }) => {
  const view = healthView(6, { exportFormats: ["xlsx"], formatRules: [{ id: "row", target: "row", style: { tone: "warning", icon: "none" } }] });
  for (const row of view.rows) for (const [id, cell] of Object.entries(row.cells)) if (cell?.tone) { row.cells[id] = { ...cell }; delete row.cells[id].tone; }
  view.rows[2].cells.region = { value: "north", tone: "danger" };
  await open(page, view);
  const file = await workbook(page), fixed = file.fixed.filter(cell => cell.startsWith("G"));
  expect(file.codes).toEqual(["RULE_COLUMN_HAS_CELL_TONES"]);
  expect(new Set(file.rules.map(rule => rule.range))).toEqual(new Set(["A2:F7"]));
  expect(fixed).toEqual(["G2:FFF2CC", "G3:FFF2CC", "G4:FFC7CE", "G5:FFF2CC", "G6:FFF2CC", "G7:FFF2CC"]);
});

test("a translucent theme colour does not take over the tone before it", async ({ page }) => {
  const view = healthView(4, { exportFormats: ["xlsx"], formatRules: [
    { id: "first", column: "name", style: { tone: "brand" } }, { id: "second", column: "region", style: { tone: "accent" } }] });
  await open(page, view, 'document.addEventListener("DOMContentLoaded", () => { const style = document.querySelector("[data-canopyx-host]").style; style.setProperty("--hfx-color-status-brand-fg", "rgb(255, 0, 0)"); style.setProperty("--hfx-color-status-accent-fg", "rgba(0, 0, 255, .5)"); });');
  const file = await workbook(page), fonts = [...file.styles.matchAll(/<dxf>.*?<font>.*?rgb="FF(\w{6})"/g)].map(match => match[1]);
  const [red, green, blue] = [0, 2, 4].map(at => parseInt(fonts[1].slice(at, at + 2), 16));
  expect(blue).toBeGreaterThan(red); expect(Math.abs(red - green)).toBeLessThan(3);
});

test("a remote grid keeps the badges of rows it has not read yet, and its other rules stay live", async ({ page }) => {
  const view = healthView(0, { exportFormats: ["xlsx"], pageSize: 50 }), rows = healthView(400).rows;
  view.source = { kind: "host" }; delete view.rows;
  rows[395].cells.status = { value: "Down", badges: [{ text: "Paged" }] };
  await open(page, view, "CanopyX.configure('health',{source:{query(q){const rows=" + JSON.stringify(rows) +
    ";return {protocol:'canopyx/2',type:'gridPage',view:'health',revision:'r1',offset:q.offset,total:rows.length,matched:rows.length,items:rows.slice(q.offset,q.offset+q.limit)};}}});");
  const file = await workbook(page);
  expect(file.codes).toContain("RULE_COLUMN_EXPORTS_LABELS:status:down");
  expect(file.sheet).toContain("Down · Paged");
  expect(new Set(file.rules.map(rule => rule.type))).toEqual(new Set(["expression", "dataBar", "colorScale"]));
});
