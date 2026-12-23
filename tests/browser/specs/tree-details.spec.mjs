import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { exampleUrl, repo, viewPage } from "./support.mjs";

const asset = name => fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-" + name), "utf8");

const row = (page, id) => page.locator('.cx-row[data-cx-id="' + id + '"]');
const pane = page => page.locator("section.cx-details");
const title = page => pane(page).locator("h4").first();
const divider = page => page.locator(".cx-details-divider");
const focusedRow = page => page.evaluate(() => document.activeElement?.dataset?.cxId ?? null);
const api = (page, run, arg) => page.evaluate(([code, value]) => new Function("tree", "value", "return " + code)(document.querySelector("[data-canopyx-host]").canopyx, value), [run, arg]);

async function open(page, name = "tree-details.html") {
  await page.goto(exampleUrl(name));
  await expect(row(page, "warsaw")).toBeVisible();
}

// A tree whose details come from the host. Each request waits until the test answers it.
const hostView = { protocol: "canopyx/2", type: "view", id: "host", label: "Servers", source: { kind: "inline" }, rowHeight: 40, pageSize: 100, selection: "single", details: {},
  columns: [{ id: "name", title: "Name", kind: "text", width: 200 }], record: { fields: [{ id: "note", title: "Note" }], source: { kind: "host" } },
  roots: ["a", "b", "c"].map(id => ({ id, label: "Server " + id })) };
async function mount(page, view, host) {
  await open(page);
  await mountHere(page, view, host);
}
async function mountHere(page, view, host = false) {
  await page.evaluate(([view, loads]) => {
    document.querySelector("[data-canopyx-host]").canopyx.destroy();
    const host = document.createElement("div");
    host.className = "cx-host"; host.setAttribute("data-canopyx-host", ""); host.style.height = "600px";
    document.body.replaceChildren(host);
    window.requests = []; window.events = [];
    for (const name of ["canopyx:select", "canopyx:ready", "canopyx:error"]) host.addEventListener(name, event => window.events.push(name));
    CanopyX.createTreeGrid(host, { view, ...loads && { loadRecord: (request, { signal }) => new Promise((resolve, reject) => {
      const entry = { id: request.id, aborted: false, resolve, reject };
      window.requests.push(entry);
      signal.addEventListener("abort", () => { entry.aborted = true; reject(new DOMException("Cancelled", "AbortError")); });
    }) } });
  }, [view, host]);
  await expect(row(page, "a")).toBeVisible();
}
const openHost = page => mount(page, hostView, true);
const answer = (page, index, note) => page.evaluate(([at, text]) => {
  const entry = window.requests[at];
  entry.resolve({ protocol: "canopyx/2", type: "gridRecord", view: "host", id: entry.id, fields: { note: text } });
}, [index, note]);

test("a selected row shows its settings beside the tree", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("region", { name: "Settings", exact: true })).toContainText("Select a row to see its details.");
  await row(page, "waw-relay-01").click();
  await expect(title(page)).toHaveText("WAW-RELAY-01");
  const sheet = pane(page).locator(".cx-record-sheet");
  await expect(sheet.locator(".cx-record-sheet-h")).toHaveText(["Service", "Mail delivery", "History"]);
  await expect(sheet.getByRole("link", { name: "Configuration file" }).first()).toHaveAttribute("href", "https://example.com/relay/configuration");
  await expect(sheet).toContainText("After a restart");
  await expect(sheet).toContainText("Stored");
  await expect(page.locator("dialog")).toHaveCount(0);
  await row(page, "osl-spare").click();
  await expect(pane(page)).toContainText("There are no details to show.");
});

test("keyboard movement updates the pane and leaves the focus in the tree", async ({ page, browserName }) => {
  await open(page);
  await row(page, "warsaw").click();
  await expect(title(page)).toHaveText("Warsaw");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(title(page)).toHaveText("SMTP listener");
  expect(await focusedRow(page)).toBe("waw-relay-01-smtp");
  await expect(row(page, "waw-relay-01-smtp")).toHaveAttribute("aria-selected", "true");
  await expect(pane(page).locator("[aria-live=polite]").last()).toHaveText("Showing SMTP listener");
  await page.keyboard.press("Tab");
  await expect(divider(page)).toBeFocused();
  // WebKit on macOS moves to buttons with Alt+Tab, as Safari does without Full Keyboard Access.
  await page.keyboard.press(process.platform === "darwin" && browserName === "webkit" ? "Alt+Tab" : "Tab");
  expect(await page.evaluate(() => !!document.activeElement.closest(".cx-details"))).toBe(true);
  await page.keyboard.press("Escape");
  expect(await focusedRow(page)).toBe("waw-relay-01-smtp");
});

test("a newer selection cancels the request of the older one", async ({ page }) => {
  await openHost(page);
  await row(page, "a").click();
  await expect.poll(() => page.evaluate(() => window.requests?.length)).toBe(1);
  await row(page, "b").click();
  await expect.poll(() => page.evaluate(() => window.requests.map(item => item.id + item.aborted).join())).toBe("atrue,bfalse");
  await answer(page, 1, "Settings of b");
  await expect(pane(page)).toContainText("Settings of b");
  // The cancelled record is asked for again.
  await row(page, "a").click();
  await expect.poll(() => page.evaluate(() => window.requests.length)).toBe(3);
  await answer(page, 2, "Settings of a");
  await expect(pane(page)).toContainText("Settings of a");
  await expect(pane(page)).not.toContainText("Settings of b");
});

test("a failed request explains itself and can be retried", async ({ page }) => {
  await openHost(page);
  await row(page, "a").click();
  await expect.poll(() => page.evaluate(() => window.requests?.length)).toBe(1);
  await page.evaluate(() => window.requests[0].reject(new Error("offline")));
  await expect(pane(page).getByRole("alert")).toBeVisible();
  await pane(page).getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => page.evaluate(() => window.requests.length)).toBe(2);
  await answer(page, 1, "Settings of a");
  await expect(pane(page)).toContainText("Settings of a");
  await expect(pane(page).getByRole("alert")).toHaveCount(0);
});

test("the divider moves with the pointer and the keyboard within its limits", async ({ page }) => {
  await open(page);
  const width = () => pane(page).evaluate(element => element.getBoundingClientRect().width);
  const before = await width(), box = await divider(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + 200, { steps: 4 });
  await page.mouse.up();
  expect(Math.abs(before - 100 - await width())).toBeLessThan(3);
  await expect(divider(page)).toBeFocused();
  const now = Number(await divider(page).getAttribute("aria-valuenow"));
  await page.keyboard.press("ArrowLeft");
  await expect(divider(page)).toHaveAttribute("aria-valuenow", String(now + 2));
  await page.keyboard.press("Home");
  expect(await width()).toBeGreaterThanOrEqual(279);
  await page.keyboard.press("End");
  // The value it reports is the width it has, also with a wider divider and a narrow window.
  const full = page.viewportSize();
  await page.setViewportSize({ width: 760, height: 720 });
  await page.evaluate(() => document.querySelector(".cx-host").style.setProperty("--hfx-space-2", "20px"));
  await divider(page).press("End");
  const share = await page.evaluate(() => {
    const host = document.querySelector(".cx-host"), style = getComputedStyle(host);
    return document.querySelector(".cx-details").getBoundingClientRect().width / (host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) * 100;
  });
  expect(Math.abs(Number(await divider(page).getAttribute("aria-valuenow")) - share)).toBeLessThanOrEqual(1);
  expect(await page.locator(".cx-grid").evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(279);
  await page.evaluate(() => document.querySelector(".cx-host").style.removeProperty("--hfx-space-2"));
  await page.setViewportSize(full);
  expect(await page.locator(".cx-grid").evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(279);
  await divider(page).dblclick();
  expect(Math.abs(before - await width())).toBeLessThan(2);
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  await divider(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(divider(page)).toHaveAttribute("aria-valuenow", "57");
});

test("the pane hides, and its size, open state and node are saved and linked", async ({ page }) => {
  await open(page);
  await row(page, "osl-relay-01").click();
  await api(page, "tree.setDetails({ size: 40 })");
  await pane(page).getByRole("button", { name: "Hide details" }).click();
  await expect(pane(page)).toBeHidden();
  const toggle = page.getByRole("button", { name: "Show details" });
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // The state is written a moment after the last change.
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("canopyx:messaging") || "{}").details)).toEqual({ open: false, size: 40 });
  await page.reload();
  await expect(row(page, "osl-relay-01")).toHaveAttribute("aria-selected", "true");
  await expect(pane(page)).toBeHidden();
  expect(await api(page, "tree.getDetails()")).toEqual({ open: false, size: 40 });
  await page.getByRole("button", { name: "Show details" }).click();
  await expect(title(page)).toHaveText("OSL-RELAY-01");
  await api(page, "tree.resetView()");
  await expect.poll(() => api(page, "tree.getDetails()")).toEqual({ open: true, size: 55 });
  // A malformed size refuses the whole state.
  expect(await api(page, "tree.setState({ ...tree.getState(), details: { open: true, size: 5 } })")).toBe(false);
  // The address alone selects the node and shows it.
  const link = page.url();
  expect(link).toContain("#");
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("about:blank");
  await page.goto(link.replace(/#.*/, "#cx.messaging=warsaw/waw-relay-02"));
  await expect(title(page)).toHaveText("WAW-RELAY-02");
  // Also over a remembered state in which nothing is selected.
  await api(page, "tree.resetView()");
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("canopyx:messaging") || "{}").selection)).toEqual([]);
  await page.goto("about:blank");
  await page.goto(link.replace(/#.*/, "#cx.messaging=warsaw/waw-relay-02"));
  await expect(title(page)).toHaveText("WAW-RELAY-02");
});

test("Record details opens in the pane and follows no second window", async ({ page }) => {
  await open(page);
  await api(page, "tree.openDetails(value)", "waw-relay-02");
  await expect(title(page)).toHaveText("WAW-RELAY-02");
  await expect(title(page)).toBeFocused();
  await expect(row(page, "waw-relay-02")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator(".cx-details .cx-drawer")).toHaveCount(1);
});

test("on a phone the details open over the tree and Back returns to the row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(pane(page)).toBeHidden();
  await expect(divider(page)).toBeHidden();
  await row(page, "waw-relay-01").locator(".cx-exp").click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await row(page, "waw-relay-02").click();
  const sheet = page.getByRole("dialog", { name: "WAW-RELAY-02" });
  await expect(sheet).toContainText("Mail delivery");
  await sheet.getByRole("button", { name: "Back to Messaging servers" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect.poll(() => focusedRow(page)).toBe("waw-relay-02");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // Turning the phone docks the same record.
  await row(page, "waw-relay-02").click();
  await expect(sheet).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 700 });
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(title(page)).toHaveText("WAW-RELAY-02");
});

test("print writes the outline and the details of the selected row", async ({ page }) => {
  await open(page);
  await row(page, "waw-relay-01-queue").click();
  await expect(title(page)).toHaveText("Delivery queue");
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".cx-outline .cx-record-print")).toHaveCount(1);
  await expect(page.locator(".cx-outline .cx-record-print")).toBeVisible();
  await expect(page.locator(".cx-outline .cx-record-print")).toContainText("Messages older than this are returned to the sender.");
  await expect(pane(page)).toBeHidden();
});

test("removing the tree leaves nothing of the pane behind", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await open(page);
  await row(page, "waw-relay-01").click();
  await expect(title(page)).toHaveText("WAW-RELAY-01");
  await api(page, "tree.destroy()");
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await page.setViewportSize({ width: 500, height: 700 });
  await expect(page.locator(".cx-details,.cx-details-divider,.cx-details-docked")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a tree with several selected rows shows the focused one and keeps the selection", async ({ page }) => {
  await mount(page, { ...hostView, selection: "multiple" }, false);
  await row(page, "a").click();
  await expect(title(page)).toHaveText("Server a");
  await page.keyboard.press("ArrowDown");
  await expect(title(page)).toHaveText("Server b");
  await expect(row(page, "a")).toHaveAttribute("aria-selected", "true");
  await expect(row(page, "b")).toHaveAttribute("aria-selected", "false");
});

test("a link to another record moves the pane and the selection, with a way back", async ({ page }) => {
  const roots = [{ id: "a", label: "Server a", fields: { note: { value: "Its partner", ref: { id: "b" } } } }, { id: "b", label: "Server b", fields: { note: "Partner" } }];
  await mount(page, { ...hostView, record: { fields: [{ id: "note", title: "Note" }] }, roots }, false);
  await row(page, "a").click();
  await pane(page).getByText("Its partner").click();
  await expect(title(page)).toHaveText("Server b");
  await expect(row(page, "b")).toHaveAttribute("aria-selected", "true");
  await pane(page).getByRole("button", { name: /Back/ }).click();
  await expect(title(page)).toHaveText("Server a");
  await expect(row(page, "a")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("dialog")).toHaveCount(0);
});

test("a collection in the pane keeps its events out of the tree", async ({ page }) => {
  const records = { columns: [{ id: "name", title: "Name" }], rows: Array.from({ length: 30 }, (_, index) => ({ id: "r" + index, cells: { name: "Row " + index } })) };
  await mount(page, { ...hostView, record: { fields: [{ id: "note", title: "Note" }] }, roots: [{ id: "a", label: "Server a", fields: { note: { value: null, records } } }] }, false);
  await page.evaluate(() => { window.events.length = 0; });
  await row(page, "a").click();
  await expect(pane(page)).toContainText("Row 3");
  await page.waitForFunction(() => !document.querySelector(".cx-details [aria-busy=true]"));
  expect(await page.evaluate(() => window.events)).toEqual(["canopyx:select"]);
});

test("invalid details options leave a working tree and report the error", async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(async view => {
    const out = [];
    for (const details of [{ size: 10 }, { open: "yes" }, { label: " " }, { width: 40 }, null]) {
      const host = document.createElement("div"); host.className = "cx-host"; host.style.height = "300px"; document.body.append(host);
      host.addEventListener("canopyx:error", event => out.push(event.detail.error.message));
      const tree = CanopyX.createTreeGrid(host, { view: { ...view, details } }); await tree.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (host.querySelector(".cx-details") || tree.getDetails() !== null || !host.querySelector(".cx-row")) out.push("half done");
      tree.destroy();
    }
    return out;
  }, hostView);
  expect(seen).toEqual(Array(5).fill("CanopyX: invalid details options."));
});

test("a record address wins over the remembered row", async ({ page }) => {
  const view = { ...hostView, stateKey: "host", record: { fields: [{ id: "note", title: "Note" }], deepLink: true }, roots: ["a", "b"].map(id => ({ id, label: "Server " + id, fields: { note: "Note " + id } })) };
  await open(page);
  await page.evaluate(view => {
    const state = { version: 1, expanded: [], selection: [["a"]], columns: [{ id: "name", width: 200, hidden: false }], sort: null, filters: [], timeZone: "utc", pinTreeColumn: false, focus: null, anchor: null, details: { open: true, size: 45 } };
    sessionStorage.setItem("canopyx:" + view.stateKey, JSON.stringify(state));
    location.hash = "#record=host:b";
  }, view);
  await mountHere(page, view);
  await expect(title(page)).toHaveText("Server b");
  await expect(row(page, "b")).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => location.hash)).toContain("record=host:b");
});

test("a link to a node in a closed branch keeps its trail and focuses the title", async ({ page }) => {
  // The child is not loaded: its parent brings it when the link opens it.
  await open(page);
  await page.evaluate(() => { document.querySelector("[data-canopyx-host]").canopyx.destroy(); });
  await page.evaluate(view => {
    const host = document.createElement("div"); host.className = "cx-host"; host.setAttribute("data-canopyx-host", ""); host.style.height = "600px"; document.body.replaceChildren(host);
    CanopyX.createTreeGrid(host, { view, source: {
      page: async node => {
        const items = node ? [{ id: "deep", label: "Deep server", fields: { note: "Deep" } }] : view.roots;
        return { items, total: items.length, next: null, offset: 0 };
      } } });
  }, { ...hostView, record: { fields: [{ id: "note", title: "Note" }] }, roots: [{ id: "a", label: "Server a", fields: { note: { value: "Its child", ref: { id: "deep", path: ["b", "deep"] } } } }, { id: "b", label: "Server b", hasChildren: true }] });
  await row(page, "a").click();
  await pane(page).getByText("Its child").click();
  await expect(title(page)).toHaveText("Deep server");
  await expect(title(page)).toBeFocused();
  await expect(row(page, "deep")).toHaveAttribute("aria-selected", "true");
  await pane(page).getByRole("button", { name: /Back/ }).click();
  await expect(title(page)).toHaveText("Server a");
});

test("new data for the shown record keeps the trail and the focus", async ({ page }) => {
  const roots = [{ id: "a", label: "Server a", fields: { note: { value: "Its partner", ref: { id: "b" } } } }, { id: "b", label: "Server b", cells: { load: 1 }, fields: { note: "Partner" } }];
  await mount(page, { ...hostView, columns: [...hostView.columns, { id: "load", title: "Load", kind: "number", width: 80 }], record: { fields: [{ id: "note", title: "Note" }] }, roots }, false);
  await row(page, "a").click();
  await pane(page).getByText("Its partner").click();
  await expect(title(page)).toHaveText("Server b");
  const back = pane(page).getByRole("button", { name: /Back/ });
  await back.focus();
  await api(page, 'tree.applyCounts({ protocol: "canopyx/2", type: "counts", items: [{ id: "b", cells: { load: 42 } }] })');
  await expect(row(page, "b")).toContainText("42");
  await expect(pane(page)).toContainText("42");
  await expect(back).toBeFocused();
});

test("on a phone a kept activation and a sort button open no sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page, { ...hostView, columns: [{ ...hostView.columns[0], sortable: true }], record: { fields: [{ id: "note", title: "Note" }] } }, false);
  await row(page, "a").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect.poll(() => focusedRow(page)).toBe("a");
  await page.evaluate(() => document.querySelector("[data-canopyx-host]").addEventListener("canopyx:rowActivate", event => event.preventDefault(), { once: true }));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.locator(".cx-head button, .cx-head [role=columnheader][tabindex]").first().focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await row(page, "a").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("dialog[open]")).toHaveCount(1);
});

test("focus returns to the tree when the divider goes away", async ({ page }) => {
  await open(page);
  await row(page, "warsaw").click();
  await divider(page).focus();
  await page.setViewportSize({ width: 500, height: 700 });
  await expect(divider(page)).toBeHidden();
  await expect.poll(() => focusedRow(page)).toBe("warsaw");
});

test("the chips of a linked filter stay between the toolbar and the docked pane", async ({ page }) => {
  const html = viewPage({ ...hostView, record: { fields: [{ id: "note", title: "Note" }] } }).replace('data-canopyx-host ', 'data-canopyx-host style="height:600px" ')
    .replace("</head>", () => ["link", "tree-details"].map(name => "<style>" + asset(name + ".css") + "</style><script>" + asset(name + ".js") + "</script>").join("") + "</head>");
  await page.route("http://canopyx.test/linked-details", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://canopyx.test/linked-details");
  await page.waitForSelector("[data-cx-ready]");
  await row(page, "a").click();
  await expect(pane(page)).toBeVisible();
  await api(page, 'tree.setExternalFilter("chart", { field: "name", values: ["Server a"], sourceLabel: "Chart" })');
  const chip = page.locator(".cx-link-bar .cx-link-chip");
  await expect(chip).toBeVisible();
  const box = selector => page.locator(selector).boundingBox();
  const [host, bar, grid, side] = await Promise.all([box(".cx-host"), box(".cx-link-bar"), box(".cx-host > .cx-grid"), box("section.cx-details")]);
  expect(bar.y + bar.height).toBeLessThanOrEqual(grid.y + 1);
  expect(bar.width).toBeGreaterThan(grid.width);
  expect(Math.abs(grid.y - side.y)).toBeLessThanOrEqual(1);
  expect(side.y + side.height).toBeLessThanOrEqual(host.y + host.height + 1);
  await chip.click();
  await expect(page.locator(".cx-link-bar")).toHaveCount(0);
  await expect(row(page, "b")).toBeVisible();
});

test("a deselected row stays in the pane of a tree with several selected rows", async ({ page }) => {
  await mount(page, { ...hostView, selection: "multiple" }, false);
  await row(page, "a").click();
  await page.keyboard.press("ArrowDown");
  await expect(title(page)).toHaveText("Server b");
  for (const selected of ["true", "false"]) {
    await page.keyboard.press("Space");
    await expect(row(page, "b")).toHaveAttribute("aria-selected", selected);
    await expect(title(page)).toHaveText("Server b");
  }
  await api(page, "tree.setSelection([])");
  await expect(row(page, "a")).toHaveAttribute("aria-selected", "false");
  await expect(title(page)).toHaveText("Server b");
  expect(await focusedRow(page)).toBe("b");
});

test("a host control in the pane that selects another row leaves the focus on the new title", async ({ page }) => {
  await open(page);
  await page.evaluate(view => {
    document.querySelector("[data-canopyx-host]").canopyx.destroy();
    const host = document.createElement("div"); host.className = "cx-host"; host.setAttribute("data-canopyx-host", ""); host.style.height = "600px"; document.body.replaceChildren(host);
    const tree = CanopyX.createTreeGrid(host, { view, recordHeading: record => ({ title: "Host " + record.id, subtitle: "Checked today" }), recordSections: { next: (record, element) => {
      const button = document.createElement("button"); button.type = "button"; button.textContent = "Next server";
      button.addEventListener("click", () => tree.setSelection(["b"])); element.append(button);
    } } });
  }, { ...hostView, record: { fields: [{ id: "note", title: "Note" }], sections: [{ id: "next", label: "Next", renderer: "next" }] }, roots: ["a", "b"].map(id => ({ id, label: "Server " + id, fields: { note: "Note " + id } })) });
  await row(page, "a").click();
  await expect(title(page)).toHaveText("Host a");
  // From the keyboard: a click does not focus a button in WebKit.
  await pane(page).getByRole("button", { name: "Next server" }).press("Enter");
  await expect(title(page)).toHaveText("Host b");
  await expect(title(page)).toBeFocused();
  // Paper names the record as the pane does.
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".cx-outline .cx-record-print h2").first()).toHaveText("Host b");
  await expect(page.locator(".cx-outline .cx-record-print-sub")).toHaveText("Checked today");
});

test("a click right after a key keeps its own selection", async ({ page }) => {
  const roots = [{ id: "a", label: "Server a" }, { id: "b", label: "Server b" }, { id: "c", label: "Server c", children: [{ id: "c1", label: "Disk" }] }];
  await mount(page, { ...hostView, record: { fields: [{ id: "note", title: "Note" }] }, roots }, false);
  await row(page, "a").click();
  // Both within the pause that follows a key.
  await page.evaluate(() => {
    const row = id => document.querySelector('.cx-row[data-cx-id="' + id + '"]');
    row("a").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    row("c").querySelector(".cx-exp").click();
  });
  await expect(row(page, "c1")).toBeVisible();
  await page.waitForTimeout(300);
  await expect(row(page, "b")).toHaveAttribute("aria-selected", "false");
});

test("restoring a tree with several selected rows shows the focused row again", async ({ page }) => {
  await mount(page, { ...hostView, selection: "multiple" }, true);
  await row(page, "a").click();
  await page.keyboard.press("ArrowDown");
  await expect(title(page)).toHaveText("Server b");
  const saved = await api(page, "tree.getState()");
  await row(page, "c").click();
  await expect(title(page)).toHaveText("Server c");
  await page.evaluate(() => { window.requests.length = 0; });
  await api(page, "tree.setState(value)", saved);
  await expect(title(page)).toHaveText("Server b");
  await expect(row(page, "a")).toHaveAttribute("aria-selected", "true");
  await expect(row(page, "b")).toHaveAttribute("aria-selected", "false");
  // The selected row was never shown, so its details were not asked for.
  expect(await page.evaluate(() => window.requests.map(entry => entry.id))).not.toContain("a");
});

test("sections of a sheet that share a label keep their own headings", async ({ page }) => {
  const settings = { display: "sheet", columns: [{ id: "section", title: "Section", kind: "text", valueLabels: { first: "Connector", second: "Connector" } }, { id: "setting", title: "Setting", kind: "text" }, { id: "value", title: "Value", kind: "text" }],
    rows: [["1", "first", "25"], ["2", "first", "26"], ["3", "second", "587"]].map(([id, section, value]) => ({ id, cells: { section, setting: "Port", value } })) };
  await mount(page, { ...hostView, record: { fields: [{ id: "settings", title: "Settings" }] },
    roots: [{ id: "a", label: "Server a", fields: { settings: { records: settings } } }] });
  await row(page, "a").click();
  const sheet = pane(page).locator(".cx-record-sheet");
  await expect(sheet.locator(".cx-record-sheet-h")).toHaveText(["Connector", "Connector"]);
  await expect(sheet.locator("dl").first().locator("dt")).toHaveCount(2);
  await expect(sheet.locator("dl").last().locator("dt")).toHaveCount(1);
});

test("a collection whose rows are not loaded yet says so and offers them", async ({ page }) => {
  const disks = { columns: [{ id: "name", title: "Name", kind: "text" }], rows: [], total: 2 };
  await mount(page, { ...hostView, record: { fields: [{ id: "disks", title: "Disks" }] },
    roots: [{ id: "a", label: "Server a", fields: { disks: { records: disks } } }] }, true);
  await row(page, "a").click();
  // The record's own request comes first and adds nothing here.
  const reply = (index, fields) => page.evaluate(([at, values]) => window.requests[at].resolve({ protocol: "canopyx/2", type: "gridRecord", view: "host", id: "a", fields: values }), [index, fields]);
  await expect.poll(() => page.evaluate(() => window.requests.length)).toBe(1);
  await reply(0, {});
  await expect(pane(page)).toContainText("Disks");
  await expect(pane(page)).toContainText("0 of 2");
  await pane(page).getByRole("button", { name: "Load more" }).click();
  await expect.poll(() => page.evaluate(() => window.requests.length)).toBe(2);
  await reply(1, { disks: { records: { columns: [], rows: [{ id: "c", cells: { name: "System" } }, { id: "d", cells: { name: "Backup" } }], total: 2 } } });
  await expect(pane(page)).toContainText("Backup");
});
