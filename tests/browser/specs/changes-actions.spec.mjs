// The change list's actions (docs/changes.md#the-change-list): actions that ask for a reason, actions no host claims, links, reveals,
// the bar's tools and exports, and what paper shows of a list and of a diff that mounts while the page prints.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { exampleUrl, nextFrames, repo } from "./support.mjs";

const asset = name => fs.readFileSync(path.join(repo, "CanopyX.Html/Assets", name), "utf8");
const envelope = (type, extra) => Object.assign({ protocol: "canopyx/2", type }, extra);

async function mount(page, view, options = "{}") {
  const json = JSON.stringify(view).replace(/</g, "\\u003c");
  const body = "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Changes</title><style>" + asset("canopyx-grid.css") + asset("canopyx-changes.css") +
    "</style><script>" + asset("canopyx-grid.js") + "\n" + asset("canopyx-changes.js") + "</script></head><body style=\"margin:0;padding:16px\"><div id=\"host\" data-cx-theme=\"light\"></div>" +
    "<script>window.events=[];for(const name of ['changeAction','changeExport'])document.addEventListener('canopyx:'+name,e=>events.push([name,e.detail]));" +
    "window.api=CanopyX.createChangeList(document.getElementById('host'),Object.assign({view:JSON.parse(" + JSON.stringify(json) + ")}," + options + "));</script></body></html>";
  await page.route("https://canopyx.test/actions", route => route.fulfill({ contentType: "text/html", body }));
  await page.goto("https://canopyx.test/actions");
  await page.evaluate(() => api.ready);
  await nextFrames(page);
}

test("an action that asks for a reason needs one, and the host receives it", async ({ page }) => {
  await page.goto(exampleUrl("changes.html"));
  await page.waitForSelector(".cx-changes");
  const item = page.locator(".cx-chg-item[data-cx-item=\"payload\"]");
  const acknowledge = item.getByRole("button", { name: "Acknowledge" });
  await expect(acknowledge).toHaveAttribute("aria-expanded", "false");
  await acknowledge.click();
  await expect(acknowledge.first()).toHaveAttribute("aria-expanded", "true");
  const field = item.getByRole("textbox", { name: "Reason" });
  await expect(field).toBeFocused();
  await expect(item.locator(".cx-chg-hint")).toHaveText("Acknowledge: say why. The reason is kept with the action.");
  await item.locator(".cx-chg-panel").getByRole("button", { name: "Acknowledge" }).click();
  await expect(item.getByRole("alert")).toHaveText("Enter a reason first.");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await field.fill("Planned agent rollout");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator("#changes-status")).toHaveText("The host would acknowledge Scripts/Logon/agent.exe because: Planned agent rollout.");
  await expect(item.locator(".cx-chg-panel")).toHaveCount(0);
  await expect(acknowledge).toBeFocused();
  // Escape closes the field without acting.
  await acknowledge.click();
  await page.keyboard.press("Escape");
  await expect(item.locator(".cx-chg-panel")).toHaveCount(0);
  await expect(acknowledge).toBeFocused();
});

test("an action nobody claims says so and offers its request to copy", async ({ page, context, browserName }) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(exampleUrl("changes.html"));
  await page.waitForSelector(".cx-changes");
  const bar = page.locator(".cx-changes .cx-chg-bar");
  await expect(bar.getByRole("group", { name: "Actions for Changes on the deployment share" })).toBeVisible();
  await bar.getByRole("button", { name: "Mark as expected" }).click();
  await page.locator(".cx-chg-barpanel").getByRole("textbox", { name: "Reason" }).fill("Rollout ticket 4711");
  await page.locator(".cx-chg-barpanel").getByRole("button", { name: "Mark as expected" }).click();
  const note = page.locator(".cx-chg-barpanel .cx-chg-note");
  await expect(note).toHaveText("This page cannot carry out “Mark as expected” itself. Copy the request to pass it on.");
  await expect(page.locator(".cx-chg-barpanel").getByRole("button", { name: "Copy request" })).toBeFocused();
  if (browserName === "chromium") {
    await page.locator(".cx-chg-barpanel").getByRole("button", { name: "Copy request" }).click();
    const request = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    expect(request).toMatchObject({ list: "share-changes", action: "expected", item: null, reason: "Rollout ticket 4711", values: { share: "#share/deploy" } });
  }
  await page.locator(".cx-chg-barpanel").getByRole("button", { name: "Cancel" }).click();
  await expect(note).toHaveCount(0);
});

test("a host claims an action through onAction, links open only safe addresses, and a reveal opens the diff", async ({ page }) => {
  const view = envelope("changes", { id: "l", label: "List",
    actions: [{ id: "ack", label: "Acknowledge", icon: "check" }, { id: "go", label: "Open", icon: "open", link: "address" }, { id: "see", label: "Open the diff", icon: "diff", reveal: "diff" }],
    items: [
      { id: "a", kind: "modified", path: "a.txt", values: { address: "#object/a" }, diff: { id: "d", label: "a.txt", before: "one\n", after: "two\n" } },
      { id: "b", kind: "added", path: "b.txt", values: { address: "javascript:alert(1)" } },
      { id: "c", kind: "added", path: "c.txt", values: { address: "/\\evil.example" } }] });
  await mount(page, view, "{onAction:detail=>{window.claimed=detail.action;}}");
  const a = page.locator(".cx-chg-item[data-cx-item=\"a\"]"), b = page.locator(".cx-chg-item[data-cx-item=\"b\"]");
  await a.getByRole("button", { name: "Acknowledge" }).click();
  expect(await page.evaluate(() => window.claimed)).toBe("ack");
  await expect(page.locator(".cx-chg-note")).toHaveCount(0);
  await expect(a.getByRole("link", { name: "Open" })).toHaveAttribute("href", "#object/a");
  await expect(b.getByRole("link", { name: "Open" })).toHaveCount(0);
  await expect(page.locator(".cx-chg-item[data-cx-item=\"c\"]").getByRole("link", { name: "Open" })).toHaveCount(0);
  await expect(b.getByRole("button", { name: "Open the diff" })).toHaveCount(0);
  await a.getByRole("button", { name: "Open the diff" }).click();
  await expect(a.locator(".cx-chg-diff .cx-diff-scroll")).toBeFocused();
  expect(await page.evaluate(() => events.filter(([name]) => name === "changeAction").map(([, detail]) => [detail.action, detail.reveal ?? null]))).toEqual([["ack", null], ["see", "diff"]]);
});

test("the bar exports the items the filters keep as CSV and JSON", async ({ page }) => {
  await page.goto(exampleUrl("changes.html"));
  await page.waitForSelector(".cx-changes");
  const list = page.locator(".cx-changes");
  await list.getByRole("checkbox", { name: /Flagged only/ }).check();
  const [csv] = await Promise.all([page.waitForEvent("download"), list.getByRole("button", { name: "Export CSV" }).click()]);
  expect(csv.suggestedFilename()).toBe("share-changes.csv");
  const rows = fs.readFileSync(await csv.path(), "utf8").replace(/^﻿/, "").trim().split("\r\n");
  expect(rows[0]).toBe("kind,kindLabel,path,previousPath,secondary,sizeBefore,sizeAfter,hashBefore,hashAfter,timeBefore,timeAfter,flags,facts,values.unc");
  expect(rows).toHaveLength(4);
  expect(rows[1]).toContain("added,,Scripts/Logon/agent.exe,,Not managed by any setting,,1248256,");
  const [json] = await Promise.all([page.waitForEvent("download"), list.getByRole("button", { name: "Export JSON" }).click()]);
  const data = JSON.parse(fs.readFileSync(await json.path(), "utf8"));
  expect(data.filters).toEqual({ kinds: [], flaggedOnly: true });
  expect(data.items.map(item => item.path)).toEqual(["Scripts/Logon/agent.exe", "Scripts/Logon/map-drives.ps1", "Scripts/Startup/install.ps1"]);
  expect(data.items[1].diff.unified).toContain("+    Legal   = '\\\\files.example.net\\legal'");
  expect(data.items[0].after.time).toBe("2026-10-21T10:42:00.000Z");
});

test("JSON export preserves newline-only patches and the client comparison limit", async ({ page }) => {
  const long = "same\n".repeat(5001);
  await mount(page, envelope("changes", { id: "eof", label: "EOF", exports: ["json"], items: [
    { id: "remove", kind: "modified", path: "remove.txt", diff: { id: "r", label: "remove.txt", before: "a\n", after: "a" } },
    { id: "add", kind: "modified", path: "add.txt", diff: { id: "a", label: "add.txt", before: "a", after: "a\n" } },
    { id: "large", kind: "modified", path: "large.txt", diff: { id: "l", label: "large.txt", before: long, after: long + "x" } }
  ] }));
  const [json] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
  const data = JSON.parse(fs.readFileSync(await json.path(), "utf8"));
  expect(data.items.find(item => item.id === "remove").diff.unified).toBe("--- a/remove.txt\n+++ b/remove.txt\n@@ -1 +1 @@\n-a\n+a\n\\ No newline at end of file\n");
  expect(data.items.find(item => item.id === "add").diff.unified).toBe("--- a/add.txt\n+++ b/add.txt\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+a\n");
  expect(data.items.find(item => item.id === "large").diff.unified).toBeNull();
});

test("a CSV export keeps text from being read as a formula", async ({ page }) => {
  await mount(page, envelope("changes", { id: "x y", label: "X", exports: ["csv"], items: [{ id: "a", kind: "added", path: "=cmd|' /C calc'!A0", secondary: "plain, \"quoted\"" }] }));
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
  expect(csv.suggestedFilename()).toBe("x-y.csv");
  const row = fs.readFileSync(await csv.path(), "utf8").trim().split("\r\n")[1];
  expect(row).toBe("added,,'=cmd|' /C calc'!A0,,\"plain, \"\"quoted\"\"\",,,,,,,,");
});

test("paper shows every item the filters keep, the filters in effect, and a diff that opens while printing", async ({ page }) => {
  const items = Array.from({ length: 25 }, (_, index) => ({ id: "i" + index, kind: index % 2 ? "added" : "modified", path: "folder/file-" + String(index).padStart(2, "0") + ".txt",
    flags: index % 2 ? [{ id: "f", label: "Flag", reason: "Why." }] : undefined, diff: index === 3 ? { id: "d", label: "file-03.txt", before: "a\n", after: "b\n" } : undefined }));
  await mount(page, envelope("changes", { id: "p", label: "Paper", pageSize: 10, items }));
  await page.evaluate(() => api.setState({ flaggedOnly: true }));
  await expect(page.locator(".cx-chg-item")).toHaveCount(10);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".cx-chg-item")).toHaveCount(12);
  await expect(page.locator(".cx-chg-printnote")).toHaveText("Filtered: Flagged only");
  await expect(page.locator(".cx-chg-switch")).toBeHidden();
  await page.evaluate(() => api.toggle("i3", true));
  await expect(page.locator(".cx-chg-item[data-cx-item=\"i3\"] .cx-diff-print table tr")).toHaveCount(2);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".cx-chg-item")).toHaveCount(10);
  await expect(page.locator(".cx-chg-printnote")).toBeHidden();
});

test("printing a change list bounds the combined diff rows and says what was omitted", async ({ page }) => {
  const items = Array.from({ length: 12 }, (_, index) => {
    const name = "file-" + String(index).padStart(2, "0") + ".txt";
    return { id: "i" + index, kind: "added", path: name, facts: [{ label: "Owner", after: "Operations" }],
      diff: { id: "d" + index, label: name, hunks: [{ before: 1, after: 1,
        lines: Array.from({ length: 4900 }, (_, line) => "+line " + line) }] } };
  });
  await mount(page, envelope("changes", { id: "bounded-print", label: "Changed files", groupByFolder: false, items }));
  await page.emulateMedia({ media: "print" });
  // Read the print result and close it in one browser call so the recorder never snapshots all 50,000 rows.
  const printed = await page.evaluate(() => {
    dispatchEvent(new Event("beforeprint"));
    try {
      const partial = document.querySelector('[data-cx-item="i10"]'), omitted = document.querySelector('[data-cx-item="i11"]');
      const facts = [...omitted.querySelectorAll(".cx-chg-facts tbody tr")]
        .filter(row => row.checkVisibility({ visibilityProperty: true }) && row.getBoundingClientRect().height > 0)
        .map(row => [...row.cells].map(cell => cell.textContent));
      return {
        rows: document.querySelectorAll(".cx-diff-printtable tr.cx-diff-add").length,
        partial: partial.querySelector(".cx-diff-gap")?.textContent,
        omitted: omitted.querySelector(".cx-diff-note")?.textContent,
        facts
      };
    } finally { dispatchEvent(new Event("afterprint")); }
  });
  await page.emulateMedia({ media: "screen" });
  expect(printed).toEqual({
    rows: 50000, partial: "⋯ 3,900 more lines are not printed.",
    omitted: "Printed diff limit reached. This file’s diff lines are omitted.", facts: [["Owner", "Operations"]]
  });
  await expect(page.locator(".cx-chg-detail")).toHaveCount(0);
});

test("an added file shows one value column, icon buttons show their names, and fact notes stay quiet", async ({ page, browserName }) => {
  await mount(page, envelope("changes", { id: "f", label: "Files", actions: [{ id: "ack", label: "Acknowledge", icon: "check" }],
    items: [{ id: "a", kind: "added", path: "a.exe", after: { size: 5, hash: "abcdef0123" }, facts: [{ label: "Owner", after: "BUILTIN\\Administrators", note: "S-1-5-32-544" }] },
      { id: "m", kind: "modified", path: "m.txt", before: { size: 1 }, after: { size: 2 } }] }));
  await page.evaluate(() => { api.toggle("a", true); api.toggle("m", true); });
  const added = page.locator(".cx-chg-item[data-cx-item=\"a\"] .cx-chg-facts"), modified = page.locator(".cx-chg-item[data-cx-item=\"m\"] .cx-chg-facts");
  await expect(added.locator("thead th")).toHaveText(["", "After"]);
  await expect(modified.locator("thead th")).toHaveText(["", "Before", "After"]);
  await expect(added.locator(".cx-chg-factnote")).toHaveText("S-1-5-32-544");
  const action = page.locator(".cx-chg-item[data-cx-item=\"a\"]").getByRole("button", { name: "Acknowledge" });
  await expect(action).toHaveAttribute("data-cx-tip", "Acknowledge");
  await action.focus();
  // macOS WebKit uses Option+Tab to include native buttons, as in the other keyboard-navigation tests.
  const tab = process.platform === "darwin" && browserName === "webkit" ? "Alt+Tab" : "Tab";
  await page.keyboard.press("Shift+" + tab);
  await expect(action).not.toBeFocused();
  await page.keyboard.press(tab);
  await expect(action).toBeFocused();
  expect(await action.evaluate(element => getComputedStyle(element, "::after").content)).toBe("\"Acknowledge\"");
});

test("a long line scrolls sideways inside the diff, with a shaded edge where it continues", async ({ page }) => {
  const long = "Invoke-WebRequest 'https://updates.example.org/agent.exe' -OutFile \"$env:TEMP\\agent.exe\" " + "-Verbose ".repeat(40);
  const body = "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Diff</title><style>" + asset("canopyx-grid.css") + asset("canopyx-changes.css") +
    "</style><script>" + asset("canopyx-grid.js") + "\n" + asset("canopyx-changes.js") + "</script></head><body style=\"margin:0;padding:16px\"><div id=\"host\" data-cx-theme=\"light\" style=\"width:1000px\"></div>" +
    "<script>window.api=CanopyX.createDiff(document.getElementById('host'),{view:" + JSON.stringify(envelope("diff", { id: "d", label: "D", before: "a\n", after: "a\n" + long + "\n", layout: "split" })).replace(/</g, "\\u003c") + "});</script></body></html>";
  await page.route("https://canopyx.test/long", route => route.fulfill({ contentType: "text/html", body }));
  await page.goto("https://canopyx.test/long");
  await page.evaluate(() => api.ready);
  await nextFrames(page);
  await expect(page.locator(".cx-diff-edge-end")).toBeVisible();
  await expect(page.locator(".cx-diff-edge-start")).toBeHidden();
  const fits = await page.locator(".cx-diff-code.cx-diff-add").evaluate(cell => { const range = document.createRange(); range.selectNode([...cell.childNodes].pop()); return cell.getBoundingClientRect().right >= range.getBoundingClientRect().right; });
  expect(fits).toBe(true);
  await page.locator(".cx-diff-scroll").evaluate(scroll => { scroll.scrollLeft = scroll.scrollWidth; });
  await expect(page.locator(".cx-diff-edge-start")).toBeVisible();
  await expect(page.locator(".cx-diff-edge-end")).toBeHidden();
});

test("a change list in a drawer keeps the drawer open for its own actions, and the drawer's actions still close it", async ({ page, context, browserName }) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const view = envelope("changes", { id: "drawer-list", label: "Drawer list", actions: [{ id: "copy-path", label: "Copy path", icon: "copy", copy: "path" }],
    items: [{ id: "a", kind: "modified", path: "Policies/a.xml", values: {} }] });
  const json = JSON.stringify(view).replace(/</g, "\\u003c");
  const body = "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Changes in a drawer</title><style>" + asset("canopyx-grid.css") + asset("canopyx-changes.css") +
    asset("canopyx-ui-overlays.css") + "</style><script>" + asset("canopyx-grid.js") + "\n" + asset("canopyx-changes.js") + "\n" + asset("canopyx-ui-overlays.js") + "</script></head><body>" +
    "<dialog id=\"panel\" class=\"cx-drawer\" data-cx-drawer data-side=\"end\" aria-labelledby=\"panel-title\"><header data-cx-part=\"header\"><h2 id=\"panel-title\">Change set</h2></header>" +
    "<div data-cx-part=\"body\"><div id=\"host\"></div></div><footer data-cx-part=\"footer\"><button type=\"button\" data-cx-action=\"done\">Done</button></footer></dialog>" +
    "<script>window.ready=(async()=>{const drawer=CanopyX.drawer('#panel');await drawer.ready;drawer.open();window.actions=[];" +
    "document.getElementById('panel').addEventListener('cx-drawer:action',e=>actions.push(e.detail.action));" +
    "await CanopyX.createChangeList(document.getElementById('host'),{view:JSON.parse(" + JSON.stringify(json) + ")}).ready;})();</script></body></html>";
  await page.route("https://canopyx.test/drawer", route => route.fulfill({ contentType: "text/html", body }));
  await page.goto("https://canopyx.test/drawer");
  await page.evaluate(() => window.ready);
  const drawer = page.locator("#panel");
  await expect(drawer).toBeVisible();
  await drawer.locator(".cx-chg-item").getByRole("button", { name: "Copy path" }).click();
  await nextFrames(page);
  await expect(drawer).toBeVisible();
  if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Policies/a.xml");
  await drawer.getByRole("button", { name: "Done" }).click();
  await expect(drawer).not.toBeVisible();
  expect(await page.evaluate(() => window.actions)).toEqual(["done"]);
});
