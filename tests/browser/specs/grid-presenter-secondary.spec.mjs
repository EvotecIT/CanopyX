// A state or enum value can carry a reason: the cell's secondary text, muted under the chip whatever the chip's tone.
import { pinTestFont } from "./visual-font.mjs";
import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

test.beforeEach(async ({ page }) => { await pinTestFont(page); });

const tones = { Expired: "danger", "Renew soon": "warning", OK: "success" };
const rows = [
  { id: "a", cells: { name: "a.example.com", domain: "example.com", issuer: "Example CA", status: { value: "Expired", secondary: "The certificate ended on 3 Dec 2026. Also: no owner, key not accepted, issuer not allowed." } } },
  { id: "b", cells: { name: "b.example.com", domain: "example.com", issuer: "Example CA", status: { value: "OK" } } }
];

async function open(page, width, rowHeight, patch = {}, status = {}) {
  await page.setViewportSize({ width, height: 700 });
  const view = { protocol: "canopyx/2", type: "grid", id: "secondary", label: "Names", pageSize: 10, selection: "none", source: { kind: "inline" }, rows,
    ...(rowHeight ? { rowHeight } : {}), ...patch,
    columns: [
      { id: "name", title: "Name", kind: "text", sizing: "content", minWidth: 130, maxWidth: 200, priority: "essential" },
      { id: "domain", title: "Domain", kind: "text", priority: "essential" },
      { id: "issuer", title: "Issuer", kind: "text", priority: "essential" },
      { id: "status", title: "Status", kind: "text", width: 260, wrap: true, maxLines: 2, priority: "essential", phoneCard: "lead",
        presenter: { kind: "enum", tones }, ...status }
    ] };
  await page.route("http://canopyx.test/secondary", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/secondary");
  await page.locator("[data-canopyx-host]").evaluate(host => host.canopyx.ready);
  await nextFrames(page); await nextFrames(page);
}

const cell = (page, id) => page.locator(".cx-row[data-cx-id='" + id + "'] .cx-cell[aria-colindex='4']");

test("rows that size to their content put the reason under the chip, muted and clamped to the column's lines", async ({ page }) => {
  await open(page, 1100, "auto");
  const status = cell(page, "a");
  const pill = status.locator(".p-stack > .p-pill"), sub = status.locator(".p-stack > .p-sub");
  await expect(pill).toHaveText("Expired");
  await expect(sub).toHaveText(rows[0].cells.status.secondary);
  const [pillBox, subBox] = await Promise.all([pill.boundingBox(), sub.boundingBox()]);
  expect(subBox.y).toBeGreaterThanOrEqual(pillBox.y + pillBox.height - 1);
  const [subColor, pillColor] = await Promise.all([sub.evaluate(item => getComputedStyle(item).color), pill.evaluate(item => getComputedStyle(item).color)]);
  expect(subColor).not.toBe(pillColor);
  expect(await sub.evaluate(item => item.style.webkitLineClamp)).toBe("2");
  await expect(cell(page, "b").locator(".p-sub")).toHaveCount(0);
});

test("fixed rows keep the reason beside the chip", async ({ page }) => {
  await open(page, 1100, 28, {}, { wrap: false, maxLines: undefined });
  const status = cell(page, "a");
  await expect(status.locator(".p-stack")).toHaveCount(0);
  await expect(status.locator(".p-pill + .p-sub")).toHaveText(rows[0].cells.status.secondary);
});

test("a phone card leads with the chip and its reason under it, across the row", async ({ page }) => {
  await open(page, 390);
  const lead = page.locator(".cx-row[data-cx-id='a'] .cx-phone-field-lead");
  await expect(lead.locator(".p-stack > .p-pill")).toHaveText("Expired");
  await expect(lead.locator(".p-stack > .p-sub")).toContainText("The certificate ended on 3 Dec 2026.");
  // The name column stops at 200 pixels on a wide screen; on a phone it holds the card, which takes the whole row.
  const [leadBox, rowBox] = await Promise.all([lead.boundingBox(), page.locator(".cx-row[data-cx-id='a']").boundingBox()]);
  expect(leadBox.width).toBeGreaterThan(rowBox.width - 40);
});

test("an export that keeps presentation puts the reason after the value", async ({ page }) => {
  await open(page, 1100, 28, { reporting: {} });
  const text = await page.locator("[data-canopyx-host]").evaluate(async host => {
    const capture = host.canopyx.prepareExport({ scope: "all" });
    for await (const record of capture.rows()) if (record.id === "a") return record.cells.status.text;
  });
  expect(text).toBe("Expired\n" + rows[0].cells.status.secondary);
});

test("fixed rows in the scroll layout keep the reason beside the chip on a phone", async ({ page }) => {
  await open(page, 390, 28, { layout: { mode: "scroll" } }, { wrap: false, maxLines: undefined });
  const status = cell(page, "a");
  await expect(status.locator(".p-stack")).toHaveCount(0);
  await expect(status.locator(".p-pill + .p-sub")).toHaveText(rows[0].cells.status.secondary);
});

test("fitting measures a state or enum reason with its chip", async ({ page }) => {
  const short = rows.map(row => row.id === "a" ? { ...row, cells: { ...row.cells, status: { value: "Expired", secondary: "Ended on 3 Dec 2026, no owner" } } } : row);
  await open(page, 1100, 28, { rows: short }, { width: undefined, wrap: false, maxLines: undefined });
  // Auto-fit sets the measured width itself, so spare room cannot hide a short measure.
  await page.locator("[data-canopyx-host]").evaluate(host => host.canopyx.autoFitColumn("status"));
  await nextFrames(page);
  const sub = cell(page, "a").locator(".p-pill + .p-sub");
  await expect(sub).toHaveText("Ended on 3 Dec 2026, no owner");
  const [subRight, cellRight] = await sub.evaluate(item => [item.getBoundingClientRect().right, item.closest(".cx-cell").getBoundingClientRect().right]);
  expect(await sub.evaluate(item => item.scrollWidth <= item.clientWidth + 1)).toBe(true);
  expect(subRight).toBeLessThanOrEqual(cellRight);
});

test("a resize from a phone to a desktop measures the reason beside the chip", async ({ page }) => {
  const short = rows.map(row => row.id === "a" ? { ...row, cells: { ...row.cells, status: { value: "Expired", secondary: "Ended on 3 Dec 2026, no owner" } } } : row);
  const widths = async () => page.locator(".cx-row[data-cx-id='a'] > .cx-cell").evaluateAll(cells => cells.map(item => Math.round(item.getBoundingClientRect().width)));
  await open(page, 1280, 28, { rows: short }, { width: undefined, wrap: false, maxLines: undefined });
  const desktop = await widths();
  await open(page, 390, 28, { rows: short }, { width: undefined, wrap: false, maxLines: undefined });
  await page.setViewportSize({ width: 1280, height: 700 });
  await nextFrames(page); await nextFrames(page);
  await expect(cell(page, "a").locator(".p-pill + .p-sub")).toHaveText("Ended on 3 Dec 2026, no owner");
  expect(await widths()).toEqual(desktop);
});
