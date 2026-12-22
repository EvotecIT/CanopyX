// The pages a remote source reads ahead for a search hit, from the "locations" of the search document. See "Search" in
// docs/data-protocol.md. The end-to-end cases are in tree-dotnet.spec.mjs.
import { expect, test } from "@playwright/test";
import { viewPage } from "./support.mjs";

const view = { protocol: "canopyx/2", type: "view", id: "remote-paths", label: "Paths", columns: [{ id: "name", title: "Name", width: 400 }], search: { minLength: 2, maxResults: 20 },
  source: { kind: "remote", children: "/api/children?ref={ref}&cursor={cursor}", search: "/api/search?q={query}&limit={limit}" } };
const list = (parent, items, next = null, offset = 0) => ({ protocol: "canopyx/2", type: "page", parent, offset, items, next });
const node = (id, ref) => ({ id, label: id, hasChildren: !id.endsWith("x"), ...(ref ? { ref } : {}) });
const pages = {
  "|": list(null, [node("a", "list a")]),
  "list a|": list("a", [node("a/0")], "c1"),
  "list a|c1": list("a", [node("a/1")], "c2", 1),
  "list a|c2": list("a", [node("a/2")], null, 2),
  "a/2|": list("a/2", [node("a/2/x")])
};
const hits = [{ path: ["a", "a/2", "a/2/x"], label: "x" }];

/** Serves the pages; fail holds the keys that answer 500 once. Requests are recorded as "ref|cursor". */
async function serve(page, locations, fail = []) {
  const requested = [], broken = new Set(fail);
  await page.route("https://paths.test/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: viewPage(view) });
    if (url.pathname === "/api/search") return route.fulfill({ json: { protocol: "canopyx/2", type: "search", query: "xx", total: 1, truncated: false, hits, ...(locations ? { locations } : {}) } });
    const key = url.searchParams.get("ref") + "|" + url.searchParams.get("cursor");
    requested.push(key);
    if (broken.delete(key)) return route.fulfill({ status: 500, body: "" });
    return route.fulfill({ json: pages[key] });
  });
  await page.goto("https://paths.test/");
  await page.waitForSelector("[data-cx-ready]");
  requested.length = 0;
  return requested;
}
const openHit = page => page.evaluate(async () => {
  const grid = document.querySelector("[data-canopyx-host]").canopyx;
  return (await grid.expandPath((await grid.search("xx")).hits[0].path))?.id;
});
const locations = [{ id: "a", ref: "list a" }, { id: "a/2", cursors: ["c1", "c2"] }];

test("reads every located page once", async ({ page }) => {
  const requested = await serve(page, locations);
  expect(await openHit(page)).toBe("a/2/x");
  expect([...requested].sort()).toEqual(["a/2|", "list a|", "list a|c1", "list a|c2"]);
});

test("opens the same path without locations, one page after another", async ({ page }) => {
  const requested = await serve(page, null);
  expect(await openHit(page)).toBe("a/2/x");
  expect(requested).toEqual(["list a|", "list a|c1", "list a|c2", "a/2|"]);
});

test("follows continuations past the located ones", async ({ page }) => {
  const requested = await serve(page, [locations[0], { id: "a/2", cursors: ["c1"] }]);
  expect(await openHit(page)).toBe("a/2/x");
  expect(requested).toHaveLength(4);
});

for (const [name, cursors, expected] of [["from where it continues", ["c1", "c2"], ["a/2|", "list a|c2"]], ["by paging when its continuation is not located", ["c1"], ["a/2|", "list a|c2"]]])
  test("a list loaded in part is read " + name, async ({ page }) => {
    const requested = await serve(page, [locations[0], { id: "a/2", cursors }]);
    await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.expandPath(["a", "a/1"]));
    expect(requested).toEqual(["list a|", "list a|c1"]);
    requested.length = 0;
    expect(await openHit(page)).toBe("a/2/x");
    expect([...requested].sort()).toEqual(expected);
  });

test("a page that fails while reading ahead is read again", async ({ page }) => {
  const requested = await serve(page, locations, ["list a|c1"]);
  expect(await openHit(page)).toBe("a/2/x");
  expect(requested.filter(key => key === "list a|c1")).toHaveLength(2);
  expect(requested).toHaveLength(5);
});

test("pages read ahead do not outlive their navigation", async ({ page }) => {
  // The last location names a page the path does not need.
  const requested = await serve(page, [...locations, { id: "a/2/x", cursors: ["gone"] }]);
  pages["a/2|gone"] = list("a/2", [], null, 1);
  expect(await openHit(page)).toBe("a/2/x");
  requested.length = 0;
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.reload("a"));
  expect(requested).toContain("list a|");
});
