import { test, expect } from "@playwright/test";
import { viewPage, nextFrames, settleOverlayMotion } from "./support.mjs";

// A record field may be titled like its section. Every value must still sit with its own label: beside it, or right below it
// in a narrow drawer, on screen and on paper.
const values = { reporting: "Reporting", lastReport: "2026-09-20 20:35", daysSince: "0.5", lastSync: "2026-09-20 15:33", role: "Server" };
const titles = { reporting: "Reporting", lastReport: "Last report", daysSince: "Days since report", lastSync: "Last sync", role: "Role" };
const ids = Object.keys(values), columns = ids.map(id => ({ id, title: titles[id], kind: "text" }));
const named = fields => [{ id: "main", label: "reporting ", fields }];
const base = { protocol: "canopyx/2", id: "computers", label: "Computers", rowHeight: 30, pageSize: 100, selection: "none", source: { kind: "inline" } };
const name = { id: "name", title: "Computer", kind: "text" };
const views = {
  "declared section": { ...base, type: "grid", columns: [name, ...columns], record: { sections: named(ids) }, rows: [{ id: "a", cells: { name: "ams-fs0233", ...values } }] },
  "section by column": { ...base, type: "grid", columns: [name, ...columns.map(column => ({ ...column, section: "Reporting" }))], record: {}, rows: [{ id: "a", cells: { name: "ams-fs0233", ...values } }] },
  "record fields": { ...base, type: "grid", columns: [name], record: { fields: ids.map(id => ({ id, title: titles[id], section: "Reporting" })) }, rows: [{ id: "a", cells: { name: "ams-fs0233" }, fields: values }] },
  "details the host loads": { ...base, type: "grid", columns: [name], record: { source: { kind: "host" }, fields: ids.map(id => ({ id, title: titles[id] })), sections: named(ids) }, rows: [{ id: "a", cells: { name: "ams-fs0233" } }] },
  "nested section": { ...base, type: "grid", columns: [name, ...columns], record: { sections: [{ id: "outer", label: "Computer", fields: ["name"], sections: named(ids) }] },
    rows: [{ id: "a", cells: { name: "ams-fs0233", ...values } }] },
  "named field last": { ...base, type: "grid", columns: [name, ...columns], record: { sections: named([...ids.slice(1), "reporting"]) }, rows: [{ id: "a", cells: { name: "ams-fs0233", ...values } }] },
  "tree": { ...base, type: "view", columns: [name, ...columns], record: { sections: named(ids) }, roots: [{ id: "a", label: "ams-fs0233", cells: { name: "ams-fs0233", ...values } }] }
};
async function open(page, view, dir = "ltr") {
  const loader = view.record?.source?.kind === "host"
    ? `loadRecord: () => Promise.resolve({ protocol: "canopyx/2", type: "gridRecord", view: "computers", id: "a", fields: ${JSON.stringify(values)} }),`
    : "";
  const options = `{ ${loader} recordSections: { report: (_, element) => { element.textContent = "Reporting summary"; } } }`;
  const html = viewPage(view).replace('<html lang="en"', '<html lang="en" dir="' + dir + '"').replace('<body class="cx-page">', '<body class="cx-page"><script>CanopyX.configure("computers", ' + options + ');</script>');
  await page.route("http://canopyx.test/labels", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/labels");
  await page.waitForSelector("[data-cx-ready]");
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.openRecord("a"));
  await expect(page.locator("dialog.cx-drawer")).toBeVisible();
  await expect(page.locator('dialog.cx-drawer dd[data-cx-field="role"]')).toHaveText("Server");
  await settleOverlayMotion(page.locator("dialog.cx-drawer"));
  await expect(page.locator("dialog.cx-drawer")).toHaveAttribute("data-phone", String(page.viewportSize().width < 640));
  await nextFrames(page);
}
/** Each value's text with the label a reader sees for it: the closest one on its line, else the closest above it. */
const read = list => list.evaluateAll(lists => lists.flatMap(list => {
  const box = element => element.getBoundingClientRect();
  const terms = [...list.querySelectorAll(":scope > dt")].filter(term => box(term).width > 2).map(term => [term.textContent, box(term)]);
  return [...list.querySelectorAll(":scope > dd")].map(value => {
    const rect = box(value), line = terms.filter(([, term]) => term.top < rect.bottom - 4 && term.bottom > rect.top + 4);
    const above = terms.filter(([, term]) => term.bottom <= rect.top + 2).sort((a, b) => b[1].bottom - a[1].bottom);
    const side = line.find(([, term]) => getComputedStyle(list).direction === "rtl" ? term.left >= rect.right - 1 : term.right <= rect.left + 1);
    return [(side || above[0])?.[0] ?? null, value.textContent];
  });
}));
const expected = order => order.map(id => [titles[id], values[id]]);
const order = key => key === "named field last" ? [...ids.slice(1), "reporting"] : ids;
const fields = page => page.locator("dialog.cx-drawer .cx-record-fields");

for (const [key, view] of Object.entries(views)) {
  for (const width of [1440, 390]) test(`every value keeps its label (${key}, ${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, view);
    expect((await read(fields(page))).filter(([, value]) => Object.values(values).includes(value))).toEqual(expected(order(key)));
  });
}

test("every value keeps its label right to left and on the printed record", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, views["declared section"], "rtl");
  expect(await read(fields(page))).toEqual(expected(ids));
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator("dialog.cx-drawer").getByRole("button", { name: "Record actions" }).click();
  await page.getByRole("menuitem", { name: "Print record" }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".cx-record-print")).toBeVisible();
  expect(await read(page.locator(".cx-record-print .cx-record-fields"))).toEqual(expected(ids));
});

test("a repeated property label returns when the reader shows the other empty field", async ({ page }) => {
  const original = views["declared section"];
  const view = { ...original, record: { sections: [
    { id: "main", label: "Reporting", fields: ["lastReport", "reporting"] },
    { id: "rest", label: "Rest", fields: ids.slice(2) }
  ] }, rows: [{ id: "a", cells: { ...original.rows[0].cells, lastReport: "" } }] };
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, view);
  const section = page.locator('[data-cx-section="main"]');
  const list = section.locator("dl"), toggle = page.locator("dialog.cx-drawer .cx-record-empty");
  const expectOnlyField = async () => {
    await expect(section.getByRole("term")).toHaveText("Reporting");
    const [bounds, value] = await Promise.all([list.boundingBox(), section.locator("dd").boundingBox()]);
    expect(value.x - bounds.x).toBeLessThan(40);
    expect(value.width).toBeGreaterThan(bounds.width * .8);
  };

  await expectOnlyField();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await read(list)).toEqual([["Last report", "—"], ["Reporting", "Reporting"]]);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expectOnlyField();
  expect(await read(page.locator('[data-cx-section="rest"] dl'))).toEqual(expected(ids.slice(2)));
});

test("a collection keeps its title when visible content precedes it", async ({ page }) => {
  const original = views["declared section"];
  const collection = { records: { columns: [name], rows: [{ id: "backup", cells: { name: "Backup server" } }] } };
  const view = { ...original, record: {
    fields: [{ id: "reports", title: "Reports" }, { id: "servers", title: "Servers" }],
    sections: [
      { id: "reports", label: "Reports", fields: ["lastReport", "reports"] },
      { id: "servers", label: "Servers", renderer: "report", fields: ["servers"] },
      { id: "reporting", label: "Reporting", renderer: "report", fields: ["reporting"] },
      { id: "rest", label: "Rest", fields: ids.slice(2) }
    ]
  }, rows: [{
    id: "a", cells: { ...original.rows[0].cells, lastReport: "" }, fields: { reports: collection, servers: collection }
  }] };
  await open(page, view);
  const reports = page.locator('[data-cx-section="reports"]'), servers = page.locator('[data-cx-section="servers"]');
  await expect(reports.getByText("Backup server")).toBeVisible();
  await expect(reports.getByText("Reports", { exact: true })).toHaveCount(1);
  await page.locator("dialog.cx-drawer .cx-record-empty").click();
  await expect(reports.getByText("Reports", { exact: true }).last()).toBeVisible();
  await expect(reports.getByText("Reports", { exact: true })).toHaveCount(2);
  await expect(servers.getByText("Reporting summary")).toBeVisible();
  await expect(servers.getByText("Servers", { exact: true })).toHaveCount(2);
  expect(await read(page.locator('[data-cx-section="reporting"] dl'))).toEqual([["Reporting", "Reporting"]]);
});
