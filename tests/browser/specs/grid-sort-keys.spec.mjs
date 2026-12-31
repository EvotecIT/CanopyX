// The browser's half of tests/fixtures/cell-sort-keys.json; CellSortKeyTests.cs runs the same cases against records in memory.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { viewPage, repo } from "./support.mjs";

const cases = JSON.parse(fs.readFileSync(path.join(repo, "tests/fixtures/cell-sort-keys.json"), "utf8"));
const view = item => ({ protocol: "canopyx/2", type: "grid", id: "sort-keys", label: "Sort keys", source: { kind: "inline" }, rowHeight: 34, pageSize: 20,
  selection: "none", search: false, columns: [{ id: "v", title: "Value", kind: item.kind, width: 240, sortable: true, ...item.valueOrder && { valueOrder: item.valueOrder } }],
  ...item.ordering && { reporting: { ordering: { v: { text: item.ordering } } } },
  rows: item.cells.map(([value, sort], index) => ({ id: String(index), cells: { v: sort === null ? value : { value, sort } } })) });

for (const item of cases) test("sort keys: " + item.name, async ({ page }) => {
  await page.route("http://canopyx.test/canopyx-*", route => {
    const file = path.basename(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(path.join(repo, "CanopyX.Html/Assets", file)) });
  });
  await page.route("http://canopyx.test/sort-keys", route => route.fulfill({ contentType: "text/html", body: viewPage(view(item)) }));
  await page.goto("http://canopyx.test/sort-keys");
  const orders = await page.evaluate(async () => {
    const grid = document.querySelector("[data-canopyx-host]").canopyx, orders = [];
    await grid.ready;
    for (const direction of ["asc", "desc"]) {
      await grid.setQuery({ sort: [{ column: "v", direction }] });
      const ids = [];
      for await (const row of grid.prepareExport({ scope: "all" }).rows()) ids.push(Number(row.id));
      orders.push(ids);
    }
    return orders;
  });
  expect(orders).toEqual([item.ascending, item.descending]);
});
