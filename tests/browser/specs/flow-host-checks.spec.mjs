// Server checks (docs/flow.md#server-checks): a check runs through hooks.check with a signal, shows running, pass, warning
// and fail with details, marks its result stale when a tested answer changes, gates Next as the document asks, reads each
// secret it tests once, can be cancelled, fails in place on the host's timeout, and reports its result in the proposal.
import { test, expect } from "@playwright/test";
import { openFlow, flowCall, field, next, stepTitle, recordEvents } from "./flow-support.mjs";

const check = (page, id) => page.locator(`.cx-flow-check-item[data-cx-check="${id}"]`);

async function mountPendingCheck(page, timeout = 30000) {
  await page.evaluate(timeout => {
    const old = document.querySelector("[data-canopyx-host]");
    const doc = old.canopyx.flow;
    old.canopyx.destroy(); old.remove();
    const host = document.createElement("div");
    host.setAttribute("data-canopyx-host", "");
    document.querySelector(".cx-main").prepend(host);
    window.__aborted = false; window.__completeCheck = null;
    window.CanopyX.createFlow(host, { flow: doc, timeout, hooks: { check: (id, values, { signal }) => new Promise(resolve => {
      window.__completeCheck = resolve;
      signal.addEventListener("abort", () => { window.__aborted = true; });
    }) } });
  }, timeout);
  await page.waitForSelector("[data-canopyx-host][data-cx-ready]", { state: "attached" });
}

async function completeCheck(page, result) {
  await expect.poll(() => page.evaluate(() => typeof window.__completeCheck)).toBe("function");
  await page.evaluate(result => { window.__completeCheck(result); window.__completeCheck = null; }, result);
}

test("a check runs, shows its details, and goes stale when a tested answer changes", async ({ page }) => {
  await openFlow(page, "flow-mail-checks.html");
  await mountPendingCheck(page);
  const events = await recordEvents(page);
  await page.getByRole("button", { name: "Test the connection" }).click();
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "running");
  await completeCheck(page, { status: "pass", details: [{ label: "Greeting", value: "220 mail.example.com ESMTP ready" }] });
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "pass");
  await expect(check(page, "connection").locator(".cx-flow-check-details")).toContainText("220 mail.example.com ESMTP ready");
  await field(page, "host").locator("input").fill("other.example.com");
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "stale");
  // A field the check does not test leaves its result alone.
  await field(page, "port").locator("input").fill("587");
  expect((await events()).filter(event => event.name === "error")).toEqual([]);
});

test("Next runs a required check, and a warning needs an acknowledgement first", async ({ page }) => {
  await openFlow(page, "flow-mail-checks.html");
  await field(page, "host").locator("input").fill("slow.example.com");
  await next(page);
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "warning");
  await expect(stepTitle(page)).toHaveText("Which server sends the mail?");
  await expect(page.locator(".cx-flow-summary")).toContainText("Test the connection");
  await check(page, "connection").locator(".cx-flow-check-ack input").check();
  await next(page);
  await expect(stepTitle(page)).toHaveText("How does it sign in?");
});

test("a failed check shows the host's field messages and keeps the reader on the step", async ({ page }) => {
  await openFlow(page, "flow-mail-checks.html");
  await mountPendingCheck(page);
  const failure = { status: "fail", fieldErrors: { host: "Not reachable from the service." } };
  await field(page, "host").locator("input").fill("fail.example.com");
  await next(page);
  await completeCheck(page, failure);
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "fail");
  await expect(field(page, "host").locator(".cx-flow-error")).toHaveText("Not reachable from the service.");
  await expect(stepTitle(page)).toHaveText("Which server sends the mail?");
  const retry = check(page, "connection").getByRole("button", { name: "Run “Test the connection” again" });
  await expect(retry).toHaveText("Run again");
  await expect(retry).toHaveClass(/cx-primary/);
  await retry.click();
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "running");
  await completeCheck(page, failure);
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "fail");
});

test("a pass-required check reads the typed secret once and blocks Next until it passes", async ({ page }) => {
  await openFlow(page, "flow-mail-checks.html");
  await page.evaluate(() => {
    window.__reads = [];
    document.addEventListener("canopyx:flowCheck", event => window.__reads.push(event.detail.result.status), true);
  });
  await next(page);
  await expect(stepTitle(page)).toHaveText("How does it sign in?");
  await field(page, "password").locator("input").fill("short");
  await next(page);
  await expect(check(page, "sign-in-test")).toHaveAttribute("data-cx-state", "fail");
  await expect(stepTitle(page)).toHaveText("How does it sign in?");
  await field(page, "password").locator("input").fill("long-enough-password");
  await expect(check(page, "sign-in-test")).toHaveAttribute("data-cx-state", "stale");
  await next(page);
  await expect(stepTitle(page)).toHaveText("Where does the mail go?");
  expect(await page.evaluate(() => window.__reads)).toEqual(["pass", "fail", "pass"]);
});

test("Cancel aborts a running check through its signal, and a slow hook fails on the timeout", async ({ page }) => {
  await openFlow(page, "flow-mail-checks.html");
  await mountPendingCheck(page);
  await page.getByRole("button", { name: "Test the connection" }).click();
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "running");
  await check(page, "connection").getByRole("button", { name: "Cancel" }).click();
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "none");
  expect(await page.evaluate(() => window.__aborted)).toBe(true);

  await mountPendingCheck(page, 150);
  await page.waitForSelector("[data-canopyx-host][data-cx-ready]", { state: "attached" });
  expect(await flowCall(page, "runCheck", "connection")).toMatchObject({ status: "fail" });
  await expect(check(page, "connection")).toHaveAttribute("data-cx-state", "fail");
  await expect(check(page, "connection")).toContainText("The host did not answer in time.");
  expect(await page.evaluate(() => window.__aborted)).toBe(true);
});

test("the proposal carries the checks that ran on the submitted answers", async ({ page }) => {
  await openFlow(page, "flow-mail-checks.html");
  await page.evaluate(() => document.addEventListener("canopyx:flowSubmit", event => { window.__checks = event.detail.checks; }, { capture: true }));
  await flowCall(page, "runCheck", "connection");
  await flowCall(page, "runCheck", "sign-in-test");
  await flowCall(page, "setValues", { host: "other.example.com" });
  await flowCall(page, "runCheck", "connection");
  // A stale result stays out of the proposal: the sign-in test ran on the old server name.
  expect(await flowCall(page, "submit")).toBeNull();
  await flowCall(page, "runCheck", "sign-in-test");
  expect(await flowCall(page, "submit")).toMatchObject({ status: "saved" });
  await expect(page.locator(".cx-flow-result")).toBeVisible();
  const checks = await page.evaluate(() => window.__checks);
  expect(Object.keys(checks).sort()).toEqual(["connection", "sign-in-test"]);
  expect(checks.connection.status).toBe("pass");
  expect(Date.parse(checks.connection.at)).not.toBeNaN();
});

test("a plain flow beside a host-connected flow stays plain: it edits, resets and goes away without errors", async ({ page }) => {
  // Both mount as the page loads; the plain flow needs only the forms and flow parts, so it is usually built before the
  // feature parts its neighbour loads, and those parts must leave it alone.
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    const host = window.__plainHost = document.createElement("div");
    document.body.appendChild(host);
    window.__plain = window.CanopyX.createFlow(host, { flow: { kind: "flow", version: 1, id: "plain", title: "Plain", steps: [
      { id: "one", title: "What is it called?", fields: [{ id: "name", type: "text", label: "Name" }] }, { id: "review", type: "review" }] } });
  }));
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await openFlow(page, "flow-mail-checks.html");
  const result = await page.evaluate(async () => {
    const api = window.__plain;
    await api.ready;
    await api.setValues({ name: "Relay" });
    const moved = await api.next();
    const review = window.__plainHost.querySelector(".cx-flow-stage");
    const extras = [".cx-flow-review-checks", ".cx-flow-command", ".cx-flow-preview", ".cx-flow-preset-line"].filter(selector => review.querySelector(selector));
    let stepState = null;
    try { api.setStepState("one", { state: "complete" }); } catch (error) { stepState = error.message; }
    api.reset();
    const step = api.getStep();
    api.destroy();
    return { moved, extras, stepState, step, left: window.__plainHost.children.length };
  });
  expect(result).toEqual({ moved: true, extras: [], stepState: "CanopyX: this flow does not use setStepState.", step: "one", left: 0 });
  expect(errors).toEqual([]);
});

for (const theme of ["light", "dark"]) test(`review checks show changed details in ${theme} theme`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: theme });
  if (theme === "dark") await page.setViewportSize({ width: 390, height: 844 });
  await openFlow(page, theme === "dark" ? "flow-mail-checks-dark.html" : "flow-mail-checks.html");
  await page.evaluate(async () => {
    const host = document.querySelector("[data-canopyx-host]");
    host.canopyx.destroy();
    const flow = {
      kind: "flow", version: 1, id: "settings", title: "Settings",
      initial: { port: 25 },
      steps: [{ id: "connection", title: "Connection",
        fields: [{ id: "port", type: "number", label: "Port" }],
        checks: [{ id: "connect", label: "Test connection", fields: ["port"] }]
      }, { id: "review", type: "review" }]
    };
    await window.CanopyX.createFlow(host, { flow, hooks: {
      check: async () => {
        if (window.holdCheck) await new Promise(resolve => { window.finishCheck = resolve; });
        return { status: "warning", message: "A setting changed.", details: [
          { label: "Negotiated port", value: 587, was: 25, tone: "warning" },
          { label: "TLS", value: true, was: false, tone: "success" },
          { label: "Greeting", value: "<b>Ready</b>" },
          { label: "Rejected metadata", value: "Plain text", was: {}, tone: "unknown" },
          { label: "Previous text", value: "Replaced", was: "x" + "😀".repeat(1000) }
        ] };
      }
    } }).ready;
  });
  await field(page, "port").locator("input").fill("587");
  const result = await flowCall(page, "runCheck", "connect");
  expect(result.details).toEqual([
    { label: "Negotiated port", value: "587", was: "25", tone: "warning" },
    { label: "TLS", value: "true", was: "false", tone: "success" },
    { label: "Greeting", value: "<b>Ready</b>" },
    { label: "Rejected metadata", value: "Plain text" },
    { label: "Previous text", value: "Replaced", was: "x" + "😀".repeat(999) }
  ]);
  await next(page);
  const checkGroup = page.getByRole("region", { name: "Checks" });
  const detail = checkGroup.locator(".cx-flow-check-details > div").filter({ hasText: "Negotiated port" });
  await expect(detail).toContainText("Was: 25");
  await expect(detail).toContainText("Warning");
  await expect(checkGroup.getByText("Was: false")).toBeVisible();
  await expect(checkGroup.getByText("<b>Ready</b>", { exact: true })).toBeVisible();
  const answer = page.locator(".cx-flow-review-lists .cx-flow-changed");
  const presentation = node => {
    const current = getComputedStyle(node.querySelector(".cx-flow-now"));
    const previous = getComputedStyle(node.querySelector(".cx-flow-was"));
    return { weight: current.fontWeight, color: current.color, previousSize: previous.fontSize, previousColor: previous.color };
  };
  expect(await detail.evaluate(presentation)).toEqual(await answer.evaluate(presentation));
  const cells = await detail.evaluate(node => {
    const label = node.querySelector("dt").getBoundingClientRect();
    const value = node.querySelector("dd").getBoundingClientRect();
    return { labelRight: label.right, valueLeft: value.left };
  });
  expect(cells.valueLeft).toBeGreaterThan(cells.labelRight);
  const tone = detail.getByText("Warning", { exact: true });
  await expect(tone).not.toHaveCSS("color", await detail.getByText("Was: 25").evaluate(node => getComputedStyle(node).color));
  expect(await tone.evaluate(node => getComputedStyle(node).colorScheme)).toBe(theme);

  await page.evaluate(() => { window.holdCheck = true; });
  const rerun = checkGroup.getByRole("button", { name: /Run “Test connection” again/ });
  await rerun.focus();
  await rerun.press("Enter");
  await expect(page.locator(".cx-flow [aria-live=polite]").filter({ hasText: "Test connection" })).toHaveText("Test connection · Checking…");
  await expect(rerun).toBeFocused();
  await page.evaluate(() => window.finishCheck());
  await expect(detail).toBeVisible();
  await expect(rerun).toBeFocused();
});
