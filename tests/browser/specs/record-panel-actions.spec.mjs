import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { api, definition, drawer } from "./record-panel-fixtures.mjs";
import { viewPage, openInPlace } from "./support.mjs";

test.use(openInPlace);

// The page registers a plugin with a drawer section and a record action, and stubs the clipboard and print.
async function openWithPlugin(page, view = definition(), { disabled = false, prominent = false,
  run = ({ record }) => { window.actionCalls.renewal++; window.renewal = record.id; } } = {}) {
  view.record.sections[5].renderer = "trend-chart";
  const script = `<script>
window.copied = []; window.printed = []; window.actionCalls = { renewal: 0, portal: 0 };
Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: text => { window.copied.push(text); return Promise.resolve(); } } });
window.print = () => { const sheet = document.querySelector(".cx-record-print");
  window.printed.push({ html: document.documentElement.classList.contains("cx-record-printing"), sections: [...sheet.querySelectorAll(".cx-record-section-h")].map(item => item.textContent),
    tabs: [...sheet.querySelectorAll("h2")].map(item => item.textContent), title: sheet.querySelector("h1").textContent, rows: sheet.querySelectorAll(".cx-record-table tbody tr").length,
    toggles: sheet.querySelectorAll("button").length }); window.dispatchEvent(new Event("afterprint")); };
CanopyX.use({ name: "trend-chart",
  drawerSections: { "trend-chart": (record, element, context) => { const box = document.createElement("div"); box.className = "trend-chart";
    box.textContent = "Chart of " + record.id + " at " + context.width + " px, " + context.values.days.value + " days"; element.appendChild(box);
    context.onDispose(() => { window.disposed = (window.disposed || 0) + 1; }); } },
  recordActions: [{ label: "Open in the issuing portal", disabled: ${disabled}, run: ({ record, view }) => { window.actionCalls.portal++; window.portal = view + "/" + record.id; } }] });
CanopyX.configure("certificates", { recordHeading: ${prominent} ? record => ({title:"Change by " + record.id, subtitle:"Recorded at <12:00>"}) : undefined, recordActions: [{ label: "Request renewal", disabled: ${disabled}, prominent: ${prominent}, run: ${run.toString()} }] });
</script>`;
  await page.route("http://canopyx.test/records.html", route => route.fulfill({ contentType: "text/html", body: viewPage(view).replace("<body class=\"cx-page\">", "<body class=\"cx-page\">" + script) }));
  await page.goto("http://canopyx.test/records.html");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(api + ".ready");
  await page.evaluate(api + ".openDetails('c001')");
  await expect(drawer(page)).toBeVisible();
}
const action = async (page, name) => {
  await drawer(page).getByRole("button", { name: "Record actions" }).click();
  await drawer(page).getByRole("menuitem", { name }).click();
};

test("the actions menu is an ARIA menu button with built-in, host and plugin actions", async ({ page }) => {
  await openWithPlugin(page);
  const toggle = drawer(page).getByRole("button", { name: "Record actions" });
  await expect(toggle).toHaveAttribute("aria-haspopup", "menu");
  await toggle.focus(); await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const items = drawer(page).getByRole("menu", { name: "Record actions" }).getByRole("menuitem");
  await expect(items).toHaveText(["Copy link", "Copy values", "Copy as JSON", "Export CSV", "Export JSON", "Print record", "Request renewal", "Open in the issuing portal"]);
  await expect(items.first()).toBeFocused();
  expect(await items.first().evaluate(item => item.closest('[role="menu"]').parentElement === item.closest("dialog"))).toBe(true);
  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(drawer(page)).toBeVisible();
  await action(page, "Request renewal");
  await expect.poll(() => page.evaluate("window.renewal")).toBe("c001");
  expect(await page.evaluate(() => window.actionCalls)).toEqual({ renewal: 1, portal: 0 });
  await toggle.press("ArrowUp"); await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate("window.portal")).toBe("certificates/c001");
  expect(await page.evaluate(() => window.actionCalls)).toEqual({ renewal: 1, portal: 1 });
});

test("disabled host and plugin record actions remain navigable without activation", async ({ page }) => {
  await openWithPlugin(page, definition(), { disabled: true });
  const toggle = drawer(page).getByRole("button", { name: "Record actions" });
  await toggle.press("ArrowUp");
  const menu = drawer(page).getByRole("menu", { name: "Record actions" });
  for (const name of ["Open in the issuing portal", "Request renewal"]) {
    const item = menu.getByRole("menuitem", { name, exact: true });
    await expect(item).toBeFocused(); await expect(item).toHaveAttribute("aria-disabled", "true");
    expect(await item.evaluate(button => button.disabled)).toBe(false);
    await page.keyboard.press("Enter");
    const box = await item.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(menu).toBeVisible();
    expect(await page.evaluate(() => window.actionCalls)).toEqual({ renewal: 0, portal: 0 });
    if (name === "Open in the issuing portal") await page.keyboard.press("ArrowUp");
  }
  await page.keyboard.press("Escape"); await expect(toggle).toBeFocused(); await expect(drawer(page)).toBeVisible();
});

test("retiring a record closes its portalled actions menu and preserves an independent dialog", async ({ page }) => {
  await openWithPlugin(page);
  await drawer(page).getByRole("button", { name: "Record actions" }).click();
  await expect(drawer(page).getByRole("menu", { name: "Record actions" })).toBeVisible();
  await page.evaluate(async () => {
    const record = document.querySelector("dialog.cx-drawer");
    window.retiredRecordMenu = record.querySelector('[role="menu"]');
    window.recordClosed = new Promise(resolve => record.addEventListener("close", resolve, { once: true }));
    const sibling = document.createElement("dialog"); sibling.className = "cx-dialog"; sibling.id = "independent-record-dialog";
    sibling.setAttribute("aria-label", "Independent dialog");
    const input = document.createElement("input"); input.setAttribute("aria-label", "Independent value"); sibling.appendChild(input);
    document.body.appendChild(sibling);
    await CanopyX.dialog(sibling).ready;
    CanopyX.dialog(sibling).open();
    record._replaced = true; record._cxOverlay.close("replace", false, true);
  });
  await page.evaluate(() => window.recordClosed);
  await expect(drawer(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.retiredRecordMenu.hidden && !window.retiredRecordMenu.matches(":popover-open"))).toBe(true);
  const sibling = page.getByRole("dialog", { name: "Independent dialog" });
  await expect(sibling).toBeVisible(); await expect(sibling.getByRole("textbox")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("hidden");
  await page.keyboard.press("Escape"); await expect(sibling).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).not.toBe("hidden");
  await page.evaluate(() => { const dialog = CanopyX.dialog("#independent-record-dialog"); dialog.destroy(); dialog.element.remove(); });
});

test("copy values and JSON; record.actions switches built-in actions off", async ({ page }) => {
  await openWithPlugin(page);
  await action(page, "Copy values");
  await expect.poll(() => page.evaluate("window.copied.length")).toBe(1);
  const text = await page.evaluate("window.copied[0]");
  expect(text.split("\n")[0]).toBe("host1.example.test");
  expect(text).toContain("Thumbprint\tA1B2C3D4E5F60001");
  expect(text).toContain("Contacts\tOwner · Alex Example · alex@example.test; Technical");
  await action(page, "Copy as JSON");
  await expect.poll(() => page.evaluate("window.copied.length")).toBe(2);
  const json = JSON.parse(await page.evaluate("window.copied[1]"));
  expect(json).toMatchObject({ view: "certificates", id: "c001", title: "host1.example.test" });
  expect(json.fields.find(field => field.id === "keyUsage")).toMatchObject({ section: "Names", text: "Digital signature, Key encipherment", value: { items: ["Digital signature", "Key encipherment"] } });
  // Every field travels, empty ones too.
  expect(json.fields.find(field => field.id === "renewalWindow")).toMatchObject({ text: "" });
  await expect(drawer(page).locator(".cx-record-live")).toHaveText("Copied to the clipboard");

  const view = definition(); view.record.actions = { copy: false, export: false, link: false };
  await openWithPlugin(page, view);
  await drawer(page).getByRole("button", { name: "Record actions" }).click();
  await expect(drawer(page).getByRole("menuitem")).toHaveText(["Print record", "Request renewal", "Open in the issuing portal"]);
});

test("export one record as CSV or JSON", async ({ page }) => {
  await openWithPlugin(page);
  const [csv] = await Promise.all([page.waitForEvent("download"), action(page, "Export CSV")]);
  expect(csv.suggestedFilename()).toBe("certificates-c001.csv");
  const content = fs.readFileSync(await csv.path(), "utf8");
  expect(content.charCodeAt(0)).toBe(0xfeff);
  expect(content.split("\r\n")[0]).toBe("﻿\"Section\",\"Field\",\"Value\"");
  expect(content).toContain("\"Identity\",\"Thumbprint\",\"A1B2C3D4E5F60001\"");
  expect(content).toContain("\"Identity / Advanced\",\"Type\",\"Server\"");
  const [json] = await Promise.all([page.waitForEvent("download"), action(page, "Export JSON")]);
  expect(json.suggestedFilename()).toBe("certificates-c001.json");
  expect(JSON.parse(fs.readFileSync(await json.path(), "utf8")).id).toBe("c001");
});

test("print one record: every tab and section expanded on a sheet the print stylesheet shows alone", async ({ page }) => {
  await openWithPlugin(page);
  await action(page, "Print record");
  await expect.poll(() => page.evaluate("window.printed.length")).toBe(1);
  const printed = await page.evaluate("window.printed[0]");
  expect(printed).toMatchObject({ html: true, title: "host1.example.test", tabs: ["Overview", "Fields", "Related", "History"], toggles: 0 });
  expect(printed.sections).toEqual(["Validity", "Ownership", "Names", "Identity", "Advanced", "Related", "History"]);
  // Collections print as full tables: three contacts and three related certificates.
  expect(printed.rows).toBe(6);
  // The sheet goes once printing ends.
  await expect(page.locator(".cx-record-print")).toHaveCount(0);
  expect(await page.evaluate("document.documentElement.classList.contains('cx-record-printing')")).toBe(false);
  // Print media shows the sheet alone.
  await page.evaluate(() => { window.print = () => {}; });
  await action(page, "Print record");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".cx-record-print")).toBeVisible();
  await expect(page.locator("dialog.cx-drawer")).toBeHidden();
  await expect(page.locator("[data-canopyx-host]")).toBeHidden();
});

test("a plugin's drawer section draws content (a chart) with the record's values and is disposed with it", async ({ page }) => {
  await openWithPlugin(page);
  await drawer(page).getByRole("tab", { name: "History" }).click();
  await expect(drawer(page).locator(".cx-record-custom .trend-chart")).toHaveText("Chart of c001 at 380 px, 17 days");
  await drawer(page).locator("h4").focus();
  await page.keyboard.press("ArrowDown");
  await expect(drawer(page).locator(".cx-record-custom .trend-chart")).toHaveText(/Chart of c002/);
  expect(await page.evaluate("window.disposed")).toBeGreaterThan(0);
});


test("prominent record action stays visible and projected headings are plain text", async ({ page }) => {
  await openWithPlugin(page, definition(), { prominent: true });
  await expect(drawer(page).getByRole("heading", {name:"Change by c001", exact:true})).toBeVisible();
  await expect(drawer(page).locator(".cx-record-subtitle")).toHaveText("Recorded at <12:00>");
  await expect(drawer(page).locator(".cx-record-subtitle")).toBeVisible();
  await drawer(page).getByRole("button", {name:"Request renewal",exact:true}).click();
  await expect.poll(() => page.evaluate(() => window.renewal)).toBe("c001");
  await action(page, "Request renewal");
  await expect.poll(() => page.evaluate(() => window.renewal)).toBe("c001");
});

test("footer actions take their tone, and a danger action follows the others at the far end", async ({ page }) => {
  const view = definition();
  const script = `<script>
CanopyX.configure("certificates", { recordActions: [
  { label: "Revoke", prominent: true, tone: "danger", run: () => {} },
  { label: "Renew", prominent: true, run: () => {} },
  { label: "Reassign", prominent: true, tone: "neutral", run: () => {} },
  { label: "Shout", prominent: true, tone: "loud", run: () => {} }] });
</script>`;
  await page.route("http://canopyx.test/records.html", route => route.fulfill({ contentType: "text/html", body: viewPage(view).replace('<body class="cx-page">', '<body class="cx-page">' + script) }));
  await page.goto("http://canopyx.test/records.html");
  await page.evaluate(api + ".ready");
  await page.evaluate(api + ".openDetails('c001')");
  const footer = drawer(page).locator(".cx-record-footer");
  await expect(footer.getByRole("button")).toHaveText(["Renew", "Reassign", "Revoke"]);
  expect(await footer.getByRole("button").evaluateAll(buttons => buttons.map(button => button.className.match(/cx-record-(primary|secondary|danger)/)[0])))
    .toEqual(["cx-record-primary", "cx-record-secondary", "cx-record-danger"]);
  // Apart: the danger action ends the footer, with free space before it.
  expect(await footer.evaluate(element => {
    const [renew, reassign, revoke] = [...element.querySelectorAll("button")].map(button => button.getBoundingClientRect()), box = element.getBoundingClientRect();
    return revoke.left - reassign.right > 48 && Math.abs(box.right - parseFloat(getComputedStyle(element).paddingRight) - revoke.right) < 1 && renew.left < reassign.left;
  })).toBe(true);
  await drawer(page).getByRole("button", { name: "Record actions" }).click();
  await expect(drawer(page).getByRole("menuitem", { name: "Revoke" })).toHaveAttribute("data-tone", "danger");
  await expect(drawer(page).getByRole("menuitem", { name: "Shout" })).toHaveCount(0);
});

test("a pending record action cannot run twice through the menu and footer", async ({ page }) => {
  await openWithPlugin(page, definition(), { prominent: true, run: async () => {
    window.actionCalls.renewal++;
    await new Promise(resolve => { window.finishAction = resolve; });
  } });
  const footer = drawer(page).getByRole("button", { name: "Request renewal", exact: true });
  const readyBackground = await footer.evaluate(button => getComputedStyle(button).backgroundColor);
  await action(page, "Request renewal");
  await expect(footer).toBeDisabled();
  expect(await footer.evaluate(button => getComputedStyle(button).backgroundColor)).not.toBe(readyBackground);
  await action(page, "Request renewal");
  expect(await page.evaluate(() => window.actionCalls.renewal)).toBe(1);
  await page.evaluate(() => window.finishAction());
  await expect(footer).toBeEnabled();
  await footer.click();
  await expect(footer).toBeDisabled();
  await action(page, "Request renewal");
  expect(await page.evaluate(() => window.actionCalls.renewal)).toBe(2);
  await page.evaluate(() => window.finishAction());
  await expect(footer).toBeEnabled();
});

test("record action failures announce null primitive and Error rejections from either entry", async ({ page }) => {
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await openWithPlugin(page, definition(), { prominent: true, run: () => Promise.reject(window.actionFailure) });
  const footer = drawer(page).getByRole("button", { name: "Request renewal", exact: true });
  for (const kind of ["null", "primitive", "error"]) {
    await page.evaluate(kind => { window.actionFailure = kind === "null" ? null : kind === "primitive" ? "Host declined" : new Error("Action rejected"); }, kind);
    const message = kind === "null" ? "null" : kind === "primitive" ? "Host declined" : "Action rejected";
    await footer.click();
    await expect(drawer(page).locator(".cx-record-live")).toHaveText(message);
    await expect(footer).toBeEnabled();
    await action(page, "Request renewal");
    await expect(drawer(page).locator(".cx-record-live")).toHaveText(message);
  }
  expect(errors).toEqual([]);
});

test("host action availability follows loaded evidence and record navigation, and stale controls cannot execute", async ({ page }) => {
  const view = definition();
  const script = `<script>
window.actionAllowed = true; window.actionCalls = [];
CanopyX.configure("certificates", {
  loadRecord: request => new Promise(resolve => { window.finishRecord = () => resolve({fields:{allowed:request.id === "c001"}}); }),
  recordActions: [{label:"Review current request", visible: context => window.actionAllowed && context.payload?.fields?.allowed === true,
    prominent: context => context.record.id === "c001", run: context => { window.actionCalls.push(context.record.id); }}]
});
</script>`;
  await page.route("http://canopyx.test/records.html", route => route.fulfill({ contentType: "text/html", body: viewPage(view).replace('<body class="cx-page">', '<body class="cx-page">' + script) }));
  await page.goto("http://canopyx.test/records.html");
  await page.evaluate(api + ".ready");
  await page.evaluate(api + ".openDetails('c001')");
  const review = drawer(page).getByRole("button", {name:"Review current request",exact:true});
  await expect(review).toBeHidden();
  await expect.poll(() => page.evaluate(() => typeof window.finishRecord)).toBe("function");
  await page.evaluate(() => window.finishRecord());
  await expect(review).toBeVisible();
  await review.click();
  expect(await page.evaluate(() => window.actionCalls)).toEqual(["c001"]);
  // Permission changed since the last paint: even a retained DOM control is rechecked before execution.
  await page.evaluate(() => { window.actionAllowed = false; document.querySelector('.cx-record-primary').click(); });
  expect(await page.evaluate(() => window.actionCalls)).toEqual(["c001"]);
  await drawer(page).locator("h4").focus();
  await page.keyboard.press("ArrowDown");
  await expect(review).toBeHidden();
  await page.evaluate(() => { window.actionAllowed = true; window.finishRecord(); });
  await expect(review).toBeHidden();
  await drawer(page).getByRole("button", {name:"Record actions"}).click();
  await expect(drawer(page).getByRole("menuitem",{name:"Review current request"})).toBeHidden();
});
