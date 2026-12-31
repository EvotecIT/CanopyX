// Paper shows a grouped grid with its groups (docs/grouping.md#print-and-export): headings with totals, their records and the
// grand total; the facet panel stays off it.
import { test, expect } from "@playwright/test";
import { definition, open } from "./grid-grouping-fixtures.mjs";

async function paper(page) {
  await page.emulateMedia({ media: "print" });
  return page.evaluate(() => {
    dispatchEvent(new Event("beforeprint"));
    const lines = [...document.querySelectorAll(".cx-grid-paper tbody tr")].map(row => ({ group: row.matches(".cx-grid-papergroup"), first: row.firstChild.textContent, last: row.lastChild.textContent }));
    const facets = document.querySelector(".cx-facets"), result = { lines, note: document.querySelector(".cx-grid-papernote")?.textContent ?? null,
      facets: facets && getComputedStyle(facets).display, start: document.querySelector(".cx-grid-paper").getBoundingClientRect().left };
    dispatchEvent(new Event("afterprint"));
    return result;
  });
}

test("groups print with their totals and records, collapsed or not", async ({ page }) => {
  await open(page, definition({ facets: { columns: [{ column: "region" }] } }));
  await expect(page.locator(".cx-facets")).toBeVisible();
  const whole = await paper(page);
  expect(whole.lines.slice(0, 3)).toEqual([{ group: true, first: "Region East · Count 12", last: "Sum 6,568 · Avg 547.33" },
    { group: true, first: "Status Closed · Count 4", last: "Sum 2,594 · Avg 648.5" }, { group: false, first: "SO-1010", last: "374" }]);
  expect(whole.lines.filter(line => !line.group)).toHaveLength(48);
  expect(whole.lines.at(-1)).toMatchObject({ group: true, last: expect.stringContaining("Sum 27,145") });
  expect([whole.facets, whole.note]).toEqual(["none", null]);
  expect(whole.start).toBeLessThan(20);
  // Paper can't be expanded, so what the reader collapsed prints too.
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(page.locator(".cx-row[data-cx-id]")).toHaveCount(0);
  expect((await paper(page)).lines).toEqual(whole.lines);
});

test("the print limit counts records, keeps the grand total and says what is missing", async ({ page }) => {
  await open(page, definition({ printRows: 6 }));
  const { lines, note } = await paper(page);
  expect(lines.filter(line => !line.group)).toHaveLength(6);
  expect(lines.at(-1).last).toContain("Sum 27,145");
  expect(note).toContain("6"); expect(note).toContain("48");
});
