import { test, expect } from "@playwright/test";
import { startDirectorySample } from "./fleet-sample.mjs";

// End to end against the directory sample: the hosted tree endpoints of CanopyX.AspNetCore over SQLite.
// The solution build produces the sample; set CANOPYX_TREE_SAMPLE to its DirectoryTree.dll to use another build.
let base, stop;

test.describe.configure({ mode: "default", timeout: 60000 });
test.beforeAll(async () => { ({ base, stop } = await startDirectorySample({ nodes: 20000, prefix: "canopyx-tree-e2e-" })); });
test.afterAll(async () => { await stop?.(); });

const row = (page, name) => page.locator(".cx-row[data-cx-id]").filter({ hasText: name });

async function open(page) {
  const requests = [];
  page.on("request", request => { const url = new URL(request.url()); if (url.pathname.startsWith("/api/directory/"))
    requests.push({ route: url.pathname.slice(15), ...Object.fromEntries(url.searchParams) }); });
  await page.goto(base + "/");
  await page.waitForSelector("[data-cx-ready]");
  await expect(row(page, "Former accounts")).toBeVisible();
  return requests;
}
/** Holds children requests until released or for 1.5 s, so requests that wait for one another show as one. */
async function hold(page) {
  let release;
  const released = new Promise(resolve => { release = resolve; });
  await page.route("**/api/directory/children*", async route => {
    await Promise.race([released, new Promise(resolve => setTimeout(resolve, 1500))]);
    await route.continue();
  });
  return release;
}
const search = (page, text) => page.evaluate(text => document.querySelector("[data-canopyx-host]").canopyx.search(text), text);
const openPath = (page, path) => page.evaluate(path => { window.opening = document.querySelector("[data-canopyx-host]").canopyx.expandPath(path).then(node => node?.label); }, path);

test("reads a long list one page at a time", async ({ page }) => {
  const requests = await open(page);
  expect(requests).toHaveLength(1);
  await row(page, "Former accounts").locator(".cx-exp").click();
  await expect(row(page, "former.000000")).toBeVisible();
  const list = requests.filter(request => request.ref);
  expect(list).toHaveLength(1);
  expect(list[0].cursor).toBe("");
  await expect(row(page, "former.000000")).toHaveAttribute("aria-setsize", "1000");
  await page.getByRole("treegrid").evaluate(grid => { grid.scrollTop = grid.scrollHeight; });
  await page.locator('.cx-row[data-cx-status="more"]').click();
  await expect(row(page, "former.000100")).toBeVisible();
  expect(requests.filter(request => request.ref).map(request => request.cursor.split(".")[0])).toEqual(["", "100"]);
  expect(requests.every(request => request.route === "children" && (!request.revision || request.revision === "1"))).toBe(true);
});

test("opens a deep search hit with every page of its path requested at once", async ({ page }) => {
  const requests = await open(page);
  const answer = await search(page, "launch check");
  expect(answer.hits[0].path).toHaveLength(14);
  requests.length = 0;
  const release = await hold(page);
  await openPath(page, answer.hits[0].path);
  await expect.poll(() => requests.map(request => request.ref).sort(), { timeout: 1400 }).toEqual(answer.hits[0].path.slice(0, -1).sort());
  release();
  expect(await page.evaluate(() => window.opening)).toBe("Launch checklist");
  await expect(row(page, "Launch checklist")).toHaveAttribute("aria-selected", "true");
  expect(requests).toHaveLength(13);
});

test("opens a hit far down a long list without paging through it in turn", async ({ page }) => {
  const requests = await open(page);
  const answer = await search(page, "former.000950");
  requests.length = 0;
  const release = await hold(page);
  await openPath(page, answer.hits[0].path);
  await expect.poll(() => requests.length, { timeout: 1400 }).toBe(10);
  release();
  expect(await page.evaluate(() => window.opening)).toBe("former.000950");
  await expect(row(page, "former.000950")).toBeVisible();
  expect(requests).toHaveLength(10);
  expect(new Set(requests.map(request => request.cursor)).size).toBe(10);
});

test("types a search and opens the hit from the keyboard", async ({ page }) => {
  await open(page);
  await page.locator("input[type=search]").fill("LAUNCH");
  await expect(page.getByRole("option", { name: /Launch checklist/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(row(page, "Launch checklist")).toHaveAttribute("aria-selected", "true");
});

test("sorts and filters the whole tree on the server", async ({ page }) => {
  const requests = await open(page);
  // The grid's rows, not the painted ones: the first paint may not reach the last of them yet.
  const names = () => page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.visibleRows().map(row => row.node.label));
  const natural = await names();
  expect(natural).toHaveLength(14);
  const header = page.getByRole("columnheader", { name: "Name", exact: true });
  await header.getByRole("button").first().click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await header.getByRole("button").first().click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect.poll(names).toEqual([...natural].reverse());
  await page.getByRole("checkbox", { name: "Disabled only" }).check();
  await expect(row(page, "Projects")).toHaveCount(0);
  await expect(row(page, "Former accounts")).toBeVisible();
  expect(JSON.parse(requests.at(-1).viewQuery)).toEqual({ version: 1, sort: { column: "name", direction: "desc" }, filters: ["disabled"] });
  expect((await search(page, "launch")).hits).toEqual([]);
  // A position belongs to its order: the path of a hit opens under the new one as well.
  const answer = await search(page, "former.000010");
  await openPath(page, answer.hits[0].path);
  expect(await page.evaluate(() => window.opening)).toBe("former.000010");
});

test("shows changed data after Retry and keeps the keyboard in the tree", async ({ page }) => {
  await open(page);
  const id = await row(page, "Projects").getAttribute("data-cx-id");
  const renamed = await page.request.post(`${base}/api/demo/rename/${id}?label=Plans`, { headers: { "X-Directory-Demo": "1" } });
  expect(renamed.status()).toBe(204);
  try {
    await row(page, "Asia").locator(".cx-exp").click();
    const failed = page.locator('.cx-row[data-cx-status="error"]');
    await expect(failed).toBeVisible();
    await expect(row(page, "Projects")).toBeVisible();
    await row(page, "Asia").click();
    await page.keyboard.press("ArrowDown");
    await expect(failed).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row(page, "Asia site 01")).toBeVisible();
    await expect(failed).toHaveCount(0);
    expect(await page.evaluate(() => !!document.activeElement.closest(".cx-row"))).toBe(true);
    const labels = await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.visibleRows().map(row => row.node?.label));
    expect(labels).toContain("Plans");
    expect(labels).not.toContain("Projects");
  } finally {
    await page.request.post(`${base}/api/demo/rename/${id}?label=Projects`, { headers: { "X-Directory-Demo": "1" } });
  }
});
