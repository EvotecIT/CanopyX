import path from "node:path";
import { expect, test } from "@playwright/test";
import { repo } from "./support.mjs";

const root = "https://canopyx.test";
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; base-uri 'none'";
const view = {
  protocol: "canopyx/2", type: "changes", id: "changes", label: "Changes",
  actions: [{ id: "expected", label: "Mark as expected", icon: "check", reason: true },
    { id: "review", label: "Review", reason: true }, { id: "inspect", label: "Inspect" },
    { id: "link", label: "Open record", link: "href" }],
  toolbar: [{ id: "submit", label: "Submit" }],
  items: [{ id: "a", kind: "modified", path: "first.txt", values: { href: "#record" } },
    { id: "b", kind: "added", path: "second.txt" }]
};

async function mount(page, hostScript, { theme = "light", drawer = false } = {}) {
  const host = '<div id="host"></div>';
  const html = `<!doctype html><html lang="en" data-cx-theme="${theme}"><head><meta charset="utf-8"><title>Changes</title>
    <link rel="stylesheet" href="/canopyx-grid.css"><link rel="stylesheet" href="/canopyx-changes.css">
    <script defer src="/canopyx-grid.js"></script><script defer src="/canopyx-changes.js"></script>
    <script defer src="/host.js"></script></head><body>
    ${drawer ? '<dialog id="drawer" class="cx-drawer" data-cx-drawer data-side="end" aria-label="Change drawer">' + host + '</dialog>' : host}
    <dialog id="host-dialog" aria-label="Host reason"><button>Record host reason</button></dialog>
    </body></html>`;
  const js = `window.doc = ${JSON.stringify(view)};
    window.violations = []; addEventListener('securitypolicyviolation', e => violations.push(e.violatedDirective));
    window.ready = (async () => {
      const host = document.querySelector('#host');
      ${drawer ? "const drawer = CanopyX.drawer('#drawer'); await drawer.ready; drawer.open();" : ""}
      ${hostScript}
      window.api = CanopyX.createChangeList(host, {view:doc, onAction});
      await api.ready;
    })();`;
  await page.route(root + "/**", route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (!name) return route.fulfill({ contentType: "text/html", headers: { "Content-Security-Policy": policy }, body: html });
    if (name === "host.js") return route.fulfill({ contentType: "application/javascript", body: js });
    if (/^canopyx-[a-z-]+\.(js|css)$/.test(name)) {
      return route.fulfill({ contentType: name.endsWith(".js") ? "application/javascript" : "text/css",
        path: path.join(repo, "CanopyX.Html/Assets", name) });
    }
    return route.abort();
  });
  await page.goto(root);
  await page.evaluate(() => ready);
}

const row = (page, id) => page.locator(`[data-cx-item="${id}"]`);
const action = (scope, id) => scope.locator(`[data-cx-action="${id}"]`);

for (const theme of ["light", "dark"]) {
  test(`a governed action keeps its reason while pending in a ${theme} drawer and lets the reader retry`, async ({ page, browserName }) => {
    await mount(page, `
      window.requests = [];
      const onAction = detail => {
        if (detail.action !== 'expected') { requests.push(detail); return; }
        return new Promise((resolve, reject) => { requests.push({detail, resolve, reject}); });
      };
    `, { theme, drawer: true });
    const drawer = page.getByRole("dialog", { name: "Change drawer" }), item = row(drawer, "a");
    const trigger = action(item, "expected"), field = item.getByRole("textbox", { name: "Reason" });
    const text = "Abcdefghi ".repeat(99) + "Last words";
    await trigger.press("Enter");
    await expect(field).toBeFocused();
    await field.fill(text);
    await page.keyboard.press("Control+Enter");
    await expect(field).toHaveValue(text);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("readonly", "");
    await expect(trigger).toHaveAttribute("aria-busy", "true");
    await expect(trigger).toHaveAttribute("aria-disabled", "true");
    await expect(drawer.locator('[aria-live="polite"]')).toHaveText("Working on “Mark as expected”…");
    await trigger.hover();
    const cue = trigger.locator(".cx-chg-busy-cue");
    await expect(cue).toBeVisible();
    const { border, background, tip } = await trigger.evaluate(el => ({
      border: getComputedStyle(el.querySelector(".cx-chg-busy-cue")).borderTopColor,
      background: getComputedStyle(el).backgroundColor,
      tip: getComputedStyle(el, "::after").content
    }));
    expect(border).not.toBe(background);
    expect(tip).toContain("Mark as expected");
    expect(await trigger.evaluate(el => el.tabIndex)).toBe(0);
    if (browserName === "chromium") {
      await trigger.focus();
      await page.keyboard.press("Tab");
      await expect(action(item, "review")).toBeFocused();
    }
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(10, 20));
    await page.evaluate(() => api.update({ ...doc, label: "Refreshed changes" }));
    await expect(field).toBeFocused();
    expect(await field.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([10, 20]);
    await expect(trigger).toHaveAttribute("aria-busy", "true");
    await page.keyboard.press("Control+Enter");
    await page.keyboard.press("Escape");
    await expect(drawer).toBeVisible();
    await expect(field).toHaveValue(text);
    await trigger.press("Enter");
    const other = row(drawer, "b");
    await action(other, "inspect").press("Enter");
    await action(other, "review").press("Enter");
    const otherField = other.getByRole("textbox", { name: "Reason" });
    await expect(otherField).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(otherField).toHaveCount(0);
    await expect(field).toHaveValue(text);
    expect(await page.evaluate(() => requests.map(request => request.detail?.reason ?? request.item))).toEqual([text, "b"]);
    await field.focus();
    await page.evaluate(() => requests[0].reject(new Error("The change has a newer revision.")));
    await expect(drawer.locator('[aria-live="assertive"]')).toHaveText("The change has a newer revision.");
    await expect(item.getByText("The change has a newer revision.", { exact: true })).toBeVisible();
    await expect(field).toHaveAccessibleDescription(/newer revision/);
    await expect(field).toHaveValue(text);
    await expect(field).toBeEditable();
    await expect(field).toBeFocused();
    await page.keyboard.press("Control+Enter");
    await expect(trigger).toHaveAttribute("aria-busy", "true");
    await page.evaluate(() => requests[2].resolve());
    await expect(field).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).not.toHaveAttribute("aria-busy");
    await expect(drawer.locator('[aria-live="polite"]')).toBeEmpty();
    await expect(drawer.locator('[aria-live="assertive"]')).toBeEmpty();
    expect(await page.evaluate(() => ({ violations, inline: document.querySelectorAll("#host [style]").length }))).toEqual({ violations: [], inline: 0 });
  });
}

test("a listener that claims an action owns settlement even when the callback returns a promise", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await mount(page, `
    window.calls = [];
    const onAction = (detail, event) => {
      calls.push([detail.action, event.defaultPrevented]);
      if (detail.action === 'submit') return Promise.reject(new Error('Callback result should not be used.'));
    };
    host.addEventListener('canopyx:changeAction', event => {
      if (event.detail.action !== 'submit') return;
      event.preventDefault();
      event.detail.waitUntil?.(new Promise(resolve => { window.settle = resolve; }));
    });
  `);
  const submit = action(page, "submit");
  await submit.press("Enter");
  await expect(submit).toHaveAttribute("aria-busy", "true");
  await expect(submit).toBeFocused();
  await submit.press("Enter");
  expect(await page.evaluate(() => calls)).toEqual([["submit", true]]);
  const filter = page.getByRole("button", { name: "Modified 1" });
  await filter.focus();
  await page.evaluate(() => settle({ ok: false, message: "You cannot submit this change." }));
  await expect(page.locator('[aria-live="assertive"]')).toHaveText("You cannot submit this change.");
  await expect(page.locator(".cx-chg-barpanel").getByText("You cannot submit this change.")).toBeVisible();
  await expect(filter).toBeFocused();
  await expect(submit).not.toHaveAttribute("aria-busy");
  await submit.press("Enter");
  await expect(submit).toHaveAttribute("aria-busy", "true");
  await page.evaluate(() => settle());
  await expect(page.locator(".cx-chg-barpanel").getByText("You cannot submit this change.")).toHaveCount(0);

  expect(await page.evaluate(() => calls)).toEqual([["submit", true], ["submit", true]]);
  expect(errors).toEqual([]);
});

test("a host can open its own UI for an action with or without a reason", async ({ page }) => {
  await mount(page, `
    window.calls = []; window.takeOver = false;
    const open = () => document.querySelector('#host-dialog').showModal();
    const onAction = undefined;
    host.addEventListener('canopyx:changeAction', event => {
      calls.push(event.detail.action);
      if (event.detail.action === 'inspect') { event.preventDefault(); open(); }
    });
    host.addEventListener('canopyx:beforeChangeAction', event => {
      if (!takeOver || event.detail.action !== 'review') return;
      event.preventDefault();
      open();
    });
  `);
  const first = row(page, "a"), hostUI = page.getByRole("dialog", { name: "Host reason" });
  await action(first, "review").press("Enter");
  const field = first.getByRole("textbox", { name: "Reason" });
  await field.fill("Previous attempt");
  await field.press("Control+Enter");
  await expect(first.getByRole("button", { name: "Copy request" })).toBeVisible();
  await page.evaluate(() => { window.takeOver = true; });
  for (const id of ["review", "inspect"]) {
    await action(first, id).press("Enter");
    await expect(hostUI).toBeVisible();
    await expect(hostUI.getByRole("button", { name: "Record host reason" })).toBeFocused();
    await expect(first.locator(".cx-chg-panel")).toHaveCount(0);
    await page.evaluate(() => document.querySelector("#host-dialog").close());
  }
  expect(await page.evaluate(() => calls)).toEqual(["review", "inspect"]);
});

test("host action state survives data changes and blocks activation for only the requested target", async ({ page }) => {
  await mount(page, `window.requests = []; const onAction = detail => { requests.push(detail); };`);
  const a = row(page, "a"), b = row(page, "b"), first = action(a, "inspect"), second = action(b, "inspect");
  const link = action(a, "link");
  await first.focus();
  expect(await page.evaluate(() => [
    api.setActionState("inspect", "a", "busy"), api.setActionState("link", "a", "disabled"),
    api.setActionState("link", "b", "disabled")
  ])).toEqual([true, true, false]);
  await page.evaluate(() => api.setState({ open: ["b"] }));
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("aria-busy", "true");
  await expect(second).not.toHaveAttribute("aria-disabled");
  await first.press("Enter");
  await expect(link).toHaveRole("link");
  await expect(link).not.toHaveAttribute("href");
  await link.press("Enter");
  expect(new URL(page.url()).hash).toBe("");
  expect(await page.evaluate(() => requests.length)).toBe(0);
  await page.evaluate(() => api.update({ ...doc, items: [...doc.items].reverse() }));
  await expect(link).toBeFocused();
  await expect(first).toHaveAttribute("aria-busy", "true");
  await expect(link).toHaveAttribute("aria-disabled", "true");
  await page.evaluate(() => { api.setActionState("inspect", "a", null); api.setActionState("link", "a", null); });
  await link.press("Enter");
  await expect(page).toHaveURL(root + "/#record");

});

test("a response from a removed target or destroyed view cannot settle a newer action", async ({ page }) => {
  await mount(page, `
    window.requests = [];
    const onAction = detail => new Promise((resolve, reject) => requests.push({detail, resolve, reject}));
  `);
  const first = action(row(page, "a"), "inspect");
  await first.press("Enter");
  await expect(first).toHaveAttribute("aria-busy", "true");
  await page.evaluate(() => { api.update({ ...doc, items: [doc.items[1]] }); api.update(doc); });
  await expect(first).not.toHaveAttribute("aria-busy");
  await first.press("Enter");
  await expect(first).toHaveAttribute("aria-busy", "true");
  await page.evaluate(() => requests[0].reject(new Error("Old response")));
  await expect(first).toHaveAttribute("aria-busy", "true");
  await expect(page.getByText("Old response", { exact: true })).toHaveCount(0);
  await page.evaluate(async () => {
    api.destroy();
    window.api = CanopyX.createChangeList(document.getElementById("host"), { view: doc });
    await api.ready;
    requests[1].reject(new Error("Destroyed response"));
  });
  await expect(first).not.toHaveAttribute("aria-busy");
  await expect(page.getByText("Destroyed response", { exact: true })).toHaveCount(0);
  await page.evaluate(() => api.update({ ...doc, toolbar: [{ id: "locked", label: "Locked", disabled: true }] }));
  const locked = action(page, "locked");
  await expect(locked).toHaveAttribute("aria-disabled", "true");
  await locked.press("Enter");
  await expect(page.locator(".cx-chg-barpanel .cx-chg-panel")).toHaveCount(0);
});

test("a listener can retire a target before the action callback starts", async ({ page }) => {
  await mount(page, `
    window.calls = [];
    const onAction = detail => { calls.push(detail.item); };
    host.addEventListener('canopyx:changeAction', event => {
      if (event.detail.item === 'a') api.update({ ...doc, items: [doc.items[1]] });
    });
  `);
  await action(row(page, "a"), "inspect").press("Enter");
  await expect(row(page, "a")).toHaveCount(0);
  expect(await page.evaluate(() => calls)).toEqual([]);
  await action(row(page, "b"), "inspect").press("Enter");
  expect(await page.evaluate(() => calls)).toEqual(["b"]);
});

test("action controls and reason panels keep distinct item and action ids", async ({ page }) => {
  await mount(page, `
    window.requests = [];
    const onAction = detail => { requests.push(detail); };
  `);
  await page.evaluate(() => {
    const items = [{ ...doc.items[0], id: "file\u0000rev" }, { ...doc.items[1], id: "file\ufffdrev" }];
    const actions = [{ id: "ack\u0000now", label: "Review first", reason: true }, { id: "ack\ufffdnow", label: "Review second", reason: true }];
    api.update({ ...doc, items, actions });
    api.setActionState("ack\u0000now", "file\u0000rev", "busy");
  });
  const first = page.locator(".cx-chg-item").filter({ hasText: "first.txt" });
  const second = page.locator(".cx-chg-item").filter({ hasText: "second.txt" });
  const firstAction = first.getByRole("button", { name: "Review first" });
  await expect(firstAction).toHaveAttribute("aria-busy", "true");
  await expect(second.getByRole("button", { name: "Review second" })).not.toHaveAttribute("aria-busy");
  await page.evaluate(() => api.setActionState("ack\u0000now", "file\u0000rev", null));
  await firstAction.press("Enter");
  await expect(second.getByRole("textbox", { name: "Reason" })).toHaveCount(0);
  const reason = first.getByRole("textbox", { name: "Reason" });
  await expect(reason).toBeFocused();
  await reason.fill("Reviewed the first row");
  await reason.press("Control+Enter");
  expect(await page.evaluate(() => requests.map(({ action, item, reason }) => [action, item, reason])))
    .toEqual([["ack\u0000now", "file\u0000rev", "Reviewed the first row"]]);
  await expect(firstAction).toBeFocused();
});

test("a passive listener can register settlement before the callback runs", async ({ page }) => {
  await mount(page, `
    const onAction = (_detail, event) => {
      window.callbackSawClaim = event.defaultPrevented;
      return Promise.resolve();
    };
    host.addEventListener('canopyx:changeAction', event => {
      event.detail.waitUntil(new Promise(resolve => { window.release = resolve; }));
    }, { passive: true });
  `);
  const submit = action(page, "submit");
  await submit.press("Enter");
  await expect(submit).toHaveAttribute("aria-busy", "true");
  expect(await page.evaluate(() => callbackSawClaim)).toBe(true);
  await page.evaluate(() => release({ ok: false, message: "Listener settled" }));
  await expect(page.locator('[aria-live="assertive"]')).toHaveText("Listener settled");
  await expect(submit).not.toHaveAttribute("aria-busy");
});

test("identical refusals on two items update the live region separately", async ({ page }) => {
  await mount(page, `
    const onAction = async () => ({ ok: false, message: 'Approval is required.' });
  `);
  const message = "Approval is required.", alert = page.locator('[aria-live="assertive"]');
  await action(row(page, "a"), "inspect").press("Enter");
  await expect(alert).toHaveText(message);
  await alert.evaluate(region => {
    window.announcements = [];
    new MutationObserver(() => announcements.push(region.textContent)).observe(region, { childList: true });
  });
  await action(row(page, "b"), "inspect").press("Enter");
  await expect.poll(() => page.evaluate(() => announcements), { timeout: 2500 }).toEqual(["", message]);
  await expect(row(page, "b").getByText(message)).toBeVisible();
});
