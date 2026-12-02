import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { exampleUrl } from "./support.mjs";

async function open(page) {
  await page.addInitScript(() => {
    window.violations = [];
    window.mountErrors = [];
    addEventListener("securitypolicyviolation", event => violations.push(event.violatedDirective));
    document.addEventListener("canopyx:error", event => mountErrors.push(event.detail.error.message));
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(exampleUrl("node-data.html"));
  for (const id of ["node-tree", "node-tree-gzip"]) await page.waitForSelector("#" + id + "[data-cx-ready]");
  return errors;
}

for (const id of ["node-tree", "node-tree-gzip"]) test(`compact node data (${id}) becomes the tree's roots under a strict policy`, async ({ page }) => {
  const errors = await open(page);
  const tree = page.locator("#" + id);
  expect(await tree.locator(':scope > script[type="application/x-canopyx-nodes"]').count()).toBe(1);
  await expect(tree.getByText("Folder 0", { exact: true })).toBeVisible();

  // The decoded nodes are the object form: the same ids, cells, flags and badges.
  const file = await page.evaluate(id => {
    const view = document.getElementById(id).canopyx.view;
    return { roots: view.roots.length, file: view.roots[2].children[50] };
  }, id);
  expect(file.roots).toBe(id === "node-tree" ? 60 : 3);
  expect(file.file).toEqual({ id: "file-2-50", label: "Quarterly report 2-50", cells: { size: 2050, owner: "Owner 1" }, badges: [{ text: "Review", tone: "warning" }], flags: ["large"] });

  // Expanding, search, the declared filter and exports read the decoded nodes.
  await tree.getByText("Folder 1", { exact: true }).click();
  await page.keyboard.press("ArrowRight");
  await expect(tree.getByText("Quarterly report 1-0", { exact: true })).toBeVisible();
  const search = await page.evaluate(id => document.getElementById(id).canopyx.search("Quarterly report 2-77"), id);
  expect(search.hits[0].path).toEqual(["folder-2", "file-2-77"]);
  const exported = await page.evaluate(async id => {
    const api = document.getElementById(id).canopyx;
    await api.ready;
    let all = 0;
    for await (const row of api.prepareExport({ scope: "all" }).rows()) all++;
    return all;
  }, id);
  expect(exported).toBe((id === "node-tree" ? 60 : 3) * 101);
  await page.evaluate(id => document.getElementById(id).canopyx.setFilterActive("large", true), id);
  await expect(tree.getByText("Quarterly report 1-10", { exact: true })).toBeVisible();
  await expect(tree.getByText("Quarterly report 1-1", { exact: true })).toHaveCount(0);

  expect(await page.evaluate(() => [violations, mountErrors])).toEqual([[], []]);
  expect(errors).toEqual([]);
});

test("damaged node data reports an error instead of an empty tree", async ({ page }) => {
  const html = fs.readFileSync(fileURLToPath(exampleUrl("node-data.html")), "utf8").replace(/("nodeData":\{"version":1,"count":)6060/, "$16061");
  await page.route("http://canopyx.test/node-data", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/node-data");
  await expect(page.locator("#node-tree")).toHaveAttribute("data-cx-error", /node data holds 6060 nodes, not 6061/);
});
