import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { repo } from "./support.mjs";

// A flat grid prints a plain table in place of the interactive grid: its visible columns, the cells as the grid formats them,
// at most printRows rows with a note for the rest. A fragment still waiting to mount draws the table from its document
// without building the grid, and every copy leaves the page after printing.
const assets = path.join(repo, "CanopyX.Html/Assets");
const columns = [
  { id: "name", title: "Name", kind: "text", rowHeader: true, sortable: true },
  { id: "size", title: "Size", kind: "number", sortable: true, format: { minimumFractionDigits: 1, maximumFractionDigits: 1 } },
  { id: "state", title: "State", kind: "text", valueLabels: { on: "Enabled", off: "Disabled" } },
  { id: "secret", title: "Secret", kind: "text", hidden: true }
];
const rows = count => Array.from({ length: count }, (_, i) => ({ id: "r" + i,
  cells: { name: "Record " + String(i).padStart(4, "0"), size: i * 1000.25, state: i % 2 ? "on" : "off", secret: "hidden " + i } }));
const grid = (id, extra) => ({ protocol: "canopyx/2", type: "grid", id, label: "Records " + id, source: { kind: "inline" },
  rowHeight: 30, pageSize: 100, selection: "single", columns, rows: rows(6), ...extra });
const fragment = (view, mode) => `<div id="${view.id}" class="cx-host" data-canopyx-host${mode ? ` data-cx-mount="${mode}"` : ""} data-cx-height="300px">` +
  `<script type="application/json" class="cx-config">${JSON.stringify(view).replace(/</g, "\\u003c")}</script></div>`;

async function open(page, body, runtime = "canopyx-grid") {
  await page.route("http://canopyx.test/assets/**", route => route.fulfill({ path: path.join(assets, path.basename(new URL(route.request().url()).pathname)) }));
  // The page's policy allows no inline style or script: the copy is made of elements and classes.
  await page.route("http://canopyx.test/test.css", route => route.fulfill({ contentType: "text/css", body: ".spacer{height:4000px}" }));
  await page.route("http://canopyx.test/page", route => route.fulfill({ contentType: "text/html",
    headers: { "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'" },
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Print</title><link rel="stylesheet" href="assets/${runtime}.css">` +
      `<link rel="stylesheet" href="test.css"><script src="assets/${runtime}.js"></script></head><body class="cx-page">${body}</body></html>` }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("http://canopyx.test/page");
  return errors;
}

// What each host puts on paper, read between beforeprint and afterprint under print media.
async function printed(page, ids) {
  await page.emulateMedia({ media: "print" });
  const paper = await page.evaluate(ids => {
    dispatchEvent(new Event("beforeprint"));
    const read = id => {
      const host = document.getElementById(id), copy = host.querySelector(":scope > .cx-grid-paper");
      const shown = [...host.children].filter(child => getComputedStyle(child).display !== "none");
      return { mounted: host.hasAttribute("data-canopyx-mounted"), shown: shown.map(child => child.className),
        caption: copy?.querySelector("caption")?.textContent,
        head: [...copy?.querySelectorAll("thead th") || []].map(th => th.textContent),
        rows: [...copy?.querySelectorAll("tbody tr") || []].map(tr => [...tr.children].map(cell => cell.textContent)),
        note: copy?.querySelector(".cx-grid-papernote")?.textContent ?? null };
    };
    const result = Object.fromEntries(ids.map(id => [id, read(id)]));
    dispatchEvent(new Event("afterprint"));
    result.left = document.querySelectorAll(".cx-grid-paper").length;
    return result;
  }, ids);
  await page.emulateMedia({ media: "screen" });
  return paper;
}

test("a mounted grid prints its current result as a table of its visible columns", async ({ page }) => {
  const errors = await open(page, fragment(grid("shown")));
  await page.locator("#shown").evaluate(host => host.canopyx.ready);
  await page.locator("#shown").evaluate(host => host.canopyx.setQuery({ search: "", sort: [{ column: "size", direction: "desc" }] }));
  expect(await page.locator("#shown .cx-grid-paper").count()).toBe(0);
  const paper = await printed(page, ["shown"]);
  expect(paper.shown).toEqual({ mounted: true, shown: ["cx-grid-paper"], caption: "Records shown", head: ["Name", "Size", "State"],
    rows: [5, 4, 3, 2, 1, 0].map(i => ["Record 000" + i, (i * 1000.25).toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), i % 2 ? "Enabled" : "Disabled"]),
    note: null });
  expect(paper.left).toBe(0);
  expect(errors).toEqual([]);
});

test("a hosted grid prints the rows it has loaded from the start and counts the rest", async ({ page }) => {
  const errors = await open(page, `<div id="hosted" class="cx-host"></div>`);
  const paper = await page.evaluate(async () => {
    const all = Array.from({ length: 300 }, (_, i) => ({ id: "h" + i, cells: { name: "Host " + i, size: i, state: "on" } }));
    const host = document.getElementById("hosted");
    const view = { protocol: "canopyx/2", type: "grid", id: "hosted", label: "Hosted", source: { kind: "host" }, rowHeight: 30, pageSize: 100,
      selection: "single", columns: [{ id: "name", title: "Name", kind: "text" }, { id: "size", title: "Size", kind: "number" }] };
    const source = { query: async query => {
      const matching = all.filter(row => row.cells.name.includes(query.search));
      return { protocol: "canopyx/2", type: "gridPage", view: "hosted", revision: "1", offset: query.offset, total: all.length, matched: matching.length,
        items: matching.slice(query.offset, query.offset + query.limit) };
    } };
    const grid = CanopyX.createDataGrid(host, { view, source });
    await grid.ready;
    dispatchEvent(new Event("beforeprint"));
    const first = { rows: host.querySelectorAll(".cx-grid-paper tbody tr").length, note: host.querySelector(".cx-grid-papernote")?.textContent };
    dispatchEvent(new Event("afterprint"));
    await grid.setQuery({ search: "Host 1" });
    dispatchEvent(new Event("beforeprint"));
    const filtered = { rows: host.querySelectorAll(".cx-grid-paper tbody tr").length, note: host.querySelector(".cx-grid-papernote")?.textContent ?? null };
    dispatchEvent(new Event("afterprint"));
    return { first, filtered };
  });
  expect(paper.first).toEqual({ rows: 100, note: "100 of 300 rows" });
  // Host 1, Host 10–19 and Host 100–199: 111 matches, of which the first page is loaded.
  expect(paper.filtered).toEqual({ rows: 100, note: "100 of 111 rows" });
  expect(errors).toEqual([]);
});

test("a grid prints at most printRows rows and says how many there are", async ({ page }) => {
  const errors = await open(page, fragment(grid("long", { rows: rows(1234), printRows: 40 })));
  await page.locator("#long").evaluate(host => host.canopyx.ready);
  const paper = await printed(page, ["long"]);
  expect(paper.long.rows.length).toBe(40);
  // Rows without a sort keep the grid's own order: by row identity.
  expect(paper.long.rows.slice(0, 4).map(row => row[0])).toEqual(["Record 0000", "Record 0001", "Record 0010", "Record 0100"]);
  expect(paper.long.note).toBe("40 of 1,234 rows");
  expect(errors).toEqual([]);
});

test("a fragment waiting to mount prints its document's rows without building the grid", async ({ page, browserName }) => {
  const view = grid("waiting", { rows: rows(700), query: { sort: [{ column: "name", direction: "desc" }] } });
  const errors = await open(page, `<div class="spacer"></div>${fragment(view, "visible")}`);
  await expect(page.locator("#waiting")).not.toHaveAttribute("data-canopyx-mounted");
  const paper = await printed(page, ["waiting"]);
  expect(paper.waiting.mounted).toBe(false);
  expect(paper.waiting.shown).toEqual(["cx-grid-paper"]);
  expect(paper.waiting.head).toEqual(["Name", "Size", "State"]);
  expect(paper.waiting.rows.length).toBe(500);
  expect(paper.waiting.rows[0]).toEqual(["Record 0699", (699 * 1000.25).toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), "Enabled"]);
  expect(paper.waiting.note).toBe("500 of 700 rows");
  expect(paper.left).toBe(0);
  if (browserName === "chromium") {
    // The browser's own print: the copy is on paper before the page prints, and the grid still waits afterwards.
    const pdf = await page.pdf();
    expect(pdf.length).toBeGreaterThan(0);
    await expect(page.locator("#waiting")).not.toHaveAttribute("data-canopyx-mounted");
  }
  expect(errors).toEqual([]);
});

test("a host draws the copy of an unmounted dataset grid from the rows it holds", async ({ page }) => {
  const view = grid("shared", { rows: undefined, source: { kind: "inline", dataset: "records" } });
  const errors = await open(page, fragment(view, "manual"));
  const result = await page.evaluate(rows => {
    const host = document.getElementById("shared");
    const without = CanopyX.drawPrintCopy(host);
    const drawn = CanopyX.drawPrintCopy(host, { rows, maxRows: 2 });
    const copy = host.querySelector(".cx-grid-paper");
    return { without, drawn, mounted: host.hasAttribute("data-canopyx-mounted"),
      rows: [...copy.querySelectorAll("tbody tr")].map(tr => tr.firstChild.textContent), note: copy.querySelector(".cx-grid-papernote").textContent,
      screen: getComputedStyle(copy).display };
  }, rows(3));
  expect(result).toEqual({ without: false, drawn: true, mounted: false, rows: ["Record 0000", "Record 0001"], note: "2 of 3 rows", screen: "none" });
  expect(errors).toEqual([]);
});

test("boards and other presentations keep their own print copies", async ({ page }) => {
  const board = grid("board", { columns: [...columns, { id: "lane", title: "Lane", kind: "text" }],
    rows: rows(4).map(row => ({ ...row, cells: { ...row.cells, lane: "todo" } })), board: { column: "lane", lanes: [{ value: "todo", label: "To do" }] } });
  const errors = await open(page, fragment(board, "manual"));
  expect(await page.evaluate(() => CanopyX.drawPrintCopy(document.getElementById("board")))).toBe(false);
  expect(errors).toEqual([]);
});

test("a waiting grid prints badges and its authored sort under column defaults, even without the host class", async ({ page }) => {
  const view = grid("defaults", { columns: columns.map(column => ({ ...column, sortable: undefined })),
    columnDefaults: [{ targets: ["#name"], sortable: true }], query: { sort: [{ column: "name", direction: "asc" }] },
    rows: [{ id: "z", cells: { name: "Zulu", size: 1, state: { value: "on", badges: [{ text: "Pilot" }] } } }, { id: "a", cells: { name: "Alpha", size: 2, state: "off" } }] });
  const errors = await open(page, `<div class="spacer"></div>${fragment(view, "visible").replace(' class="cx-host"', "")}`);
  const paper = await printed(page, ["defaults"]);
  expect(paper.defaults.mounted).toBe(false);
  expect(paper.defaults.shown).toEqual(["cx-grid-paper"]);
  expect(paper.defaults.rows).toEqual([["Alpha", "2.0", "Disabled"], ["Zulu", "1.0", "Enabled Pilot"]]);
  expect(errors).toEqual([]);
});

test("a waiting grid the copy can't reproduce mounts for print instead", async ({ page }) => {
  const ranked = grid("ranked", { columns: [...columns, { id: "rank", title: "Rank", kind: "number" }].map(column =>
    column.id === "name" ? { ...column, orderData: ["rank"] } : column), rows: rows(2) });
  const sourced = grid("sourced"), plain = grid("plain");
  const sized = grid("sized", { columns: columns.map(column => column.id === "size" ? { ...column, format: { style: "bytes", base: 1024 } } : column) });
  const dated = grid("dated", { columns: [...columns, { id: "due", title: "Due", kind: "datetime", format: "date" }], rows: [{ id: "a", cells: { name: "Alpha", due: "2026-12-20T09:30:00Z" } }] });
  const errors = await open(page, [ranked, sourced, sized, dated, plain].map(view => fragment(view, "manual")).join(""));
  const drawn = await page.evaluate(() => {
    CanopyX.configure("sourced", { source: { query: () => new Promise(() => {}) } });
    const ids = ["ranked", "sourced", "sized", "dated", "plain"], before = ids.map(id => CanopyX.drawPrintCopy(document.getElementById(id)));
    // A page-wide plugin runs on every grid it mounts, so no waiting grid draws a copy without it.
    const dispose = CanopyX.use({ name: "audit" });
    const after = CanopyX.drawPrintCopy(document.getElementById("plain"));
    dispose();
    return [...before, after];
  });
  expect(drawn).toEqual([false, false, false, false, true, false]);
  expect(errors).toEqual([]);
});

for (const [state, arrives] of [["waiting", "late"], ["waiting", "with the page"], ["mounted", "late"]]) test(`a ${state} grid with formats is on its first printout when they arrive ${arrives}`, async ({ page }) => {
  const view = grid("dated", { columns: [columns[0], { id: "due", title: "Due", kind: "datetime", format: "date" }, { id: "seen", title: "Seen", kind: "datetime", format: "readerDateTime" },
    { id: "size", title: "Size", kind: "number", format: { style: "bytes", base: 1024 } }],
    rows: [{ id: "a", cells: { name: "Alpha", due: "2026-12-20T09:30:00Z", seen: "2026-12-20T09:30:00Z", size: 2048 } }] });
  const code = fs.readFileSync(path.join(assets, "canopyx-cell-formats.js"), "utf8");
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const part = arrives === "late" ? "" : `<script data-canopyx-part="cell-formats" src="assets/canopyx-cell-formats.js"></script>`;
  const errors = await open(page, `${part}<div class="spacer"></div>${fragment(view, "visible")}`);
  if (arrives === "late") await page.route("**/canopyx-cell-formats*", async route => { await held; await route.fulfill({ contentType: "text/javascript", body: code }); });
  if (state === "mounted") await page.evaluate(() => { CanopyX.mount(document.getElementById("dated")); });
  await page.emulateMedia({ media: "print" });
  const paper = () => page.locator("#dated .cx-grid-paper tbody tr").first().evaluate(tr => [...tr.children].map(cell => cell.textContent.replace(/\s+/g, " ")));
  await page.evaluate(() => { dispatchEvent(new Event("beforeprint")); });
  const written = await page.evaluate(() => new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date("2026-12-20T09:30:00Z")).replace(/\s+/g, " "));
  // Formats that haven't arrived leave the same plain values as on screen; the copy follows them when they do.
  if (arrives === "late") expect(await paper()).toEqual(["Alpha", "2026-12-20", "2026-12-20 09:30 UTC", "2,048"]);
  release();
  await expect.poll(paper).toEqual(["Alpha", "2026-12-20", written + " UTC", "2 KB"]);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".cx-grid-paper")).toHaveCount(0);
  expect(errors).toEqual([]);
});

// A cell's link loads the formats on first paint, so they can arrive after the host has drawn the copy it wants.
for (const [state, options, kept] of [
  ["mounted", { maxRows: 10 }, rows(10).map(row => row.cells.name)],
  ["waiting", { maxRows: 5 }, rows(5).map(row => row.cells.name)],
  ["waiting", { maxRows: 2, rows: ["Own A", "Own B", "Own C"].map((name, i) => ({ id: "own" + i, cells: { name } })) }, ["Own A", "Own B"]]
]) test(`formats that arrive late keep the ${options.rows ? "rows" : "cap"} a host drew for a ${state} grid`, async ({ page }) => {
  const view = grid("capped", { rows: rows(20).map((row, i) => ({ id: "r" + (100 + i), cells: { ...row.cells, name: { value: row.cells.name, href: "https://example.com/" + row.id } } })) });
  const code = fs.readFileSync(path.join(assets, "canopyx-cell-formats.js"), "utf8");
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const errors = await open(page, fragment(view, "manual"));
  await page.route("**/canopyx-cell-formats*", async route => { await held; await route.fulfill({ contentType: "text/javascript", body: code }); });
  const mount = () => page.evaluate(() => { CanopyX.mount(document.getElementById("capped")); });
  const names = () => page.locator("#capped .cx-grid-paper tbody th").allTextContents();
  if (state === "mounted") {
    await mount();
    await expect(page.locator("#capped [role=rowheader]").first()).toBeVisible();
  }
  await page.evaluate(options => { dispatchEvent(new Event("beforeprint")); CanopyX.drawPrintCopy(document.getElementById("capped"), options); }, options);
  if (state === "waiting") await mount();
  expect(await names()).toEqual(kept);
  release();
  await expect(page.locator("#capped [role=rowheader] a").first()).toBeVisible();
  expect(await names()).toEqual(kept);
  // The next printout is the grid's own again.
  await page.evaluate(() => { dispatchEvent(new Event("afterprint")); dispatchEvent(new Event("beforeprint")); });
  expect(await names()).toHaveLength(20);
  expect(errors).toEqual([]);
});

test("a mounted grid with row data prints every decoded row, not only its first page", async ({ page }) => {
  const compact = Array.from({ length: 300 }, (_, i) => ["r" + String(i).padStart(4, "0"), "Record " + String(i).padStart(4, "0"), i, i % 2 ? "on" : "off"]);
  const view = grid("compact", { rows: undefined, rowData: { version: 1, columns: ["name", "size", "state"], count: 300, ordered: true,
    chunks: [compact.slice(0, 100), compact.slice(100, 200), compact.slice(200)] } });
  const errors = await open(page, fragment(view));
  await expect(page.locator("#compact [role=gridcell]").first()).toBeVisible();
  // The rows decode in slices after the first page shows.
  await expect.poll(async () => (await printed(page, ["compact"])).compact.rows.length).toBe(300);
  const paper = await printed(page, ["compact"]);
  expect(paper.compact.rows[299][0]).toBe("Record 0299");
  expect(paper.compact.note).toBeNull();
  expect(errors).toEqual([]);
});

// Row data as a page carries it: compact rows in chunk scripts inside their element, as JSON or gzip-compressed.
const compactRows = count => Array.from({ length: count }, (_, i) => ["r" + String(i).padStart(4, "0"), "Zażółć " + String(i).padStart(4, "0"), i * 1.5, i % 2 ? "on" : null]);
const rowData = (list, gzip, chunk = 200) => {
  const parts = Array.from({ length: Math.ceil(list.length / chunk) }, (_, i) => JSON.stringify(list.slice(i * chunk, (i + 1) * chunk)));
  return { data: { version: 1, columns: ["name", "size", "state"], count: list.length, ordered: true, ...gzip ? { encoding: "gzip" } : {}, chunks: parts.length },
    scripts: parts.map(part => `<script type="application/x-canopyx-rows">${gzip ? zlib.gzipSync(part, gzip).toString("base64") : part}</script>`).join("") };
};
const withRowData = (view, gzip, mode, list = compactRows(700)) => {
  const { data, scripts } = rowData(list, gzip);
  return fragment({ ...view, rows: undefined, rowData: data }, mode).replace(/<\/div>$/, scripts + "</div>");
};

// The levels and strategies produce every kind of deflate block: stored, with the fixed codes and with codes of its own.
for (const [name, gzip] of [["compact", null], ["compressed", {}], ["stored", { level: 0 }], ["fixed-code", { strategy: zlib.constants.Z_FIXED }], ["run-length", { strategy: zlib.constants.Z_RLE }]])
  test(`a fragment waiting to mount prints its ${name} row data without building the grid`, async ({ page }) => {
    const view = grid("waiting", { query: { sort: [{ column: "name", direction: "desc" }] } });
    const errors = await open(page, `<div class="spacer"></div>${withRowData(view, gzip, "visible")}`);
    const paper = await printed(page, ["waiting"]);
    expect(paper.waiting.mounted).toBe(false);
    expect(paper.waiting.rows.length).toBe(500);
    expect(paper.waiting.rows.slice(0, 2)).toEqual([["Zażółć 0699", "1,048.5", "Enabled"], ["Zażółć 0698", "1,047.0", ""]]);
    expect(paper.waiting.note).toBe("500 of 700 rows");
    // The rows are still there for the grid when it is shown.
    await page.locator("#waiting").scrollIntoViewIfNeeded();
    await expect(page.locator("#waiting [role=gridcell], #waiting [role=rowheader]").first()).toContainText("Zażółć 0699");
    expect(errors).toEqual([]);
  });

test("a waiting grid that has to mount for print brings its row data along", async ({ page }) => {
  // An alternate sort field needs the grid itself. Its rows would still be decoding when the browser prints.
  const view = grid("mounts", { columns: columns.map(column => column.id === "name" ? { ...column, orderData: ["size"] } : column) });
  const errors = await open(page, `<div class="spacer"></div>${withRowData(view, {}, "visible")}<div class="spacer"></div>${fragment({ ...view, id: "objects",
    rows: compactRows(700).map(([id, name, size, state]) => ({ id, cells: { name, size, state } })) }, "visible")}`);
  const drawn = await page.evaluate(async () => {
    dispatchEvent(new Event("beforeprint"));
    // The browser prints once the handlers and their microtasks have run.
    for (let turn = 0; turn < 50; turn++) await null;
    const count = id => document.querySelectorAll("#" + id + " .cx-grid-paper tbody tr").length, result = [count("mounts"), count("objects")];
    dispatchEvent(new Event("afterprint"));
    return result;
  });
  expect(drawn[0]).toBe(drawn[1]);
  await page.locator("#mounts").evaluate(host => host.canopyx.ready);
  expect(await page.locator("#mounts").evaluate(host => host.canopyx.view.rows.length)).toBe(700);
  expect(errors).toEqual([]);
});

test("waiting grids over a shared dataset print its rows before anything has loaded it", async ({ page }) => {
  const { data, scripts } = rowData(compactRows(300), {});
  const document = { protocol: "canopyx/2", type: "dataset", id: "records", kind: "inline", columns: columns.map(({ id, kind }) => ({ id, kind })), rowData: data };
  const view = id => fragment(grid(id, { rows: undefined, source: { kind: "inline", dataset: "records" } }), "visible");
  const errors = await open(page, `<div class="cx-dataset" data-cx-dataset="records" hidden><script type="application/json" class="cx-config">${JSON.stringify(document)}</script>${scripts}</div>` +
    `<div class="spacer"></div>${view("one")}${view("two")}`);
  const paper = await printed(page, ["one", "two"]);
  for (const id of ["one", "two"]) {
    expect(paper[id].mounted).toBe(false);
    expect(paper[id].rows.length).toBe(300);
    expect(paper[id].rows[299][0]).toBe("Zażółć 0299");
  }
  expect(errors).toEqual([]);
});

test("a grid still decoding its row data prints all of it", async ({ page }) => {
  const errors = await open(page, `<div id="late" class="cx-host"></div>`);
  const { data, scripts } = rowData(compactRows(700), {}, 100);
  const result = await page.evaluate(async ({ view, scripts }) => {
    const host = document.getElementById("late");
    host.innerHTML = scripts;
    // Every chunk after the first waits.
    let release; const gate = new Promise(done => { release = done; }), text = Response.prototype.text; let read = 0;
    Response.prototype.text = async function () { if (read++) await gate; return text.call(this); };
    const grid = CanopyX.createDataGrid(host, { view });
    await grid.ready;
    dispatchEvent(new Event("beforeprint"));
    const printed = [grid.view.rows.length, host.querySelectorAll(".cx-grid-paper tbody tr").length, host.querySelector(".cx-grid-papernote")?.textContent];
    dispatchEvent(new Event("afterprint"));
    release();
    return printed;
  }, { view: { ...grid("late", { rows: undefined, pageSize: 100 }), rowData: data }, scripts });
  expect(result[0]).toBeLessThan(700);
  expect(result.slice(1)).toEqual([500, "500 of 700 rows"]);
  expect(errors).toEqual([]);
});

test("damaged row data prints nothing and leaves the error to the grid", async ({ page }) => {
  const list = compactRows(300), whole = withRowData(grid("damaged"), {}, "manual", list);
  await open(page, whole.replace(/(x-canopyx-rows">.{400}).{40}/, "$1" + "A".repeat(40)));
  expect(await page.evaluate(() => CanopyX.drawPrintCopy(document.getElementById("damaged")))).toBe(false);
});

test("compressed row data whose values were altered fails its checksum and prints nothing", async ({ page }) => {
  // A stored block keeps its text readable, so one changed digit still inflates to valid JSON of the same length.
  const whole = withRowData(grid("altered"), { level: 0 }, "manual", compactRows(100));
  const altered = whole.replace(/(x-canopyx-rows">)([^<]*)/, (_, tag, text) => {
    const bytes = Buffer.from(text, "base64"), at = bytes.indexOf('"r0010"') + 2;
    bytes[at] = "9".charCodeAt(0);
    return tag + bytes.toString("base64");
  });
  expect(altered).not.toBe(whole);
  await open(page, altered);
  expect(await page.evaluate(() => CanopyX.drawPrintCopy(document.getElementById("altered")))).toBe(false);
});

for (const decoding of [false, true]) test(`a grid with row data prints in the order of its alternate sort field ${decoding ? "while its rows decode" : "once its rows are decoded"}`, async ({ page }) => {
  const errors = await open(page, `<div id="hooked" class="cx-host"></div>`);
  // The larger the size, the earlier the name: sorting by name through the size reverses the names.
  const list = Array.from({ length: 300 }, (_, i) => ["r" + String(i).padStart(4, "0"), "Item " + String(i).padStart(4, "0"), 300 - i, "on"]);
  const { data, scripts } = rowData(list, {}, 100);
  const view = { ...grid("hooked", { rows: undefined, columns: columns.map(column => column.id === "name" ? { ...column, orderData: ["size"] } : column) }), rowData: data };
  const names = await page.evaluate(async ({ view, scripts, decoding }) => {
    const host = document.getElementById("hooked");
    host.innerHTML = scripts;
    const grid = CanopyX.createDataGrid(host, { view });
    await grid.ready;
    while (grid.view.rows.length < 300) await new Promise(done => setTimeout(done, 5));
    await grid.setQuery({ search: "", sort: [{ column: "name", direction: "asc" }] });
    // As it is between two chunks: some rows decoded, the chunks still in the page.
    if (decoding) { grid.view.rows.length = 100; const all = document.createElement("div"); all.innerHTML = scripts; host.querySelectorAll('script[type="application/x-canopyx-rows"]').forEach((script, i) => { script.textContent = all.children[i].textContent; }); }
    CanopyX.drawPrintCopy(host, { maxRows: 2 });
    return [...host.querySelectorAll(".cx-grid-paper tbody tr")].map(tr => tr.firstChild.textContent);
  }, { view, scripts, decoding });
  expect(names).toEqual(["Item 0299", "Item 0298"]);
  expect(errors).toEqual([]);
});

test("numbers written as text in row data are filtered as numbers on paper", async ({ page }) => {
  const list = [["a", "Large", "20", "on"], ["b", "Small", "5", "on"]], query = { filters: [{ column: "size", operator: "gt", values: [10] }] };
  const { data, scripts } = rowData(list, {});
  const dataset = { protocol: "canopyx/2", type: "dataset", id: "sizes", kind: "inline", columns: columns.map(({ id, kind }) => ({ id, kind })), rowData: data };
  const errors = await open(page, `<div class="cx-dataset" data-cx-dataset="sizes" hidden><script type="application/json" class="cx-config">${JSON.stringify(dataset)}</script>${scripts}</div>` +
    `<div class="spacer"></div>${withRowData(grid("own", { query }), {}, "visible", list)}${fragment(grid("shared", { query, rows: undefined, source: { kind: "inline", dataset: "sizes" } }), "visible")}`);
  const paper = await printed(page, ["own", "shared"]);
  for (const id of ["own", "shared"]) expect(paper[id].rows).toEqual([["Large", "20.0", "Enabled"]]);
  expect(errors).toEqual([]);
});

test("a shared dataset defined after a page printed without it prints the next time", async ({ page }) => {
  const errors = await open(page, fragment(grid("late", { rows: undefined, source: { kind: "inline", dataset: "arriving" } }), "manual"));
  const drawn = await page.evaluate(({ columns, rows }) => {
    const host = document.getElementById("late"), draw = () => {
      dispatchEvent(new Event("beforeprint"));
      const drawn = CanopyX.drawPrintCopy(host), names = [...host.querySelectorAll(".cx-grid-paper tbody tr")].map(tr => tr.firstChild.textContent);
      dispatchEvent(new Event("afterprint"));
      return { drawn, names };
    };
    const before = draw();
    CanopyX.defineDataset({ protocol: "canopyx/2", type: "dataset", id: "arriving", kind: "inline", columns, rows });
    return [before, draw()];
  }, { columns: columns.map(({ id, kind }) => ({ id, kind })), rows: [{ id: "a", cells: { name: "Alpha", size: 1, on: "on" } }] });
  expect(drawn).toEqual([{ drawn: false, names: [] }, { drawn: true, names: ["Alpha"] }]);
  expect(errors).toEqual([]);
});

// A document the grid refuses to open stays off the paper too: mounting it reports what is wrong.
const refusedList = [["a", "Alpha", 20, "on"], ["b", "Beta", 5, "off"]];
const refusedRows = (id, change, view = {}) => {
  const { data, scripts } = rowData(refusedList, {});
  return fragment(grid(id, { rows: undefined, rowData: { ...data, ...change }, ...view }), "visible").replace(/<\/div>$/, scripts + "</div>");
};
const refusedDataset = (id, change) => `<div class="cx-dataset" data-cx-dataset="${id}" hidden><script type="application/json" class="cx-config">` +
  JSON.stringify({ protocol: "canopyx/2", type: "dataset", id, kind: "inline", columns: columns.map(({ id, kind }) => ({ id, kind })), rows: rows(2), ...change }) + "</script></div>" +
  fragment(grid("over-" + id, { rows: undefined, source: { kind: "inline", dataset: id } }), "visible");
const badSort = { filters: [{ column: "state", operator: "eq", values: ["on"] }], sort: [{ column: "state", direction: "asc" }] };
for (const [description, id, body] of [
  ["a query it cannot run over row objects", "query", fragment(grid("query", { query: badSort }), "visible")],
  ["a query it cannot run over row data", "query", refusedRows("query", {}, { query: badSort })],
  ["row data that names a column twice", "twice", refusedRows("twice", { columns: ["name", "name", "state"] })],
  ["row data with an undeclared column", "undeclared", refusedRows("undeclared", { columns: ["name", "size", "other"] })],
  ["row data with more cells than columns", "long", refusedRows("long", { columns: ["name", "size"] })],
  ["row data out of its declared order", "order", refusedRows("order", { ordered: true, chunks: [[["b", "Beta"], ["a", "Alpha"]]] })],
  ["both rows and row data", "both", refusedRows("both", {}, { rows: rows(2) })],
  ["a dataset element that holds another dataset", "over-named", refusedDataset("named", { id: "other" })],
  ["a dataset with both rows and row data", "over-double", refusedDataset("double", { rowData: rowData(refusedList, {}).data })],
  ["a dataset column of another kind", "over-kind", refusedDataset("kind", { columns: columns.map(({ id }) => ({ id, kind: "text" })) })]
]) test("a waiting grid prints no rows for " + description, async ({ page }) => {
  await open(page, `<div class="spacer"></div>${body}`);
  expect((await printed(page, [id]))[id].rows).toEqual([]);
});

test("a dataset replaced while the page prints gives its new rows", async ({ page }) => {
  const errors = await open(page, fragment(grid("swapped", { rows: undefined, source: { kind: "inline", dataset: "swap" } }), "manual"));
  const drawn = await page.evaluate(async columns => {
    const host = document.getElementById("swapped"), names = () => [CanopyX.drawPrintCopy(host), ...[...host.querySelectorAll(".cx-grid-paper tbody tr")].map(tr => tr.firstChild.textContent)];
    const define = name => CanopyX.defineDataset({ protocol: "canopyx/2", type: "dataset", id: "swap", kind: "inline", columns, rows: [{ id: "a", cells: { name, size: 1, state: "on" } }] });
    define("Alpha");
    dispatchEvent(new Event("beforeprint"));
    const before = names();
    await CanopyX.dataset("swap").remove();
    const removed = names();
    define("Beta");
    const after = names();
    dispatchEvent(new Event("afterprint"));
    return [before, removed, after];
  }, columns.map(({ id, kind }) => ({ id, kind })));
  // A refused copy leaves nothing of the earlier one behind.
  expect(drawn).toEqual([[true, "Alpha"], [false], [true, "Beta"]]);
  expect(errors).toEqual([]);
});

test("a grid whose document has no rows prints the rows its host gives", async ({ page }) => {
  const errors = await open(page, fragment(grid("given", { rows: undefined, query: { filters: [{ column: "size", operator: "gt", values: [10] }] } }), "manual"));
  const drawn = await page.evaluate(() => {
    const host = document.getElementById("given"), given = [{ id: "a", cells: { name: "Alpha", size: "20" } }, { id: "b", cells: { name: "Beta", size: 5 } }];
    return [CanopyX.drawPrintCopy(host, { rows: given }), [...host.querySelectorAll(".cx-grid-paper tbody tr")].map(tr => tr.firstChild.textContent), CanopyX.drawPrintCopy(host)];
  });
  expect(drawn).toEqual([true, ["Alpha"], false]);
  expect(errors).toEqual([]);
});

test("a waiting grouped fragment prints its groups' headings, unless its supplied order interleaves them", async ({ page }) => {
  const grouped = (id, extra) => grid(id, { columns: columns.map(column => ({ ...column, sortable: true })), reporting: { groupBy: [{ column: "state", direction: "asc" }] }, ...extra });
  await open(page, '<div class="spacer"></div>' + fragment(grouped("sorted"), "visible") + fragment(grouped("supplied", { rowOrder: "supplied" }), "visible"), "canopyx-reporting");
  const paper = await printed(page, ["sorted", "supplied"]);
  expect([paper.sorted.mounted, paper.supplied.mounted]).toEqual([false, false]);
  expect(paper.sorted.rows.map(row => row[0])).toEqual(["Disabled", "Record 0000", "Record 0002", "Record 0004", "Enabled", "Record 0001", "Record 0003", "Record 0005"]);
  expect(paper.supplied.rows.map(row => row[0])).toEqual([0, 1, 2, 3, 4, 5].map(i => "Record 000" + i));
});
