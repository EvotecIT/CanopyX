import { test, expect } from "@playwright/test";
import { viewPage, nextFrames, openInPlace } from "./support.mjs";

test.use(openInPlace);

const longName = "server-01.branch-office.production-region.internal.".repeat(8);
async function open(page, { extra = 0, selected = false, labels, lang = "en", signal = "Expires 0-7d", signalTitle = "Signal", linkDays = false, chip = true, presenter = chip ? { kind: "enum" } : undefined } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  const columns = [{ id: "name", title: "Record", kind: "text", rowHeader: true, width: 260 },
    { id: "days", title: "Days", kind: "number", priority: 1 },
    { id: "signal", title: signalTitle, kind: "text", priority: 1, presenter },
    ...Array.from({ length: extra }, (_, index) => ({ id: "extra" + index, title: "Detail " + index, kind: "text", priority: "optional" }))];
  const rows = Array.from({ length: 40 }, (_, index) => ({ id: "r" + index, cells: {
    name: longName + index, days: linkDays ? { value: 7, href: "/days/7" } : 7, signal: { value: signal, tone: "warning" },
    ...Object.fromEntries(Array.from({ length: extra }, (_, i) => ["extra" + i, "Evidence " + i])) } }));
  const view = { protocol: "canopyx/2", type: "grid", id: "phone", label: "Observations", rowHeight: 32, pageSize: 100,
    selection: selected ? "multiple" : "none", reporting: selected ? { selectionControls: true } : undefined, source: { kind: "inline" }, columns, rows, labels };
  const html = viewPage(view).replace('<html lang="en">', `<html lang="${lang}">`);
  await page.route("http://canopyx.test/phone-line", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/phone-line");
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.ready);
  await nextFrames(page); await nextFrames(page);
}

test("a projected phone field and its drawer field keep the link and its column identity", async ({ page }) => {
  await open(page, { linkDays: true });
  const row = page.locator('.cx-row[data-cx-id="r0"]');
  const contextLink = row.locator(".cx-phone-fields").getByRole("link", { name: "7" });
  await expect(contextLink).toHaveAttribute("href", "/days/7");
  await page.evaluate(() => {
    window.linkFields = [];
    const host = document.querySelector("[data-canopyx-host]");
    host.addEventListener("canopyx:link", event => { event.preventDefault(); window.linkFields.push(event.detail.column); });
  });
  await row.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(contextLink).toBeFocused();
  await page.keyboard.press("Enter");
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.openDetails("r0"));
  const drawerLink = page.getByRole("dialog").locator('dd[data-cx-field="days"]').getByRole("link");
  await expect(drawerLink).toHaveAttribute("href", "/days/7");
  await drawerLink.click();
  expect(await page.evaluate(() => window.linkFields)).toEqual(["days", "days"]);
});

for (const selected of [false, true]) test(`phone record contains an over-viewport identity and shows essentials without a repeated chip (selection ${selected})`, async ({ page }) => {
  await open(page, { selected });
  const row = page.locator('.cx-row[data-cx-id="r0"]');
  await expect(row.locator('.cx-phone-fields')).toContainText("Days:");
  await expect(row.locator('.cx-phone-fields')).toContainText("Signal:");
  await expect(row.locator('.cx-phone-value').nth(1)).toHaveText("Expires 0-7d");
  await expect(row.locator('.cx-hidden-fields')).toHaveCount(0);
  await expect(row.locator('.cx-cell').first()).toHaveAttribute("title", longName + "0");
  const geometry = await row.evaluate(element => {
    const name = element.querySelector('.cx-phone-primary .cx-text'), card = document.querySelector('[data-canopyx-host]');
    return { page: document.documentElement.scrollWidth, viewport: innerWidth, right: card.getBoundingClientRect().right,
      clipped: name.scrollWidth > name.clientWidth || name.scrollHeight > name.clientHeight + 1, ellipsis: getComputedStyle(name).textOverflow, line: element.querySelector('.cx-phone-fields').getBoundingClientRect().bottom,
      bottom: element.getBoundingClientRect().bottom,
      wrappedTitles: [...element.querySelectorAll('.cx-phone-field-title')].some(title => title.getBoundingClientRect().height > parseFloat(getComputedStyle(title).lineHeight) + 1) };
  });
  expect(geometry.page).toBeLessThanOrEqual(geometry.viewport);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewport);
  expect(geometry.clipped).toBe(true); expect(geometry.ellipsis).toBe("ellipsis");
  expect(geometry.line).toBeLessThanOrEqual(geometry.bottom + 1);
  expect(geometry.wrappedTitles).toBe(false);
  await page.locator('.cx-grid').evaluate(grid => grid.scrollTop = 700); await nextFrames(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const count of [1, 2]) test(`phone disclosure counts only ${count} fields beyond the second line with sentence-case plurals`, async ({ page }) => {
  await open(page, { extra: count });
  await expect(page.locator('.cx-row[data-cx-id="r0"] .cx-hidden-fields')).toHaveText(`+${count} column${count === 1 ? "" : "s"}`);
});

for (const longTitle of [false, true]) test(`phone disclosure stays with its wrapped context and ${longTitle ? "long" : "ordinary"} title`, async ({ page }) => {
  await open(page, { extra: 4, signal: "A long inspection outcome with retained evidence", signalTitle: longTitle ? "UnbrokenStatusContextHeading".repeat(5) : "Updated" });
  const row = page.locator('.cx-row[data-cx-id="r0"]');
  await expect(row.locator('.cx-hidden-fields')).toHaveText("+4 columns");
  const geometry = await row.evaluate(element => {
    const button = element.querySelector('.cx-hidden-fields'), disclosure = button.getBoundingClientRect();
    const context = element.querySelectorAll('.cx-phone-field');
    const last = context[context.length - 1].querySelector('.cx-phone-value').getBoundingClientRect();
    const line = element.querySelector('.cx-phone-fields').getBoundingClientRect();
    const title = context[context.length - 1].querySelector('.cx-phone-field-title');
    return { disclosure: (disclosure.top + disclosure.bottom) / 2, context: (last.top + last.bottom) / 2,
      inLast: context[context.length - 1].contains(button),
      titleHeight: title.getBoundingClientRect().height, titleLine: parseFloat(getComputedStyle(title).lineHeight),
      visible: disclosure.width > 0 && disclosure.right <= line.right + 1 && disclosure.left >= line.left - 1 };
  });
  expect(Math.abs(geometry.disclosure - geometry.context)).toBeLessThanOrEqual(2);
  expect(geometry.inLast).toBe(true);
  expect(geometry.visible).toBe(true);
  if (longTitle) expect(geometry.titleHeight).toBeGreaterThan(geometry.titleLine + 1);
  else expect(geometry.titleHeight).toBeLessThanOrEqual(geometry.titleLine + 1);
});

test("the phone disclosure keeps its whole label in a narrow identity cell", async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 844 });
  const text = (id, title, extra) => ({ id, title, kind: "text", ...extra });
  const view = { protocol: "canopyx/2", type: "grid", id: "narrow", label: "Servers", pageSize: 100, selection: "none", source: { kind: "inline" },
    columns: [text("name", "Name"), text("state", "Status", { priority: "essential", presenter: { kind: "state", tones: { "Needs attention": "warning" } } }),
      text("owner", "Owner"), text("region", "Region"), text("os", "System"), text("site", "Site")],
    rows: [{ id: "r0", cells: { name: "srv-01", state: "Needs attention", owner: "Operations", region: "Europe", os: "Windows Server", site: "Warsaw" } }] };
  await page.route("http://canopyx.test/narrow", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/narrow");
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.ready); await nextFrames(page);
  const chip = page.locator(".cx-row .cx-hidden-fields");
  await expect(chip).toHaveText("+2 columns");
  expect(await chip.evaluate(button => {
    const text = document.createRange(); text.selectNodeContents(button);
    return text.getBoundingClientRect().right - button.closest(".cx-phone-field").getBoundingClientRect().right;
  })).toBeLessThanOrEqual(0.5);
});

test("same-named phone records expose their next priority context without author-hidden fields", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const columns = [{ id: "check", title: "Check", kind: "text", rowHeader: true, width: 180 },
    { id: "outcome", title: "Outcome", kind: "text", priority: 1 },
    { id: "domain", title: "Domain", kind: "text", priority: 2 },
    { id: "area", title: "Area", kind: "text", priority: 3 },
    { id: "evidence", title: "Evidence", kind: "text", priority: "optional" },
    { id: "internal", title: "Not in this view", kind: "text", hidden: true, priority: 0 }];
  const view = { protocol: "canopyx/2", type: "grid", id: "contexts", label: "Checks", rowHeight: 32, pageSize: 100, selection: "none",
    source: { kind: "inline" }, columns, rows: ["first.example.test", "second.example.test"].map((domain, i) => ({ id: "r" + i,
      cells: { check: "EDNS support", outcome: "Error", domain, area: "DNS", evidence: "Observed response", internal: "Hidden detail" } })) };
  await page.route("http://canopyx.test/context", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto("http://canopyx.test/context");
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.ready);
  for (const [index, domain] of ["first.example.test", "second.example.test"].entries()) {
    const row = page.locator(`.cx-row[data-cx-id="r${index}"]`);
    await expect(row.locator(".cx-phone-fields")).toContainText(domain);
    await expect(row.locator(".cx-phone-value").first()).toHaveAttribute("title", domain);
    await expect(row.locator(".cx-phone-fields")).not.toContainText("Hidden detail");
    await expect(row.locator(".cx-hidden-fields")).toHaveText("+1 column");
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("phone disclosure uses the existing localized plural catalogue", async ({ page }) => {
  await open(page, { extra: 2, lang: "pl", labels: { hiddenColumns: "[one]+{count} kolumna[few]+{count} kolumny[other]+{count} kolumn" } });
  await expect(page.locator('.cx-row[data-cx-id="r0"] .cx-hidden-fields')).toHaveText("+2 kolumny");
});

test("leaving measured phone rows restores the fixed extent and a visible desktop anchor", async ({ page }) => {
  await open(page);
  const grid = page.locator('.cx-grid');
  await grid.evaluate(element => element.scrollTop = element.scrollHeight);
  await nextFrames(page); await nextFrames(page);
  await page.setViewportSize({ width: 1000, height: 844 });
  await expect(page.locator('.cx-data-grid')).not.toHaveClass(/cx-phone/);
  await nextFrames(page); await nextFrames(page);
  expect(await page.locator('.cx-canvas').evaluate(element => element.offsetHeight)).toBe(40 * 32);
  await expect(page.locator('.cx-phone-fields')).toHaveCount(0);
  await expect(page.locator('.cx-row[data-cx-id="r39"]')).toBeVisible();
  expect(await page.locator('.cx-row[data-cx-id="r39"]').evaluate(element => element.offsetHeight)).toBe(32);
});

test("a short scalar gives second-line room to a longer essential status pill", async ({ page }) => {
  await open(page, { signal: "Needs investigation" });
  const signal = page.locator('.cx-row[data-cx-id="r0"] .cx-phone-value').nth(1);
  await expect(signal).toHaveText("Needs investigation");
  await expect(signal).not.toHaveAttribute("tabindex");
  await expect(page.locator('.cx-row[data-cx-id="r0"] .cx-phone-value').first()).not.toHaveAttribute("tabindex");
  expect(await signal.evaluate(element => [...element.querySelectorAll('*')].every(child => child.scrollWidth <= child.clientWidth + 1))).toBe(true);
});

test("long phone status chips wrap completely within original and recycled record lines", async ({ page }) => {
  const signal = "Needs confirmation from the regional operations and service delivery review team";
  await open(page, { signal, signalTitle: "UnbrokenStatusContextHeading".repeat(5), extra: 4 });
  for (const id of ["r0", "r39"]) {
    if (id === "r39") await page.locator(".cx-grid").evaluate(grid => { grid.scrollTop = grid.scrollHeight; });
    const row = page.locator(`.cx-row[data-cx-id="${id}"]`), value = row.locator(".cx-phone-value").nth(1);
    await expect(value).toHaveText(signal);
    await expect(value).toHaveAttribute("title", signal);
    const geometry = await value.evaluate(element => {
      const pill = element.querySelector(".p-pill"), field = element.parentElement, box = pill.getBoundingClientRect();
      const text = document.createRange(); text.selectNodeContents(pill);
      return { pillWidth: pill.clientWidth, pillContent: pill.scrollWidth, height: pill.clientHeight, fullHeight: pill.scrollHeight,
        lines: new Set([...text.getClientRects()].map(rect => Math.round(rect.top))).size, viewport: element.clientWidth, content: element.scrollWidth,
        right: box.right, fieldRight: field.getBoundingClientRect().right, page: document.documentElement.scrollWidth };
    });
    expect(geometry.pillContent).toBeLessThanOrEqual(geometry.pillWidth + 1);
    expect(geometry.content).toBeLessThanOrEqual(geometry.viewport + 1);
    expect(geometry.fullHeight).toBeLessThanOrEqual(geometry.height + 1);
    expect(geometry.lines).toBeGreaterThan(1);
    expect(geometry.right).toBeLessThanOrEqual(geometry.fieldRight + 1);
    expect(geometry.page).toBeLessThanOrEqual(390);
    await expect(row.locator(".cx-hidden-fields")).toHaveText("+4 columns");
  }
});

const target = "directory-replication-apac-production-01.region.example.com";
for (const kind of ["plain text", "link", "identifier"]) test("a long phone value uses a second line before it is cut: " + kind, async ({ page }) => {
  const presenter = { link: { kind: "link" }, identifier: { kind: "identifier", mono: true } }[kind];
  // The lines the text takes, the lines there is room for, and whether anything is cut.
  const lines = () => page.locator('.cx-row[data-cx-id="r0"] .cx-phone-value').nth(1).locator(":is(.cx-text,.p-link,.p-mono)").first().evaluate(text => {
    const range = document.createRange(); range.selectNodeContents(text);
    const height = parseFloat(getComputedStyle(text).lineHeight) || text.clientHeight / 2;
    return { taken: new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size, room: Math.round(text.clientHeight / height),
      cut: text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1 };
  });
  await open(page, { extra: 1, signal: target, signalTitle: "Target", chip: false, presenter });
  expect(await lines()).toEqual({ taken: 2, room: 2, cut: false });
  await open(page, { extra: 1, signal: (target + "/").repeat(6), signalTitle: "Target", chip: false, presenter });
  expect(await lines()).toMatchObject({ room: 2, cut: true });
});

test("a long monospaced text keeps its line breaks and its four lines on a phone card", async ({ page }) => {
  await open(page, { extra: 1, signal: "one\ntwo\nthree", signalTitle: "Log", chip: false, presenter: { kind: "longText", mono: true } });
  const text = page.locator('.cx-row[data-cx-id="r0"] .cx-phone-value .cx-wrapped-text');
  expect(await text.evaluate(element => ({ space: getComputedStyle(element).whiteSpaceCollapse, lines: Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight)) })))
    .toEqual({ space: "preserve", lines: 3 });
});
