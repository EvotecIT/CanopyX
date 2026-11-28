// Scroll benchmark for the CanopyX runtime. Scrolls a large expanded tree from top to bottom with mouse-wheel input
// while an animation-frame loop records frame times, optionally under Chrome DevTools CPU throttling.
//
//   node bench/scroll-benchmark.mjs [--runs 5] [--cpu 1,4] [--rows 5000] [--runtime path/to/canopyx.js]
//                                   [--style path/to/canopyx.css] [--channel msedge] [--label name] [--out file.json]
//                                   [--pause-every 6 --pause-ms 700] [--host-columns status,changes,links,finding]
//                                   [--host-api renderers|renderCell] [--host-share 0.2]
//                                   [--view tree|grid] [--profile-dir path] (diagnostic runs; do not compare their timings)
//                                   [--row-height fixed|auto] [--steps 300] (bounded scroll window for large grids)
//                                   [--responsive drawer|inline] [--expand 3] [--viewport 390x844] [--parts detail-rows]
//
// Method (same as the D21 spike): a fresh browser per run, viewport 1680 x 950, 500 px wheel steps 16 ms apart, each
// step awaited. Frames over 50 ms and 33 ms, the 95th percentile and the maximum frame time come from a
// requestAnimationFrame loop. After each scroll event, one sample per frame checks three viewport points for a row;
// a point with no row under it counts as a blank sample (a main-thread check: it cannot see compositor checkerboarding).
// Because each wheel step is awaited, a faster runtime finishes sooner and records fewer frames, so the report also
// gives janky frames per 100 wheel steps, which covers the same scroll distance for every runtime.
// With --pause-every, the wheel stops for --pause-ms after every N steps, so work deferred to scroll pauses (the DOM
// order restore) is measured too.
// With --host-columns, a host draws those columns itself through the runtime's renderers option, which is what a
// report with its own chips does; --host-api renderCell uses the single callback of runtimes before renderers, to
// measure such a runtime (pass it with --runtime). --host-share 0.2 has the host draw a fifth of the rows and return
// false for the others, as a report that draws chips only for some rows does.
// With --responsive, the grid is a responsive report (pass the reporting runtime and stylesheet, and the lazy parts it
// loads with --parts, from beside the runtime); drawer is today's "+N", inline adds reporting.responsiveDetails "inline".
// --expand N then opens N child rows spread over the scrolled window before measuring, and the fixture check counts them.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pageHtml, scrollView, scrollGridView } from "./fixture.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf("--" + name);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback;
};
const runs = Number(option("runs", "5"));
const cpus = option("cpu", "1,4").split(",").map(Number);
const rows = Number(option("rows", "5000"));
const viewKind = option("view", "tree");
if (!["tree", "grid"].includes(viewKind)) throw new Error("--view must be tree or grid.");
const rowHeight = option("row-height", "fixed"), stepLimit = Number(option("steps", "0"));
if (!["fixed", "auto"].includes(rowHeight) || rowHeight === "auto" && viewKind !== "grid" || !Number.isInteger(stepLimit) || stepLimit < 0)
  throw new Error("--row-height is fixed or auto (grid only); --steps is a non-negative integer.");
const runtime = path.resolve(option("runtime", path.join(repo, "CanopyX.Html/Assets/canopyx.js")));
const stylesheet = path.resolve(option("style", path.join(repo, "CanopyX.Html/Assets/canopyx.css")));
const channel = option("channel", process.env.CANOPYX_BROWSER_CHANNEL || undefined);
const label = option("label", "current");
const profileDir = option("profile-dir", null);
const pauseEvery = Number(option("pause-every", "0"));
const pauseMs = Number(option("pause-ms", "700"));
const hostColumns = option("host-columns", "");
const host = hostColumns ? { columns: hostColumns.split(","), api: option("host-api", "renderers"), share: Number(option("host-share", "1")) } : null;
if (host && host.api !== "renderers" && host.api !== "renderCell") throw new Error("--host-api is renderers or renderCell.");
if (host && !(host.share >= 0 && host.share <= 1)) throw new Error("--host-share is a number from 0 to 1.");
const responsive = option("responsive", null), expandCount = Number(option("expand", "0"));
if (responsive && (!["drawer", "inline"].includes(responsive) || viewKind !== "grid")) throw new Error("--responsive is drawer or inline, with --view grid.");
if (!Number.isInteger(expandCount) || expandCount < 0 || expandCount && responsive !== "inline") throw new Error("--expand needs --responsive inline.");
const [viewportWidth, viewportHeight] = option("viewport", "1680x950").split("x").map(Number);
const partNames = option("parts", "").split(",").filter(Boolean);
const outDir = path.join(here, "..", "bench-results");
const out = path.resolve(option("out", path.join(outDir, "scroll-" + label + ".json")));
const viewport = { width: viewportWidth, height: viewportHeight };
const deviceScaleFactor = 1;
const sha256 = (content) => createHash("sha256").update(content).digest("hex");

function median(values) {
  const sorted = values.filter((v) => typeof v === "number").sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
}

// Child rows spread over the first part of the scrolled window: a record near the top after scrolling to each ordinal.
async function expandChildRows(page) {
  const reach = stepLimit ? Math.min(rows, Math.floor(stepLimit * 500 / 60)) : rows;
  for (let k = 0; k < expandCount; k++) {
    await page.locator("[data-cx-ready]").evaluate(async (host, ordinal) => {
      await host.canopyx.scrollToRow(ordinal);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const open = host.canopyx.getExpandedDetails();
      const record = [...host.querySelectorAll(".cx-row[data-cx-id]")].find((row) => row.querySelector(".cx-hidden-fields") && !open.includes(row.dataset.cxId));
      await host.canopyx.expandDetail(record.dataset.cxId);
    }, Math.floor((k + 0.5) * reach / expandCount));
  }
  await page.locator(".cx-grid").evaluate((grid) => { grid.scrollTop = 0; });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  if (await page.locator("[data-cx-ready]").evaluate((host) => host.canopyx.getExpandedDetails().length) !== expandCount)
    throw new Error("Scroll benchmark did not open its child rows.");
}

async function scrollOnce(pageUrl, cpu, run) {
  const browser = await chromium.launch({ channel: channel, headless: true });
  try {
    const context = await browser.newContext({ viewport: viewport, deviceScaleFactor: deviceScaleFactor });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const cdp = await context.newCDPSession(page);
    if (cpu > 1) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    }
    await page.goto(pageUrl);
    await page.waitForSelector("[data-cx-ready]", { timeout: 120000 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (expandCount) await expandChildRows(page);
    const expandedRows = await page.locator(".cx-grid").getAttribute("aria-rowcount");
    if (Number(expandedRows) - 1 !== 5 * (Math.ceil(rows / 5) + (viewKind === "tree" ? 1 : 0)) + expandCount) {
      throw new Error("Scroll benchmark did not render the expected expanded fixture");
    }
    const canScroll = await page.locator(".cx-grid").evaluate(grid => grid.scrollHeight > grid.clientHeight + 2);
    if (!canScroll) throw new Error("Scroll benchmark fixture does not overflow the grid; increase --rows.");
    await page.evaluate(() => {
      const grid = document.querySelector(".cx-grid");
      grid.scrollTop = 0;
      window.__frames = [];
      window.__long = [];
      window.__blank = 0;
      window.__samples = 0;
      window.__rec = false;
      const box = grid.getBoundingClientRect();
      const probes = [0.3, 0.6, 0.9].map((y) => [box.left + 80, box.top + box.height * y]);
      let pending = false;
      // Registered after the runtime's own scroll listener, so the sample runs after the runtime rendered.
      grid.addEventListener("scroll", () => {
        if (pending || !window.__rec) {
          return;
        }
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          window.__samples++;
          if (probes.some(([x, y]) => { const hit = document.elementFromPoint(x, y); return !(hit && hit.closest(".cx-row")); })) {
            window.__blank++;
          }
        });
      }, { passive: true });
      let last = performance.now();
      const frame = (ts) => {
        window.__frames.push(ts - last);
        last = ts;
        if (window.__rec) {
          requestAnimationFrame(frame);
        }
      };
      window.__beginCapture = () => {
        const startedAt = last = performance.now();
        window.__rec = true;
        requestAnimationFrame(frame);
        try {
        window.__observer = new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.startTime >= startedAt) window.__long.push(e.duration); });
        window.__observer.observe({ type: "longtask" });
      } catch (e) {
          // Long task timing is not available everywhere.
        }
        return startedAt;
      };
    });
    const box = await page.locator(".cx-grid").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const started = Date.now();
    const startedAt = await page.evaluate(() => window.__beginCapture());
    if (profileDir) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.start");
    }
    let steps = 0;
    for (;;) {
      await page.mouse.wheel(0, 500);
      await page.waitForTimeout(16);
      steps++;
      if (pauseEvery > 0 && steps % pauseEvery === 0) {
        await page.waitForTimeout(pauseMs);
      }
      const done = await page.evaluate(() => { const g = document.querySelector(".cx-grid"); return g.scrollTop + g.clientHeight >= g.scrollHeight - 2; });
      if (done || stepLimit && steps >= stepLimit) {
        break;
      }
      if (Date.now() - started > 180000) {
        throw new Error("Scroll benchmark timed out before reaching the bottom");
      }
    }
    // Include deferred work from either runtime under comparison, then the frames that paint it.
    await page.waitForTimeout(300);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await page.evaluate(({ wheelSteps, startedAt }) => {
      window.__rec = false;
      if (window.__observer) {
        for (const e of window.__observer.takeRecords()) if (e.startTime >= startedAt) window.__long.push(e.duration);
        window.__observer.disconnect();
      }
      const frames = window.__frames;
      const sorted = frames.slice().sort((a, b) => a - b);
      return {
        rowsInList: document.querySelector(".cx-grid").getAttribute("aria-rowcount") - 1,
        frames: frames.length,
        over50: frames.filter((f) => f > 50).length,
        over33: frames.filter((f) => f > 33.4).length,
        frameMedianMs: sorted[Math.floor(sorted.length * 0.5)] || null,
        frameP10Ms: sorted[Math.floor(sorted.length * 0.1)] || null,
        p95: sorted[Math.floor(sorted.length * 0.95)] || null,
        max: sorted[sorted.length - 1] || null,
        blank: window.__blank,
        samples: window.__samples,
        longTasks: window.__long.length,
        durationMs: performance.now() - startedAt,
        wheelSteps: wheelSteps
      };
    }, { wheelSteps: steps, startedAt: startedAt });
    if (profileDir) {
      const { profile } = await cdp.send("Profiler.stop");
      fs.mkdirSync(profileDir, { recursive: true });
      fs.writeFileSync(path.join(profileDir, "scroll-cpu" + cpu + "-run" + (run + 1) + ".cpuprofile"), JSON.stringify(profile));
    }
    if (errors.length) {
      throw new Error("Scroll benchmark encountered page errors: " + errors.join("; "));
    }
    result.errors = errors;
    result.browserVersion = browser.version();
    return result;
  } finally {
    await browser.close();
  }
}

fs.mkdirSync(path.dirname(out), { recursive: true });
const pageFile = path.join(path.dirname(out), "scroll-" + label + ".html");
// Lazy parts are read from beside the runtime and inlined after it, as a single-file page carries them.
const besideRuntime = (name, extension) => path.join(path.dirname(runtime), "canopyx-" + name + extension);
const runtimeBytes = Buffer.concat([fs.readFileSync(runtime), ...partNames.map((name) => Buffer.from("\n" + fs.readFileSync(besideRuntime(name, ".js"), "utf8")))]);
const stylesheetBytes = Buffer.concat([fs.readFileSync(stylesheet), ...partNames.filter((name) => fs.existsSync(besideRuntime(name, ".css"))).map((name) => Buffer.from("\n" + fs.readFileSync(besideRuntime(name, ".css"), "utf8")))]);
const fixtureView = viewKind === "grid" ? scrollGridView : scrollView;
const definition = fixtureView(5, Math.ceil(rows / 5));
if (rowHeight === "auto") {
  definition.rowHeight = "auto";
  definition.columns.find(column => column.id === "finding").wrap = true;
  definition.rows.forEach((row, index) => { row.cells.finding = "A measured observation with wrapped text. ".repeat(index % 6 + 1); });
}
if (responsive) {
  definition.reporting = { responsive: true, ...(responsive === "inline" ? { responsiveDetails: "inline" } : {}) };
  definition.columns[0].alwaysVisible = true;
}
const pageSource = pageHtml(runtimeBytes.toString("utf8"), stylesheetBytes.toString("utf8"), definition, host);
fs.writeFileSync(pageFile, pageSource);
const pageUrl = pathToFileURL(pageFile).href;
const report = {
  label: label, host: host, view: viewKind, rowHeight, stepLimit, responsive, expand: expandCount, parts: partNames, pauseEvery: pauseEvery, pauseMs: pauseEvery ? pauseMs : 0,
  runtime: runtime, stylesheet: stylesheet, channel: channel || "chromium", at: new Date().toISOString(),
  assets: { runtimeSha256: sha256(runtimeBytes), stylesheetSha256: sha256(stylesheetBytes) },
  fixture: { path: pageFile, sha256: sha256(pageSource), viewport: viewport, deviceScaleFactor: deviceScaleFactor, requestedRows: rows },
  nodeVersion: process.version,
  machine: { cpu: os.cpus()[0].model.trim(), logicalCores: os.cpus().length, memoryGB: Math.round(os.totalmem() / 1073741824), os: os.type() + " " + os.release() },
  results: {}
};
for (const cpu of cpus) {
  const all = [];
  for (let run = 0; run < runs; run++) {
    const result = await scrollOnce(pageUrl, cpu, run);
    all.push(result);
    process.stdout.write(label + " cpu" + cpu + " run " + (run + 1) + ": frames " + result.frames + ", over 50 ms " + result.over50 + ", over 33 ms " + result.over33 + ", p95 " + (result.p95 || 0).toFixed(1) + " ms, blank " + result.blank + "/" + result.samples + (result.errors.length ? ", errors " + result.errors.join("; ") : "") + "\n");
  }
  report.results["cpu" + cpu] = {
    runs: all,
    median: {
      frames: median(all.map((r) => r.frames)),
      over50: median(all.map((r) => r.over50)),
      over33: median(all.map((r) => r.over33)),
      over50Per100Steps: median(all.map((r) => (100 * r.over50) / r.wheelSteps)),
      over33Per100Steps: median(all.map((r) => (100 * r.over33) / r.wheelSteps)),
      over50Share: median(all.map((r) => r.over50 / r.frames)),
      frameMedianMs: median(all.map((r) => r.frameMedianMs)),
      frameP10Ms: median(all.map((r) => r.frameP10Ms)),
      p95: median(all.map((r) => r.p95)),
      max: median(all.map((r) => r.max)),
      blank: median(all.map((r) => r.blank)),
      samples: median(all.map((r) => r.samples)),
      longTasks: median(all.map((r) => r.longTasks)),
      durationMs: median(all.map((r) => r.durationMs))
    }
  };
}
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log("\n| CPU | Scroll time (ms) | Frames | Over 50 ms | Over 50 ms per 100 steps | Share over 50 ms | Over 33 ms | Over 33 ms per 100 steps | p95 (ms) | Max (ms) | Blank samples |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const cpu of cpus) {
  const m = report.results["cpu" + cpu].median;
  console.log("| " + cpu + "x | " + Math.round(m.durationMs) + " | " + m.frames + " | " + m.over50 + " | " + m.over50Per100Steps.toFixed(1) + " | " + (m.over50Share * 100).toFixed(1) + "% | " + m.over33 + " | " + m.over33Per100Steps.toFixed(1) + " | " + m.p95.toFixed(1) + " | " + m.max.toFixed(1) + " | " + m.blank + " of " + m.samples + " |");
}
console.log("\nWritten " + out);
