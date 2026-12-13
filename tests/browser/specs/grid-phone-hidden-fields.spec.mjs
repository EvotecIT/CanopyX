// Phone layout: context fields stay visible and any remaining fields share one disclosure as rows are recycled.
import { pinTestFont } from "./visual-font.mjs";
import { test, expect } from "@playwright/test";
import path from "node:path";
import { viewPage, nextFrames } from "./support.mjs";

// Stable glyph metrics keep width and projection contracts independent of installed platform fonts.
test.beforeEach(async ({ page }) => { await pinTestFont(page); });

const columns = [
  { id: "name", title: "Name", kind: "text", width: 240, sortable: true },
  { id: "state", title: "State", kind: "text", width: 140, sortable: true },
  { id: "amount", title: "Amount", kind: "number", width: 140, sortable: true },
  { id: "note", title: "Note", kind: "text", width: 240, hidden: true },
  { id: "owner", title: "Owner", kind: "text", priority: "optional" },
  { id: "region", title: "Region", kind: "text", priority: "optional" }
];
const rows = Array.from({ length: 40 }, (_, i) => ({
  id: "r" + i,
  cells: { name: i === 1 ? "server-01.branch-office.production-region.internal.corp.example.com" : "server-" + String(i).padStart(2, "0"), state: i % 3 ? "Pass" : "Fail", amount: i % 5, note: "Note " + i }
}));

// A host renderer draws the first cell into the fresh element it gets on every paint.
const NAME_RENDERER = "<script>CanopyX.configure(\"phone\",{renderers:{name(row,element){const text=document.createElement(\"span\");text.className=\"cx-text\";text.textContent=row.cells.name;element.appendChild(text);return true;}}});</script></head>";

async function open(page, patch = {}, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  const { firstPresenter, renderer, ...rest } = patch;
  const view = { protocol: "canopyx/2", type: "grid", id: "phone", label: "Servers", pageSize: 10, selection: "single", search: true, source: { kind: "inline" }, columns: structuredClone(columns), rows, ...rest };
  if (firstPresenter) view.columns[0].presenter = firstPresenter;
  let html = viewPage(view);
  if (renderer) html = html.replace("</head>", NAME_RENDERER);
  await page.route("http://canopyx.test/phone", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/phone");
  await api(page, grid => grid.ready);
  await settle(page);
}
const api = (page, run) => page.locator("[data-canopyx-host]").evaluate((host, source) => eval(source)(host.canopyx), run.toString());
const setQuery = (page, query) => page.locator("[data-canopyx-host]").evaluate((host, value) => host.canopyx.setQuery(value), query);
async function settle(page) { await nextFrames(page); await nextFrames(page); }
async function capture(page, name) { if (process.env.CANOPYX_EVIDENCE) await page.screenshot({ path: path.join(process.env.CANOPYX_EVIDENCE, name + ".png") }); }

/** For each rendered record row: how many affordances its first cell holds, their text, and the record they open. */
function affordances(page) {
  return page.evaluate(() => [...document.querySelectorAll(".cx-row[data-cx-id]")].map(row => {
    const buttons = [...row.querySelectorAll(".cx-hidden-fields")];
    return { id: row.getAttribute("data-cx-id"), count: buttons.length, inFirstCell: buttons.every(button => button.closest(".cx-cell") === row.firstElementChild),
      text: buttons.map(button => button.textContent).join(" "), record: buttons.map(button => button.dataset.cxRecord).join(" ") };
  }));
}
// The one disclosure counts only view fields absent from both the main cells and the quiet context line.
async function expectOnePerRow(page, text) {
  const context = await page.locator(".cx-row[data-cx-id]").first().locator(".cx-phone-field").count();
  const count = columns.filter(column => !column.hidden).length - await page.locator(".cx-hcell").count() - context;
  text ??= "+" + count + " column" + (count === 1 ? "" : "s");
  const list = await affordances(page);
  expect(list.length).toBeGreaterThan(0);
  if (text === "+0 columns") {
    expect(list).toEqual(list.map(row => ({ id: row.id, count: 0, inFirstCell: true, text: "", record: "" })));
    return;
  }
  expect(list).toEqual(list.map(row => ({ id: row.id, count: 1, inFirstCell: true, text, record: row.id })));
}

for (const variant of ["text", "presenter", "renderer", "reporting"]) {
  test("hidden fields stay one per row across repeated query changes (" + variant + " first column)", async ({ page }) => {
    await open(page, variant === "presenter" ? { firstPresenter: { kind: "identifier" } } : variant === "renderer" ? { renderer: true } : variant === "reporting" ? { reporting: {} } : {});
    await expectOnePerRow(page);
    const queries = [{ search: "server" }, { search: "server", sort: [{ column: "amount", direction: "asc" }] },
      { filters: [{ column: "state", operator: "eq", values: ["Pass"] }] }, { search: "1" }, { search: "" }, { sort: [{ column: "name", direction: "desc" }] }];
    for (const query of queries) {
      await setQuery(page, query);
      await settle(page);
      await expectOnePerRow(page);
    }
    const search = page.getByRole("searchbox").first();
    for (const text of ["server-1", "server-2", "server"]) {
      await search.fill(text);
      await expect.poll(() => api(page, grid => grid.getQuery()?.search)).toBe(text);
      await settle(page);
      await expectOnePerRow(page);
    }
  });
}

test("hidden fields stay one per row while paging forward and back", async ({ page }) => {
  await open(page, { presentation: "paged", pageLength: 10 });
  await expectOnePerRow(page);
  for (let index = 0; index < 3; index++) {
    await page.getByRole("button", { name: "Next page", exact: true }).click();
    await expect.poll(() => api(page, grid => grid.getPaging().pageIndex)).toBe(index + 1);
    await settle(page);
    await expectOnePerRow(page);
  }
  await api(page, grid => grid.goToPage(0));
  await settle(page);
  await expectOnePerRow(page);
  expect((await affordances(page))[0].id).toBe("r0");
});

test("hidden fields stay one per row while sorting from the header", async ({ page }) => {
  await open(page, { presentation: "paged", pageLength: 10 });
  const sort = page.locator('.cx-hcell[data-cx-column="name"] .cx-sort');
  for (const direction of ["asc", "desc", null, "asc", "desc"]) {
    await sort.click();
    const header = page.locator('.cx-hcell[data-cx-column="name"]');
    if (direction) await expect(header).toHaveAttribute("data-cx-sort", direction);
    else await expect(header).not.toHaveAttribute("data-cx-sort", /./);
    await settle(page);
    await expectOnePerRow(page);
  }
});

test("hidden fields stay one per row across theme switches", async ({ page }) => {
  await open(page);
  const host = page.locator("[data-canopyx-host]");
  for (const theme of ["dark", "light", "dark"]) {
    await host.evaluate((element, value) => element.setAttribute("data-cx-theme", value), theme);
    await api(page, grid => grid.refresh());
    await settle(page);
    await expectOnePerRow(page);
    await api(page, grid => grid.setQuery({ search: "server" }));
    await api(page, grid => grid.setQuery({ search: "" }));
    await settle(page);
    await expectOnePerRow(page);
  }
});

test("hidden fields stay one per row while scrolling recycles rows", async ({ page }) => {
  const many = Array.from({ length: 200 }, (_, i) => ({ id: "s" + i, cells: { name: "host-" + String(i).padStart(3, "0"), state: "Pass", amount: i % 5, note: "Note " + i } }));
  await open(page, { rows: many });
  await expectOnePerRow(page);
  const grid = page.locator(".cx-data-grid .cx-grid");
  for (const top of [2000, 6000, 1000, 0, 4000]) {
    await grid.evaluate((element, value) => { element.scrollTop = value; }, top);
    await settle(page);
    await expectOnePerRow(page);
  }
});
test("hidden fields follow the phone breakpoint in both directions", async ({ page }) => {
  await open(page, { presentation: "paged", pageLength: 10 });
  const count = async () => (await affordances(page)).reduce((sum, row) => sum + row.count, 0);
  for (let round = 0; round < 2; round++) {
    await page.setViewportSize({ width: 1000, height: 844 });
    await expect.poll(() => page.locator(".cx-data-grid").evaluate(element => element.classList.contains("cx-phone"))).toBe(false);
    await settle(page);
    expect(await count()).toBe(0);
    await api(page, grid => grid.nextPage());
    await settle(page);
    expect(await count()).toBe(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.locator(".cx-data-grid").evaluate(element => element.classList.contains("cx-phone"))).toBe(true);
    await settle(page);
    await expectOnePerRow(page);
    await api(page, grid => grid.goToPage(0));
    await settle(page);
    await expectOnePerRow(page);
  }
});

// Normal context moves below the identity; residual disclosure never competes for the primary line.
test("phone fitting puts long context and residual disclosure below the identity without horizontal overflow", async ({ page }) => {
  const names = ["web-01.branch.contoso", "db-02.branch.contoso", "mail-03.branch.contoso", "file-04.branch.contoso"];
  await open(page, {
    columns: [
      { id: "name", title: "Name", kind: "text", sortable: true },
      { id: "detail", title: "Detail", kind: "text" },
      ...["state", "owner", "region", "source"].map(id => ({ id, title: id, kind: "text", priority: "optional" }))
    ],
    rows: names.map((name, i) => ({ id: "r" + i, cells: { name, detail: "Replication healthy across every site link " + i,
      state: "Pass", owner: "Team " + i, region: "North", source: "Snapshot" } }))
  });
  await capture(page, "phone-fit-context-390");
  for (const [index, name] of names.entries()) {
    const row = page.locator(`.cx-row[data-cx-id="r${index}"]`);
    await expect(row.locator('.cx-phone-primary')).toHaveText(name);
    await expect(row.locator('.cx-phone-primary .cx-hidden-fields')).toHaveCount(0);
    await expect(row.locator('.cx-phone-fields')).toContainText("Replication healthy");
    await expect(row.locator('.cx-phone-value').first()).toHaveAttribute("title", "Replication healthy across every site link " + index);
    await expect(row.locator('.cx-hidden-fields')).toHaveText("+3 columns");
  }
  expect(await page.locator(".cx-data-grid .cx-grid").evaluate(grid => grid.scrollWidth <= grid.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const theme of ["light", "dark"]) {
  for (const selected of [false, true]) test("phone identifier and secondary text yield before the disclosure label (" + theme + ", selection " + selected + ")", async ({ page }) => {
    await open(page, { columns: [
      { id: "name", title: "Record", kind: "text", rowHeader: true, width: 180, presenter: { kind: "identifier", mono: true }, priority: 0 },
      { id: "state", title: "State", kind: "text", width: 120, presenter: { kind: "state" }, priority: 1 },
      { id: "owner", title: "Owner", kind: "text", priority: "optional" },
      { id: "context", title: "Context", kind: "text", priority: "optional" },
      { id: "region", title: "Region", kind: "text", priority: "optional" }
    ], rows: [{ id: "r0", cells: { name: { value: "record-000", secondary: "example.test" }, state: { value: "Failing", tone: "danger" }, owner: "Operations", context: "Zone A", region: "North" } }],
    selection: selected ? "multiple" : "none", reporting: selected ? { selectionControls: true } : undefined });
    await expect(page.locator('.cx-row[data-cx-id="r0"] .cx-cell > .cx-content, .cx-row[data-cx-id="r0"] .cx-phone-primary > .cx-content')).toHaveCount(selected ? 1 : 0);
    await page.locator("[data-canopyx-host]").evaluate((element, value) => element.setAttribute("data-cx-theme", value), theme);
    const button = page.locator('.cx-hidden-fields');
    await expect(button).toHaveText("+1 column");
    await expect(page.locator('.cx-row[data-cx-id="r0"] .cx-cell').first()).toHaveAttribute("title", "record-000");
  });

  test("phone scroll layout preserves the preferred identity beside essential fields (" + theme + ")", async ({ page }) => {
    await open(page, { layout: { mode: "scroll" }, columns: [
      { id: "name", title: "Common name", kind: "text", rowHeader: true, width: 260 },
      { id: "days", title: "Days", kind: "number", priority: 1, fixed: true, width: 100 },
      { id: "signal", title: "Signal", kind: "text", priority: 1, fixed: true, width: 120 },
      { id: "detail", title: "Detail", kind: "text", width: 240 }
    ], rows: [{ id: "r0", cells: { name: "service.branch.production.example.com".repeat(3), days: 7, signal: "Expires 0-7d", detail: "Evidence" } }], selection: "none" });
    await page.locator("[data-canopyx-host]").evaluate((element, value) => element.setAttribute("data-cx-theme", value), theme);
    const geometry = await page.evaluate(() => { const grid = document.querySelector('.cx-data-grid .cx-grid'); return {
      mode: document.querySelector('[data-canopyx-host]').canopyx.getLayout().mode,
      width: document.querySelector('.cx-row[data-cx-id="r0"] .cx-cell').getBoundingClientRect().width,
      lineHeight: document.querySelector('.cx-row[data-cx-id="r0"] .cx-text').getBoundingClientRect().height,
      scroll: grid.scrollWidth > grid.clientWidth }; });
    expect(geometry.mode).toBe("scroll");
    expect(geometry.width).toBeGreaterThanOrEqual(260);
    expect(geometry.lineHeight).toBeLessThan(24);
    expect(geometry.scroll).toBe(true);
  });

  test("phone disclosure names only this view's responsive fields and preserves essential values (" + theme + ")", async ({ page }) => {
    const viewcolumns = [
      { id: "name", title: "Common name", kind: "text", rowHeader: true, width: 260 },
      { id: "days", title: "Days", kind: "number", priority: 1 },
      { id: "signal", title: "Signal", kind: "text", priority: 1, presenter: { kind: "enum", tones: { "Expires 0-7d": "warning" } } },
      { id: "owner", title: "Owner", kind: "text", priority: "optional" },
      { id: "note", title: "Note", kind: "text", priority: "optional" },
      ...Array.from({ length: 56 }, (_, i) => ({ id: "hidden" + i, title: "Outside view " + i, kind: "text", hidden: true }))
    ];
    const name = "very-long-service.branch.production.example.com";
    await open(page, { columns: viewcolumns, rows: [{ id: "r0", cells: { name, days: 7, signal: "Expires 0-7d", owner: "Operations", note: "Evidence" } }], selection: "none" });
    await page.locator("[data-canopyx-host]").evaluate((element, value) => element.setAttribute("data-cx-theme", value), theme);
    await expectOnePerRow(page, "+2 columns");
    const button = page.getByRole("button", { name: "+2 columns: Owner, Note", exact: true });
    await expect(button).toHaveAttribute("title", "Owner, Note");
    await expect(page.locator('.cx-row[data-cx-id="r0"] .cx-cell').first()).toHaveAttribute("title", name);
    const geometry = await page.evaluate(() => {
      const grid = document.querySelector('.cx-data-grid .cx-grid');
      return { scroll: grid.scrollWidth > grid.clientWidth + 1, essential: [...document.querySelectorAll('.cx-row[data-cx-id="r0"] .cx-phone-value')].map(cell => ({ text: cell.textContent, clipped: [...cell.querySelectorAll('*')].some(node => node.scrollWidth > node.clientWidth + 1) })) };
    });
    expect(geometry.essential.map(cell => cell.text)).toEqual(["7", "Expires 0-7d"]);
    expect(geometry.essential.every(cell => !cell.clipped)).toBe(true);
    expect(geometry.scroll).toBe(false);
    await capture(page, "view-fields-essential-" + theme + "-390");
    await button.click();
    await expect(page.locator('dialog.cx-drawer')).toBeVisible();
  });

  test("phone first column contains a long identity beside the remaining disclosure (" + theme + ")", async ({ page }) => {
    await open(page, { presentation: "paged", pageLength: 10 });
    await page.locator("[data-canopyx-host]").evaluate((element, value) => element.setAttribute("data-cx-theme", value), theme);
    for (const search of ["server", "", "server", ""]) await setQuery(page, { search });
    await settle(page);
    const geometry = await page.locator('.cx-row[data-cx-id="r1"] .cx-cell').first().evaluate(cell => {
      const text = cell.querySelector(".cx-text"), button = cell.querySelector(".cx-hidden-fields");
      const box = cell.getBoundingClientRect(), textBox = text.getBoundingClientRect(), buttonBox = button.getBoundingClientRect();
      const style = getComputedStyle(text);
      const range=document.createRange();range.selectNodeContents(text);
      return { lines:new Set([...range.getClientRects()].filter(r=>r.bottom<=textBox.bottom+1).map(r=>Math.round(r.top))).size, overflow: style.textOverflow, textWidth: textBox.width,
        buttonWidth: buttonBox.width, buttonContent: button.scrollWidth, cellWidth: box.width, buttonInside: buttonBox.top >= textBox.bottom - 0.5 && buttonBox.right <= box.right + 0.5 };
    });
    expect(geometry.lines).toBe(2);
    await expect(page.locator('.cx-row[data-cx-id="r1"] .cx-cell').first()).toHaveAttribute("title", rows[1].cells.name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(geometry.overflow).toBe("ellipsis");
    expect(geometry.textWidth).toBeGreaterThan(120);
    expect(geometry.buttonWidth).toBeLessThanOrEqual(geometry.buttonContent + 1);
    expect(geometry.buttonWidth).toBeLessThan(110);
    expect(geometry.buttonWidth).toBeLessThan(geometry.cellWidth / 2);
    expect(geometry.buttonInside).toBe(true);
    await capture(page, "phone-hidden-fields-" + theme + "-390");
  });
}

test("a context field without a value leaves out its title while its row is recycled and updated", async ({ page }) => {
  const some = Array.from({ length: 40 }, (_, i) => ({ id: "r" + String(i).padStart(2, "0"), cells: { name: "server-" + i, owner: i % 2 ? "Platform" : null, region: i % 4 ? "North" : { value: null, text: "" } } }));
  await open(page, { rows: some, pageSize: 40, columns: [columns[0], columns[4], { ...columns[5], presenter: { kind: "identifier" } }] }, 390);
  const shown = () => page.evaluate(() => [...document.querySelectorAll(".cx-row[data-cx-id]")].flatMap(row => [...row.querySelectorAll(".cx-phone-field")]
    .filter(field => field.getClientRects().length).map(field => ({ id: row.dataset.cxId, title: field.querySelector(".cx-phone-field-title").textContent, text: field.querySelector(".cx-phone-value").textContent }))));
  let fields = await shown();
  expect(fields.length).toBeGreaterThan(0);
  expect(fields.filter(field => !field.text.trim())).toEqual([]);
  await capture(page, "phone-empty-context");
  await page.locator(".cx-data-grid .cx-grid").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await settle(page);
  expect((await shown()).filter(field => !field.text.trim())).toEqual([]);
  // A value that arrives later brings its title back.
  const id = (await page.locator(".cx-row[data-cx-id]").evaluateAll(list => list.map(row => row.dataset.cxId))).find(value => Number(value.slice(1)) % 2 === 0);
  await page.locator("[data-canopyx-host]").evaluate((host, id) => host.canopyx.updateRows([{ id, cells: { owner: "Security" } }]), id);
  await expect.poll(async () => (await shown()).some(field => field.id === id && field.text.includes("Security"))).toBe(true);
});
