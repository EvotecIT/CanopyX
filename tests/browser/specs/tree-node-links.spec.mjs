// Tree node links: a node's href links its label in the tree column, and a tree column honours the link presenter. Only
// http(s), relative and fragment addresses become links. The row keeps its role and keys: Enter follows the tree-column
// link (a #fragment changes the hash, so a host's in-page panel opens), and the arrow keys still open and close the row.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { viewPage } from "./support.mjs";

const view = { protocol: "canopyx/2", type: "view", id: "directory", label: "Directory", rowHeight: 28, pageSize: 100, selection: "single",
  columns: [{ id: "name", title: "Name", width: 220, kind: "text" },
    { id: "owner", title: "Owner", width: 160, kind: "text", presenter: { kind: "link", hrefColumn: "url" } },
    { id: "url", title: "Address", width: 200, kind: "text" }],
  source: { kind: "inline" },
  roots: [
    { id: "sales", label: "Sales", href: "#ou-sales", hasChildren: true, children: [
      { id: "emea", label: "EMEA", href: "#ou-emea", cells: { owner: "Ann", url: "#person-ann" } },
      { id: "unsafe", label: "Unsafe", href: "ou.html", cells: { owner: "Bob", url: "javascript:alert(1)" } }] },
    { id: "external", label: "External", href: "https://example.test/ou", newWindow: true },
    { id: "plain", label: "Plain" }] };

async function open(page, document = view, { base, script } = {}) {
  let html = viewPage(document).replace("</body>", '<div id="ou-sales">Sales panel</div></body>');
  if (base) html = html.replace("<head>", () => '<head><base href="' + base + '">');
  if (script) html = html.replace("</head>", () => "<script>" + script + "</script></head>");
  await page.route("https://canopyx.test/", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
}

const row = (page, id) => page.locator('.cx-row[data-cx-id="' + id + '"]');
const hash = (page) => page.evaluate(() => location.hash);

test("A node link wraps the label, and only safe link presenter values become links", async ({ page }) => {
  await open(page, view, { script: "CanopyX.configure('directory', { renderers: { name: () => false } });" });
  const sales = row(page, "sales").locator("a.cx-node-link");
  await expect(sales).toHaveAttribute("href", "#ou-sales");
  await expect(sales).toHaveAttribute("tabindex", "-1");
  await expect(sales).toHaveText("Sales");
  await expect(row(page, "sales")).toHaveAttribute("role", "row");
  await expect(row(page, "external").locator("a.cx-node-link")).toHaveAttribute("target", "_blank");
  await expect(row(page, "external").locator("a.cx-node-link")).toHaveAttribute("rel", "noopener noreferrer");
  await expect(row(page, "plain").locator("a")).toHaveCount(0);

  await cell(page, "plain", 3).click();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(row(page, "emea").locator("a.cx-node-link").nth(1)).toHaveAttribute("href", "#person-ann");
  // The presenter's address is javascript:, so the owner stays text; the node's own relative link stays.
  await expect(row(page, "unsafe").locator("a.cx-node-link")).toHaveCount(1);
  await expect(row(page, "unsafe").locator("a.cx-node-link")).toHaveAttribute("href", "ou.html");
  expect(await new AxeBuilder({ page }).include(".cx-host").analyze().then((result) => result.violations.map((item) => item.id))).toEqual([]);
});

const cell = (page, id, index) => row(page, id).locator('.cx-cell[aria-colindex="' + index + '"]');

test("A click and Enter follow a node's fragment link, and the arrows still open and close the row", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.fragments = [];
    addEventListener("hashchange", event => window.fragments.push(new URL(event.newURL).hash));
  });
  await row(page, "sales").locator("a.cx-node-link").click();
  await expect.poll(() => page.evaluate(() => window.fragments)).toEqual(["#ou-sales"]);

  await page.evaluate(() => history.replaceState(null, "", location.pathname));
  await cell(page, "sales", 3).click();
  await page.keyboard.press("ArrowRight");
  await expect(row(page, "sales")).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "emea")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.fragments)).toEqual(["#ou-sales", "#ou-emea"]);
  await expect(row(page, "emea")).toHaveAttribute("aria-selected", "true");

  // Enter follows the link instead of toggling the row; Left still closes it. The link's target is on the page, so the
  // browser moves focus there as it does for any in-page link, and a click brings it back to the row.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect.poll(() => hash(page)).toBe("#ou-sales");
  await expect(row(page, "sales")).toHaveAttribute("aria-expanded", "true");
  await cell(page, "sales", 3).click();
  await page.keyboard.press("ArrowLeft");
  await expect(row(page, "sales")).toHaveAttribute("aria-expanded", "false");

  // A row without a link keeps Enter's own action.
  await page.keyboard.press("End");
  await expect(row(page, "plain")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row(page, "plain")).toHaveAttribute("aria-selected", "true");
  expect(await hash(page)).toBe("#ou-sales");
});

test("Cell navigation reaches a link presenter cell, and Enter on it follows the link", async ({ page }) => {
  await open(page);
  await cell(page, "sales", 3).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("F2");
  await expect(row(page, "emea").locator("a.cx-node-link").first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(row(page, "emea").locator("a.cx-node-link").nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => hash(page)).toBe("#person-ann");
});

test("A host's row activation takes over Enter before the link is followed", async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.querySelector(".cx-host").addEventListener("canopyx:rowActivate", (event) => event.preventDefault()));
  await cell(page, "external", 3).click();
  await page.keyboard.press("ArrowUp");
  await expect(row(page, "sales")).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await hash(page)).toBe("");
  await expect(row(page, "sales")).toHaveAttribute("aria-selected", "false");
});

test("Row Enter fires hashchange even if selection has the same deep link", async ({ page }) => {
  await open(page, { ...view, deepLink: true }, {
    script: "CanopyX.configure('directory', { formatLink: (path, node) => node?.href ?? null, parseLink: () => null });"
      + "window.changes = 0; addEventListener('hashchange', () => window.changes++);"
  });
  await cell(page, "sales", 3).click();
  // A pointer selection writes its deep link. Reset the URL to test Enter with the same fragment.
  await expect(page).toHaveURL("https://canopyx.test/#ou-sales");
  await page.evaluate(() => history.replaceState(null, "", location.pathname));
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.changes)).toBe(1);
  await expect(page).toHaveURL("https://canopyx.test/#ou-sales");
  await expect(row(page, "sales")).toHaveAttribute("aria-selected", "true");
});

test("Fragment links use the report address when the host sets a base URL", async ({ page }) => {
  const relative = { id: "relative", label: "Relative", href: "docs/ou.html" };
  await open(page, { ...view, roots: [view.roots[0], relative] }, { base: "https://elsewhere.test/library/" });
  await expect(row(page, "relative").getByRole("link")).toHaveJSProperty("href", "https://elsewhere.test/library/docs/ou.html");
  await row(page, "sales").getByRole("link").click();
  await expect(page).toHaveURL("https://canopyx.test/#ou-sales");
});

test("Reload refreshes a surviving node's link when its destination or window target changes", async ({ page }) => {
  await open(page);
  const link = row(page, "sales").getByRole("link");
  await expect(link).toHaveAttribute("href", "#ou-sales");

  const reload = (href, newWindow) => page.evaluate(({ href, newWindow }) => {
    const api = document.querySelector(".cx-host").canopyx;
    const node = api.view.roots[0];
    if (href === null) delete node.href;
    else node.href = href;
    node.newWindow = newWindow;
    return api.reload();
  }, { href, newWindow });

  expect(await reload("#new-sales", false)).toBe(true);
  await expect(link).toHaveAttribute("href", "#new-sales");
  await expect(link).not.toHaveAttribute("target", "_blank");
  expect(await reload("#new-sales", true)).toBe(true);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(await reload(null, true)).toBe(true);
  await expect(link).toHaveCount(0);
});

test("A presenter can take its address from the implicit tree-column cell", async ({ page }) => {
  const columns = [view.columns[0], { ...view.columns[1], presenter: { kind: "link", hrefColumn: "name" } }];
  const roots = [
    { id: "sales", label: "#sales", cells: { owner: "Sales lead" } },
    { id: "hr", label: "#hr", cells: { name: "#hr-lead", owner: "HR lead" } }
  ];
  await open(page, { ...view, columns, roots });
  await expect(row(page, "sales").getByRole("link", { name: "Sales lead" })).toHaveAttribute("href", "#sales");
  await expect(row(page, "hr").getByRole("link", { name: "HR lead" })).toHaveAttribute("href", "#hr-lead");
});
