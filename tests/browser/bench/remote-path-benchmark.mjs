// Opening a search hit of a remote tree, from the answer to the painted and selected row, with and without the search
// answer's "locations". Without them the path loads one page after another, as it did before the runtime read them.
// A local server answers from memory, so the times are the browser's work and the added delay per request.
//
//   node bench/remote-path-benchmark.mjs [--runs 9] [--delays 0,50] [--cpu 1,4] [--out samples.json]
import { chromium } from "@playwright/test";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import { parseArgs } from "node:util";
import { median, viewPage } from "../specs/support.mjs";

const { values } = parseArgs({ options: { runs: { type: "string", default: "9" }, delays: { type: "string", default: "0,50" }, cpu: { type: "string", default: "1,4" }, out: { type: "string" } } });
const numbers = text => text.split(",").map(Number), runs = Number(values.runs);
const SIZE = 100, LEVELS = 14, LONG = 1000;
const view = { protocol: "canopyx/2", type: "view", id: "paths", label: "Paths", pageSize: SIZE, search: { minLength: 2, maxResults: 20 },
  columns: [{ id: "name", title: "Name", width: 400 }, { id: "kind", title: "Type", width: 140 }, { id: "owner", title: "Owner", width: 200 }],
  source: { kind: "remote", children: "/children?ref={ref}&cursor={cursor}", search: "/search?q={query}&limit={limit}" } };

// The middle node of each list opens the next level; "long" is one list of ten pages.
const node = (id, open) => ({ id, label: "Node " + id, kind: "folder", ...(open ? { hasChildren: true } : {}), cells: { kind: "folder", owner: "Team " + id.length % 7 } });
const deepId = level => "d" + ".50".repeat(level);
function children(ref, cursor) {
  const offset = Number(cursor || 0), long = ref === "long", total = long ? LONG : SIZE;
  const items = !ref ? [node("d", true), node("long", true)] :
    Array.from({ length: SIZE }, (_, i) => node(ref + "." + (offset + i), !long && i === 50 && ref.split(".").length < LEVELS - 1));
  return { protocol: "canopyx/2", type: "page", parent: ref || null, offset, total: ref ? total : 2, items, next: ref && offset + SIZE < total ? String(offset + SIZE) : null };
}
const cases = {
  "14 levels deep": { path: Array.from({ length: LEVELS }, (_, level) => deepId(level)), requests: LEVELS - 1 },
  "row 951 of a list": { path: ["long", "long.950"], requests: LONG / SIZE }
};
cases["14 levels deep"].locations = cases["14 levels deep"].path.slice(0, -1).map(id => ({ id }));
cases["row 951 of a list"].locations = [{ id: "long" }, { id: "long.950", cursors: Array.from({ length: 9 }, (_, i) => String((i + 1) * SIZE)) }];

let current, delay = 0, requests = 0;
const page = viewPage(view);
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost"), json = value => setTimeout(() => {
    response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); response.end(JSON.stringify(value)); }, delay);
  if (url.pathname === "/children") { requests++; return json(children(url.searchParams.get("ref"), url.searchParams.get("cursor"))); }
  if (url.pathname === "/search") return json({ protocol: "canopyx/2", type: "search", query: url.searchParams.get("q"), total: 1, truncated: false,
    hits: [{ path: current.path, label: "Hit" }], ...(current.located ? { locations: current.locations } : {}) });
  response.writeHead(url.pathname === "/" ? 200 : 404, { "Content-Type": "text/html" }); response.end(url.pathname === "/" ? page : "");
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port + "/";

const browser = await chromium.launch();
async function measure(cpu) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const tab = await context.newPage(), errors = [];
    tab.on("pageerror", error => errors.push(error.message));
    await tab.goto(base); await tab.waitForSelector(".cx-row[data-cx-id]");
    await tab.evaluate(async () => { window.grid = document.querySelector("[data-canopyx-host]").canopyx; window.hit = (await window.grid.search("hit")).hits[0]; });
    await (await context.newCDPSession(tab)).send("Emulation.setCPUThrottlingRate", { rate: cpu });
    requests = 0;
    const sample = await tab.evaluate(async () => {
      const start = performance.now(), opened = await window.grid.expandPath(window.hit.path);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { ms: performance.now() - start, id: opened?.id, selected: document.querySelector('.cx-row[aria-selected="true"]')?.getAttribute("data-cx-id") };
    });
    const target = current.path.at(-1);
    if (sample.id !== target || sample.selected !== target || requests !== current.requests || errors.length)
      throw new Error("The path did not open as expected: " + JSON.stringify({ ...sample, requests, errors }));
    return sample.ms;
  } finally { await context.close(); }
}

const report = { browser: browser.version(), node: process.version, host: os.cpus()[0].model + ", " + os.cpus().length + " threads", runs, results: [] };
try {
  for (const cpu of numbers(values.cpu)) for (delay of numbers(values.delays)) for (const [name, entry] of Object.entries(cases)) {
    const samples = { before: [], after: [] };
    // One unrecorded pair warms up; the order alternates so that drift in the host's load reaches both sides.
    for (let run = -1; run < runs; run++) for (const side of run % 2 ? ["before", "after"] : ["after", "before"]) {
      current = { ...entry, located: side === "after" };
      const ms = await measure(cpu);
      if (run >= 0) samples[side].push(ms);
    }
    report.results.push({ cpu, delay, name, before: median(samples.before), after: median(samples.after), samples });
  }
} finally { await browser.close(); server.closeAllConnections(); server.close(); }
console.log(`Chromium ${report.browser}, Node ${report.node}, ${report.host}, median of ${runs}\n`);
console.log("| Hit | CPU | Delay | One after another | Located pages |\n| --- | --- | ---: | ---: | ---: |");
for (const { name, cpu, delay, before, after } of report.results) console.log(`| ${name} | ${cpu}x | ${delay} ms | ${before.toFixed(0)} ms | ${after.toFixed(0)} ms |`);
if (values.out) fs.writeFileSync(values.out, JSON.stringify(report, null, 2));
