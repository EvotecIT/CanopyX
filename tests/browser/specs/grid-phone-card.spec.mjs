// Phone cards: the host picks the columns a row's card shows, and a lead value spans the card without its visible title.
import { pinTestFont } from "./visual-font.mjs";
import { test, expect } from "@playwright/test";
import { viewPage, nextFrames } from "./support.mjs";

test.beforeEach(async ({ page }) => { await pinTestFont(page); });

const columns = [
  { id: "name", title: "Name", kind: "text", width: 200, priority: "essential" },
  { id: "domain", title: "Domain", kind: "text", priority: "essential" },
  { id: "status", title: "Status", kind: "text", wrap: true, maxLines: 3, priority: "essential", phoneCard: "lead" },
  { id: "issuer", title: "Issuer", kind: "text", priority: "essential" },
  { id: "days", title: "Days left", kind: "number", priority: "optional", phoneCard: "shown" }
];
const rows = Array.from({ length: 6 }, (_, i) => ({
  id: "r" + i, cells: { name: "host-" + i + ".example.com", domain: "example.com", status: "Renew within 7 days\nThe certificate ends in " + i + " days.", issuer: "Example CA", days: i }
}));

async function open(page, width, patch = {}) {
  await page.setViewportSize({ width, height: 844 });
  const view = { protocol: "canopyx/2", type: "grid", id: "phone-card", label: "Hosts", pageSize: 10, selection: "none", source: { kind: "inline" }, columns: structuredClone(columns), rows, ...patch };
  await page.route("http://canopyx.test/phone-card", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/phone-card");
  await page.locator("[data-canopyx-host]").evaluate(host => host.canopyx.ready);
  await nextFrames(page); await nextFrames(page);
}

test("a phone card leads with the host's lead column across the card, then the shown column", async ({ page }) => {
  await open(page, 390);
  const card = page.locator(".cx-row[data-cx-id='r3'] .cx-phone-fields");
  await expect(card).toHaveAttribute("data-cx-fields", JSON.stringify(["status", "days"]));
  const lead = card.locator(".cx-phone-field").first();
  await expect(lead).toHaveClass(/cx-phone-field-lead/);
  await expect(lead.locator(".cx-phone-field-title")).toHaveCount(0);
  await expect(lead.locator(".cx-sr-only")).toHaveText("Status:");
  const [leadBox, cardBox] = await Promise.all([lead.boundingBox(), card.boundingBox()]);
  expect(Math.abs(leadBox.width - cardBox.width)).toBeLessThan(2);
  await expect(card.locator(".cx-phone-field").nth(1).locator(".cx-phone-field-title")).toHaveText("Days left:");
});

test("without places the card keeps picking essential columns by priority", async ({ page }) => {
  await open(page, 390, { columns: columns.map(({ phoneCard, ...column }) => column) });
  await expect(page.locator(".cx-row[data-cx-id='r3'] .cx-phone-fields")).toHaveAttribute("data-cx-fields", JSON.stringify(["domain", "status"]));
  await expect(page.locator(".cx-phone-field-lead")).toHaveCount(0);
});

test("a second lead column is refused", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "grid", id: "two-leads", label: "Hosts", selection: "none", source: { kind: "inline" }, rows,
    columns: columns.map(column => column.id === "days" ? { ...column, phoneCard: "lead" } : column) };
  await page.route("http://canopyx.test/two-leads", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  // Firefox gives a logged error object's text as just "Error", so read the message from the logged values.
  page.on("console", async message => {
    if (message.type() !== "error") return;
    errors.push(message.text());
    for (const value of message.args()) errors.push(await value.evaluate(item => item instanceof Error ? item.message : String(item)).catch(() => ""));
  });
  await page.goto("http://canopyx.test/two-leads");
  await expect.poll(() => errors.join(" ")).toContain("one column at most leads the card");
});
