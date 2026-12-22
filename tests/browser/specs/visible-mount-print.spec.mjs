import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo } from "./support.mjs";

// The browser prints right after beforeprint and the microtasks it queues; it doesn't wait for timers, frames or loads. A
// data-cx-mount="visible" fragment still waiting when the page prints mounts in that handler, so it has to draw its print copy
// as it is built: by then it has missed the event its print handler listens for. The views' parts are already in, as on a
// report whose first views of each kind mounted on load.
const assets = path.join(repo, "CanopyX.Html/Assets");
const rows = Array.from({ length: 6 }, (_, i) => ({ id: "r" + i, cells: { name: "Record " + i } }));
const tree = { type: "view", label: "Folders", source: { kind: "inline" }, rowHeight: 28, pageSize: 100, selection: "single",
  columns: [{ id: "name", title: "Name", kind: "text", width: 180 }], roots: rows.map(({ id, cells }) => ({ id, label: cells.name, cells })) };
const matrix = JSON.parse(fs.readFileSync(path.join(repo, "tests/fixtures/matrix-small.json"), "utf8"));
const events = Array.from({ length: 6 }, (_, i) => ({ id: "e" + i, cells: { title: "Event " + i, starts: "2026-10-1" + i + "T09:00:00Z",
  ends: "2026-10-1" + i + "T11:00:00Z", host: "h" + (i % 2) } }));
const calendar = (view, resources) => ({ type: "grid", label: "Events", source: { kind: "inline" }, rowHeight: 30, pageSize: 100, selection: "single",
  columns: [{ id: "title", title: "Title", kind: "text", rowHeader: true }, { id: "starts", title: "Starts", kind: "datetime" },
    { id: "ends", title: "Ends", kind: "datetime" }, { id: "host", title: "Host", kind: "text" }], rows: events,
  calendar: { start: "starts", end: "ends", title: "title", date: "2026-10-12", view, ...resources && { resource: "host", resources: { label: "Hosts", view: {
    protocol: "canopyx/2", type: "view", id: "hosts", label: "Hosts", rowHeight: 30, selection: "single", source: { kind: "inline" },
    columns: [{ id: "name", title: "Host", width: 150 }], roots: ["h0", "h1"].map(id => ({ id, label: id, cells: { name: id } })) } } } } });
const changes = { type: "changes", label: "Changed files", groupByFolder: false, pageSize: 10, items: Array.from({ length: 12 }, (_, i) => "file-" + i + ".txt").map((name, i) => ({ id: "i" + i, kind: "added", path: name,
  diff: { id: "d" + i, label: name, hunks: [{ before: 1, after: 1, lines: ["+first", "+second"] }] } })) };
const board = { type: "grid", label: "Tasks", source: { kind: "inline" }, rowHeight: 30, pageSize: 200, selection: "single",
  columns: [{ id: "title", title: "Task", kind: "text", rowHeader: true }, { id: "status", title: "Status", kind: "text" }],
  rows: Array.from({ length: 120 }, (_, i) => ({ id: "t" + i, cells: { title: "Task " + i, status: i % 2 ? "doing" : "todo" } })),
  board: { column: "status", lanes: [{ value: "todo", label: "To do" }, { value: "doing", label: "Doing" }] } };

// What each view puts on paper, read the same way from the view mounted on load and from the one mounted for printing.
const cases = [
  ["tree", tree, "canopyx", host => host.querySelectorAll(".cx-outline tbody tr").length],
  ["matrix", matrix, "canopyx-grid", host => host.querySelectorAll(".cx-mx-print tbody tr").length],
  ["calendar month", calendar("month"), "canopyx-grid", host => host.classList.contains("cx-cal-printing") ? host.querySelectorAll("[data-cx-event]").length : 0],
  ["resource timeline", calendar("timeline", true), "canopyx-grid", host => host.querySelectorAll(".cx-tl-print-row").length],
  ["board", board, "canopyx-grid", host => host.querySelectorAll(".cx-board-card").length],
  // The rows are decoded before the board mounts: its own decoding would finish after the page has printed.
  ["board over row data", { ...board, rows: undefined, rowData: { version: 1, columns: ["title", "status"], count: 120,
    chunks: [board.rows.map(row => [row.id, row.cells.title, row.cells.status])] } }, "canopyx-grid", host => host.querySelectorAll(".cx-board-card").length],
  ["change list", changes, "canopyx-grid", host => host.querySelectorAll(".cx-diff-printtable tr").length]
];

const fragment = (id, view, deferred) => `<div id="${id}" class="cx-host" data-canopyx-host${deferred ? ' data-cx-mount="visible"' : ""} data-cx-height="400px">` +
  `<script type="application/json" class="cx-config">${JSON.stringify({ protocol: "canopyx/2", ...view, id }).replace(/</g, "\\u003c")}</script></div>`;

for (const [name, view, entry, paper] of cases) test(`a ${name} mounted for printing draws its print copy before the page prints`, async ({ page, browserName }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(source => {
    const read = new Function("host", "return (" + source + ")(host)");
    window.readPaper = () => ({ shown: read(document.getElementById("shown")), waiting: read(document.getElementById("waiting")) });
    // Chromium's PDF output fires afterprint once the page is on paper: read it before the views put their screen layout back.
    addEventListener("afterprint", () => { window.printed ||= window.readPaper(); });
  }, paper.toString());
  await page.route("http://canopyx.test/assets/**", route => {
    const file = path.join(assets, path.basename(new URL(route.request().url()).pathname));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(file) });
  });
  await page.route("http://canopyx.test/page", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><title>Print</title><link rel="stylesheet" href="assets/${entry}.css"><script src="assets/${entry}.js"></script></head>
    <body class="cx-page" style="margin:0">${fragment("shown", view)}<div style="height:4000px"></div>${fragment("waiting", view, true)}</body></html>` }));
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("http://canopyx.test/page");
  await page.locator("#shown").evaluate(host => host.canopyx.ready);
  await expect(page.locator("#waiting")).not.toHaveAttribute("data-canopyx-mounted");
  let printed;
  if (browserName === "chromium") {
    await page.pdf();
    printed = await page.evaluate(() => window.printed);
  } else {
    // Other engines print only through a dialog. The browser's own event lets queued microtasks run after each listener; a
    // dispatched one runs them all at the end. A message posted first is the first task after it.
    await page.emulateMedia({ media: "print" });
    printed = await page.evaluate(() => new Promise(resolve => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { resolve(window.readPaper()); dispatchEvent(new Event("afterprint")); };
      channel.port2.postMessage(null);
      dispatchEvent(new Event("beforeprint"));
    }));
    await page.emulateMedia({ media: "screen" });
  }
  expect(printed.shown).toBeGreaterThan(0);
  expect(printed).toEqual({ shown: printed.shown, waiting: printed.shown });
  expect(errors).toEqual([]);
});

test("a tree a host mounts from a print handler added before the runtime draws its outline", async ({ page, browserName }) => {
  const tree = { protocol: "canopyx/2", id: "late", ...cases[0][1] }, runtime = path.join(assets, "canopyx.js");
  await page.route("http://canopyx.test/page", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><title>Print</title><script>addEventListener("beforeprint", () => { CanopyX.mount(document.getElementById("late")); window.rows = document.querySelectorAll("#late .cx-outline tbody tr").length; });</script>
    <script>${fs.readFileSync(runtime, "utf8")}</script></head><body><div id="late" class="cx-host" data-canopyx-host data-cx-mount="manual">` +
    `<script type="application/json" class="cx-config">${JSON.stringify(tree)}</script></div></body></html>` }));
  await page.goto("http://canopyx.test/page");
  if (browserName === "chromium") await page.pdf();
  else await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  expect(await page.evaluate(() => window.rows)).toBe(tree.roots.length);
});
