// A host whose max-height is relative (a percentage, calc()) keeps it as a bound while grids and trees fit their rows:
// the fit writes min(<rows>px, <bound>), so the browser goes on resolving the bound as the container changes, where a
// fixed number of pixels read from "50%" would cap a tall view at 50px.
import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

const NAMES = Array.from({ length: 80 }, (_, index) => "Row " + index);
const VIEWS = {
  grid: { protocol: "canopyx/2", type: "grid", id: "tall", label: "Tall", rowHeight: 34, pageSize: 100, selection: "none", search: false,
    source: { kind: "inline" }, columns: [{ id: "name", title: "Name", kind: "text" }], rows: NAMES.map((name, index) => ({ id: "r" + index, cells: { name } })) },
  tree: { protocol: "canopyx/2", type: "view", id: "tall-tree", label: "Tall tree", columns: [{ id: "name", title: "Name", width: 300 }],
    source: { kind: "inline" }, roots: NAMES.map((name, index) => ({ id: "n" + index, label: name })) }
};

for (const bound of ["initial", "var(--host-bound)"]) {
  test(`a short grid resolves the unbounded authored max-height ${bound} before fitting`, async ({ page }) => {
    const view = { ...VIEWS.grid, rows: VIEWS.grid.rows.slice(0, 1) };
    const html = viewPage(view).replace('<div class="cx-host"',
      `<div class="cx-host" style="--host-bound:none;max-height:${bound}"`);
    await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
    await page.goto("https://canopyx.test/");
    await page.waitForSelector("[data-cx-ready]");
    const host = page.locator(".cx-host");
    await expect.poll(() => host.evaluate(element => element.style.maxHeight)).toMatch(/^\d+px$/);
    expect(await host.evaluate(element => element.offsetHeight)).toBeLessThan(200);
    await expect(page.locator('.cx-row[data-cx-id="r0"]')).toBeVisible();
  });
}

for (const [kind, view] of Object.entries(VIEWS)) {
  test(`a ${kind} host with a percentage max-height keeps it as its bound while fitting its rows`, async ({ page }) => {
    const html = viewPage(view).replace("<div class=\"cx-host\"", "<div id=\"box\" style=\"height:400px\"><div class=\"cx-host\" style=\"max-height:50%\"").replace("</div></body>", "</div></div></body>");
    await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
    await page.goto("https://canopyx.test/");
    await page.waitForSelector("[data-cx-ready]");
    await nextFrames(page); await nextFrames(page);
    const host = page.locator(".cx-host");
    await expect.poll(() => host.evaluate(element => element.offsetHeight)).toBeGreaterThan(190);
    expect(await host.evaluate(element => element.offsetHeight)).toBeLessThanOrEqual(200);
    expect(await host.evaluate(element => element.style.maxHeight)).toMatch(/^min\(\d+px, 50%\)$/);
    await page.locator("#box").evaluate(element => { element.style.height = "600px"; });
    await expect.poll(() => host.evaluate(element => element.offsetHeight)).toBeGreaterThan(290);
    expect(await host.evaluate(element => element.offsetHeight)).toBeLessThanOrEqual(300);
  });
}

test("a variable max-height that starts unbounded still follows later host limits", async ({ page }) => {
  const html = viewPage(VIEWS.grid).replace('<div class="cx-host"',
    '<section id="bounds" style="--host-bound:none"><div class="cx-host" style="max-height:var(--host-bound)"')
    .replace("</div></body>", "</div></section></body>");
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  const host = page.locator(".cx-host");
  await expect.poll(() => host.evaluate(element => element.offsetHeight)).toBeGreaterThan(400);
  const bounds = page.locator("#bounds");
  await bounds.evaluate(element => element.style.setProperty("--host-bound", "320px"));
  await expect.poll(() => host.evaluate(element => element.offsetHeight)).toBeLessThanOrEqual(320);
  await bounds.evaluate(element => element.style.setProperty("--host-bound", "none"));
  await expect.poll(() => host.evaluate(element => element.offsetHeight)).toBeGreaterThan(400);
  await host.evaluate(element => element.style.setProperty("--host-bound", "260px"));
  await expect.poll(() => host.evaluate(element => element.offsetHeight)).toBeLessThanOrEqual(260);
});

for (const width of [1280, 390]) {
  test(`a grid in a host with height: auto shows every row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const view = { ...VIEWS.grid, rows: VIEWS.grid.rows.slice(0, 24) };
    const html = viewPage(view).replace('<div class="cx-host"', '<section><div class="cx-host" style="height:auto"').replace("</div></body>", "</div></section></body>");
    await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
    await page.goto("https://canopyx.test/");
    await page.waitForSelector("[data-cx-ready]");
    const body = page.locator(".cx-grid");
    await expect.poll(() => body.evaluate(element => element.clientHeight >= element.scrollHeight && element.clientHeight > 24 * 34)).toBe(true);
    // A bound set later still wins, and the rows scroll inside it.
    await page.locator(".cx-host").evaluate(element => { element.style.height = "300px"; });
    await expect.poll(() => body.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  });
}

// Long lists in a host with height: auto. The rows a grid draws follow its height, so the height it asks for has a limit.
const named = index => String(index).padStart(5, "0");
const many = count => Array.from({ length: count }, (_, index) => ({ id: "r" + named(index), cells: { name: "Row " + named(index), note: "Note " + index } }));
const LONG = { ...VIEWS.grid, columns: [...VIEWS.grid.columns, { id: "note", title: "Note", kind: "text" }], rows: many(50000) };
const WATCH = `<script>window.heights=[];(function watch(){const host=document.querySelector(".cx-host"),height=host&&Math.round(host.offsetHeight);
  if(height&&height!==heights.at(-1))heights.push(height);requestAnimationFrame(watch)})()</script>`;
async function autoHeight(page, view, script = "") {
  const html = viewPage(view).replace('<div class="cx-host"', '<section><div class="cx-host" style="height:auto"').replace("</div></body>", "</div></section></body>")
    .replace("</head>", () => WATCH + script + "</head>");
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await nextFrames(page); await nextFrames(page);
  return page.locator(".cx-grid");
}
const drawn = page => page.locator(".cx-row").count();
const height = page => page.locator(".cx-host").evaluate(element => element.offsetHeight);
const scroll = (body, top) => body.evaluate((element, top) => { element.scrollTop = top; }, top);

for (const width of [1280, 390]) test(`a long grid with automatic height stops at 50 rows and scrolls inside at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const body = await autoHeight(page, LONG), tall = await height(page);
  expect(await drawn(page)).toBeLessThan(80);
  const last = page.locator('.cx-row[data-cx-id="r00049"]');
  expect(await last.evaluate(row => row.getBoundingClientRect().bottom - row.closest(".cx-grid").getBoundingClientRect().bottom)).toBeLessThanOrEqual(1);
  expect(await body.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  for (const top of [400, 20000, 600000]) { await scroll(body, top); await nextFrames(page); expect(await height(page)).toBe(tall); }
  expect(await drawn(page)).toBeLessThan(80);
});

test("the author changes how many rows an automatic height shows", async ({ page }) => {
  await autoHeight(page, { ...LONG, autoHeightRows: 12 });
  const last = page.locator('.cx-row[data-cx-id="r00011"]');
  expect(Math.abs(await last.evaluate(row => row.getBoundingClientRect().bottom - row.closest(".cx-grid").getBoundingClientRect().bottom))).toBeLessThan(20);
  expect(await drawn(page)).toBeLessThan(40);
});

for (const width of [1280, 390]) test(`the author's limit also holds for a short list at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const body = await autoHeight(page, { ...LONG, rows: many(6), autoHeightRows: 2 });
  const second = page.locator('.cx-row[data-cx-id="r00001"]');
  expect(Math.abs(await second.evaluate(row => row.getBoundingClientRect().bottom - row.closest(".cx-grid").getBoundingClientRect().bottom))).toBeLessThan(20);
  expect(await body.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
});

test("the author's limit leaves a grid without automatic height alone", async ({ page }) => {
  const minimum = async extra => {
    await autoHeight(page, { ...LONG, rows: many(6), autoHeight: false, ...extra });
    return page.locator("[data-canopyx-host]").evaluate(host => host.style.getPropertyValue("--cx-min-h"));
  };
  expect(await minimum({ autoHeightRows: 2 })).toBe(await minimum({}));
});

test("collapsed groups take only their headings and opening one grows the grid to the limit", async ({ page }) => {
  const rows = many(200).map((row, index) => ({ ...row, cells: { ...row.cells, team: index < 100 ? "East" : "West" } }));
  const body = await autoHeight(page, { ...LONG, rows, columns: [{ id: "team", title: "Team", kind: "text", sortable: true }, ...LONG.columns],
    reporting: { groupable: true, groupBy: [{ column: "team", direction: "asc" }] } });
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.setGroupLevelCollapsed(0, true));
  await expect(page.locator(".cx-grid-group")).toHaveCount(2);
  await expect(page.locator(".cx-row:not(.cx-grid-group)")).toHaveCount(0);
  const gap = () => page.locator(".cx-grid-group").last().evaluate(row => row.closest(".cx-grid").getBoundingClientRect().bottom - row.getBoundingClientRect().bottom);
  await expect.poll(gap).toBeLessThan(80);
  const closed = await height(page);
  await page.locator(".cx-grid-group").first().click();
  await page.keyboard.press("Enter");
  await expect.poll(() => height(page)).toBeGreaterThan(closed + 1000);
  expect(await drawn(page)).toBeLessThan(80);
  expect(await body.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
});

test("a paged grid with automatic height shows a whole page up to the limit", async ({ page }) => {
  const body = await autoHeight(page, { ...LONG, presentation: "paged", pageLength: 25 });
  expect(await drawn(page)).toBe(25);
  expect(await body.evaluate(element => element.scrollHeight <= element.clientHeight)).toBe(true);
});

for (const width of [1280, 390]) test(`a server-fed grid with automatic height keeps it while pages load at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const view = { ...LONG, source: { kind: "host" } }; delete view.rows;
  const body = await autoHeight(page, view, `<script>CanopyX.configure("tall",{source:{async query(query){
    await new Promise(resolve=>setTimeout(resolve,60));const limit=query.limit??100;
    return {protocol:"canopyx/2",type:"gridPage",view:"tall",revision:"r1",offset:query.offset,total:50000,matched:50000,
      items:Array.from({length:limit},(_,index)=>{const name=String(query.offset+index).padStart(5,"0");return {id:"r"+name,cells:{name:"Row "+name,note:"Note"}}})};}}});</script>`);
  await expect(page.locator('.cx-row[data-cx-id="r00000"]')).toBeVisible();
  const tall = await height(page);
  expect(await drawn(page)).toBeLessThan(80);
  await page.evaluate(() => { window.heights.length = 0; });
  await scroll(body, 300000);
  await expect(page.locator(".cx-row:not(.cx-status) >> nth=0")).toContainText(/Row 0[5-9]\d{3}/);
  expect(await page.evaluate(() => window.heights.length)).toBeLessThanOrEqual(1);
  expect(await height(page)).toBe(tall);
});
