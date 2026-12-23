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

test("an essential lead column moves onto the phone card instead of staying a row cell", async ({ page }) => {
  // Short values let the lead fit beside the identity, so only its card placement moves it.
  await open(page, 390, { columns: [
    { id: "name", title: "Name", kind: "text", priority: "essential" },
    { id: "state", title: "State", kind: "text", priority: "essential", phoneCard: "lead" }
  ], rows: [{ id: "r0", cells: { name: "a", state: "Ok" } }] });
  const row = page.locator(".cx-row[data-cx-id='r0']");
  await expect(row.locator(".cx-phone-fields")).toHaveAttribute("data-cx-fields", JSON.stringify(["state"]));
  await expect(row.locator(".cx-phone-field-lead")).toHaveCount(1);
  await expect(row.locator(":scope > .cx-cell")).toHaveCount(1);
});

test("in scroll layout a phone identity column keeps its maximum width", async ({ page }) => {
  await open(page, 390, { layout: { mode: "scroll" }, columns: [{ id: "name", title: "Name", kind: "text", maxWidth: 180 }],
    rows: [{ id: "r0", cells: { name: "a" } }] });
  const width = await page.locator(".cx-row[data-cx-id='r0'] .cx-cell").first().evaluate(cell => cell.getBoundingClientRect().width);
  expect(width).toBeLessThanOrEqual(181);
});

test("a wrapping state or enum column with a stacked reason stays inside its card field", async ({ page }) => {
  const reason = "The certificate chain is incomplete and the service refuses new connections.";
  await open(page, 390, { layout: { mode: "cards" }, columns: [
    { id: "name", title: "Name", kind: "text" },
    { id: "state", title: "State", kind: "text", wrap: true, maxLines: 2, presenter: { kind: "state" } },
    { id: "stage", title: "Stage", kind: "text", wrap: true, maxLines: 2, presenter: { kind: "enum" } },
    { id: "owner", title: "Owner", kind: "text" }
  ], rows: [{ id: "r0", cells: { name: "host-0", owner: "Operations",
    state: { value: "Failing", tone: "danger", secondary: reason }, stage: { value: "Blocked", tone: "warning", secondary: reason } } }] });
  const cells = page.locator(".cx-row[data-cx-id='r0'] .cx-cell[data-cx-card='pill']");
  await expect(cells).toHaveCount(2);
  for (const cell of await cells.all()) {
    const [box, content] = await cell.evaluate(element => [element.getBoundingClientRect().height,
      Math.max(element.scrollHeight, ...[...element.children].map(child => child.getBoundingClientRect().bottom - element.getBoundingClientRect().top))]);
    expect(content).toBeLessThanOrEqual(box + 1);
  }
});

test("a non-wrapping state or enum column keeps its reason inside its card field", async ({ page }) => {
  const reason = "The certificate chain is incomplete.";
  await open(page, 390, { layout: { mode: "cards" }, columns: [
    { id: "name", title: "Name", kind: "text" },
    { id: "state", title: "State", kind: "text", presenter: { kind: "state" } },
    { id: "stage", title: "Stage", kind: "text", presenter: { kind: "enum" } }
  ], rows: [{ id: "r0", cells: { name: "host-0", state: { value: "Failing", tone: "danger", secondary: reason }, stage: { value: "Blocked", tone: "warning", secondary: reason } } }] });
  const cells = page.locator(".cx-row[data-cx-id='r0'] .cx-cell[data-cx-card='pill']");
  await expect(cells).toHaveCount(2);
  for (const cell of await cells.all()) {
    await expect(cell.locator(".p-stack > .p-sub")).toHaveText(reason);
    const [box, content] = await cell.evaluate(element => [element.getBoundingClientRect().bottom,
      Math.max(...[...element.querySelectorAll(".p-stack > *")].map(child => child.getBoundingClientRect().bottom))]);
    expect(content).toBeLessThanOrEqual(box + 1);
  }
});

test("with the identity hidden, a lead column still moves onto the card of the remaining column", async ({ page }) => {
  await open(page, 390, { columns: [
    { id: "name", title: "Name", kind: "text", priority: "essential" },
    { id: "state", title: "State", kind: "text", priority: "essential", phoneCard: "lead" },
    { id: "owner", title: "Owner", kind: "text", priority: "essential" }
  ], rows: [{ id: "r0", cells: { name: "a", state: "Ok", owner: "Ops" } }] });
  await page.locator("[data-canopyx-host]").evaluate(host => host.canopyx.setColumnVisible("name", false));
  await nextFrames(page); await nextFrames(page);
  const row = page.locator(".cx-row[data-cx-id='r0']");
  await expect(row.locator(".cx-phone-fields")).toHaveAttribute("data-cx-fields", JSON.stringify(["state"]));
  await expect(row.locator(":scope > .cx-cell")).toHaveCount(1);
  await expect(row.locator(":scope > .cx-cell")).toContainText("Ops");
});

test("card fields reserve a state or enum reason from the column definitions, not the loaded rows", async ({ page }) => {
  const fieldHeight = async reasonAt => {
    await open(page, 390, { layout: { mode: "cards" }, pageSize: 300, columns: [
      { id: "name", title: "Name", kind: "text" },
      { id: "stage", title: "Stage", kind: "text", presenter: { kind: "enum" } }
    ], rows: Array.from({ length: 260 }, (_, i) => ({ id: "r" + i, cells: { name: "host-" + i,
      stage: i === reasonAt ? { value: "Blocked", tone: "warning", secondary: "Waiting on approval." } : { value: "Ready", tone: "info" } } })) });
    return page.locator("[data-canopyx-host]").evaluate(host => [host, ...host.querySelectorAll("*")].map(item => item.style.getPropertyValue("--cx-card-rows")).find(Boolean));
  };
  const late = await fieldHeight(250), first = await fieldHeight(0), none = await fieldHeight(-1);
  expect(late).toBe(first);
  expect(none).toBe(first);
});

test("a state or enum title column keeps its reason inside the card title", async ({ page }) => {
  await open(page, 390, { layout: { mode: "cards" }, columns: [
    { id: "state", title: "State", kind: "text", presenter: { kind: "state" } },
    { id: "name", title: "Name", kind: "text" }
  ], rows: [{ id: "r0", cells: { name: "host-0", state: { value: "Failing", tone: "danger", secondary: "The certificate chain is incomplete." } } }] });
  const title = page.locator(".cx-row[data-cx-id='r0'] > .cx-cell").first();
  await expect(title.locator(".p-stack > .p-sub")).toHaveText("The certificate chain is incomplete.");
  const [box, content] = await title.evaluate(element => [element.getBoundingClientRect().bottom,
    Math.max(...[...element.querySelectorAll(".p-stack > *")].map(child => child.getBoundingClientRect().bottom))]);
  expect(content).toBeLessThanOrEqual(box + 1);
});
