import { expect, test } from "@playwright/test";
import { field, flowCall, next, openFlow, recordEvents } from "./flow-support.mjs";
import { documentOf, mountRuntime } from "./flow-host-regression-support.mjs";

async function mountSettings(page, timeout = 30000) {
  await openFlow(page, "flow-mail-checks.html");
  await page.evaluate(async timeout => {
    const host = document.querySelector("[data-canopyx-host]");
    host.canopyx.destroy();
    window.savedDrafts = [];
    host.addEventListener("canopyx:flowSubmit", event => {
      event.stopPropagation();
      window.submitted = JSON.parse(JSON.stringify(event.detail));
      window.submittedSecret = event.detail.secret("token");
      event.detail.respondWith({ status: "saved" });
    });
    const flow = {
      kind: "flow", version: 1, id: "settings", title: "Settings", baseline: "rev-1",
      draft: "host", initial: { host: "old.example.com" },
      steps: [{ id: "settings", title: "Connection", fields: [
        { id: "host", type: "text", label: "Host", required: true, path: "mail.host" },
        { id: "token", type: "secret", label: "Token", required: true }
      ] }, { id: "review", type: "review", title: "Review" }]
    };
    await window.CanopyX.createFlow(host, { flow, timeout, hooks: {
      validateFlow: () => window.validateSettings?.(),
      draftStore: { load: () => null, save: (id, draft) => window.savedDrafts.push(draft), clear: () => window.savedDrafts.push("cleared") }
    } }).ready;
  }, timeout);
}

test("a draft proposal shares the submit payload without moving the form or saving the draft", async ({ page }) => {
  await mountSettings(page);
  const events = await recordEvents(page);
  const host = field(page, "host").locator("input");
  const token = field(page, "token").locator("input");
  await host.fill("");
  await host.focus();
  const before = await flowCall(page, "getState");
  expect(await flowCall(page, "proposal")).toBeNull();
  expect(await flowCall(page, "getState")).toEqual(before);
  await expect(host).toBeFocused();
  await expect(host).not.toHaveAttribute("aria-invalid", "true");

  await host.fill("draft.example.com");
  await token.fill("sample-token");
  expect(await page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.saveDraft())).toBe(true);
  const observed = await page.evaluate(async () => {
    const api = document.querySelector("[data-canopyx-host]").canopyx;
    const state = api.getState(), draft = JSON.stringify(window.savedDrafts);
    const proposal = await api.proposal();
    window.draftProposal = proposal;
    return {
      payload: JSON.parse(JSON.stringify(proposal)),
      live: proposal.signal instanceof AbortSignal && !proposal.signal.aborted,
      reads: [proposal.secret("token"), proposal.secret("token")],
      sameState: JSON.stringify(api.getState()) === JSON.stringify(state),
      sameDraft: JSON.stringify(window.savedDrafts) === draft,
      submitted: window.submitted ?? null
    };
  });
  expect(observed).toEqual({
    payload: {
      kind: "flowSubmission", flow: "settings", version: 1, mode: "edit", baseline: "rev-1",
      values: { host: "draft.example.com" }, secrets: { token: { state: "set" } },
      changes: [{ field: "host", path: "mail.host", from: "old.example.com", to: "draft.example.com" }],
      patch: [{ op: "replace", path: "/mail/host", value: "draft.example.com" }]
    },
    live: true, reads: ["sample-token", null], sameState: true, sameDraft: true, submitted: null
  });
  await expect(token).toBeVisible();
  expect((await events()).map(event => event.name)).not.toContain("flowSubmitted");
  expect((await flowCall(page, "submit")).status).toBe("saved");
  expect(await page.evaluate(() => [window.submitted, window.submittedSecret, window.draftProposal.signal.aborted]))
    .toEqual([observed.payload, "sample-token", true]);
  expect(await flowCall(page, "proposal")).toBeNull();
});

test("draft proposals revoke unread secrets and cancel stale validation", async ({ page }) => {
  await mountSettings(page, 1000);
  await field(page, "token").locator("input").fill("sample-token");
  await page.evaluate(async () => {
    const api = document.querySelector("[data-canopyx-host]").canopyx;
    window.expiringProposal = await api.proposal();
  });
  await expect.poll(() => page.evaluate(() => window.expiringProposal.signal.aborted)).toBe(true);
  expect(await page.evaluate(() => window.expiringProposal.secret("token"))).toBeNull();

  await page.evaluate(async () => {
    const api = document.querySelector("[data-canopyx-host]").canopyx;
    window.previousProposal = await api.proposal();
    window.validateSettings = () => new Promise(resolve => { window.finishValidation = resolve; });
    window.pendingProposal = api.proposal();
  });
  await expect.poll(() => page.evaluate(() => typeof window.finishValidation)).toBe("function");
  await field(page, "host").locator("input").fill("new.example.com");
  expect(await page.evaluate(async () => {
    const pending = await window.pendingProposal;
    window.finishValidation();
    return [pending, window.previousProposal.signal.aborted, window.previousProposal.secret("token")];
  })).toEqual([null, true, null]);

  expect(await page.evaluate(async () => {
    const api = document.querySelector("[data-canopyx-host]").canopyx;
    delete window.validateSettings;
    const proposal = await api.proposal();
    api.destroy();
    return [proposal.signal.aborted, proposal.secret("token")];
  })).toEqual([true, null]);
});


test("the configured proposal timeout also applies when no host parts load", async ({ page }, testInfo) => {
  const timeout = 300;
  expect(await mountRuntime(page, testInfo, documentOf([{ id: "settings", title: "Settings", fields: [
    { id: "token", type: "secret", label: "Token", required: true }
  ] }]), `({ timeout: ${timeout} })`)).toBeNull();
  await field(page, "token").locator("input").fill("sample-token");
  expect(await page.evaluate(async () => {
    window.expiringProposal = await window.__api.proposal();
    return window.expiringProposal.signal.aborted;
  })).toBe(false);
  await expect.poll(() => page.evaluate(() => window.expiringProposal.signal.aborted), { timeout: 2000 }).toBe(true);
  expect(await page.evaluate(() => window.expiringProposal.secret("token"))).toBeNull();
});

test("a draft proposal of some steps reads only their answers, also while a check on a later step runs", async ({ page }) => {
  await openFlow(page, "flow-mail-checks.html");
  await page.evaluate(async () => {
    const host = document.querySelector("[data-canopyx-host]");
    host.canopyx.destroy();
    const flow = {
      kind: "flow", version: 1, id: "settings", title: "Settings", baseline: "rev-1", initial: { host: "old.example.com" }, storedSecrets: ["token"],
      steps: [
        { id: "settings", title: "Connection", fields: [
          { id: "host", type: "text", label: "Host", required: true, path: "mail.host" },
          { id: "token", type: "secret", label: "Token" }
        ] },
        { id: "apply", title: "Apply", fields: [
          { id: "reason", type: "textarea", label: "Reason", required: true },
          { id: "key", type: "secret", label: "Key", required: true }
        ], checks: [{ id: "preview", label: "Preview", required: "run" }] },
        { id: "review", type: "review", title: "Review" }
      ]
    };
    window.read = null;
    const api = window.CanopyX.createFlow(host, { flow, hooks: {
      submit: async () => { window.during = await api.proposal({ steps: ["settings"] }); return { status: "saved" }; },
      check: async () => {
        const proposal = await api.proposal({ steps: ["settings"] });
        window.read = proposal && { ...JSON.parse(JSON.stringify(proposal)), token: proposal.secret("token"), key: proposal.secret("key") };
        window.scoped = proposal;
        return { status: proposal ? "pass" : "fail", message: proposal ? "Read." : "Not read." };
      }
    } });
    await api.ready;
  });
  await field(page, "host").locator("input").fill("new.example.com");
  await field(page, "token").locator("input").fill("typed-token");
  expect(await page.evaluate(async () => {
    const api = document.querySelector("[data-canopyx-host]").canopyx;
    return [await api.proposal(), (await api.proposal({ steps: ["settings"] }))?.values];
  })).toEqual([null, { host: "new.example.com" }]);
  await expect(page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.proposal({ steps: ["review"] }))).rejects.toThrow(/step 'review'/);
  await expect(page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.proposal({ step: "settings" }))).rejects.toThrow(/steps/);
  await expect(page.evaluate(() => document.querySelector("[data-canopyx-host]").canopyx.proposal(null))).rejects.toThrow(/steps/);

  await next(page);
  await field(page, "reason").locator("textarea").fill("Move the relay.");
  await field(page, "key").locator("input").fill("apply-key");
  // Next runs the required check, which reads the first step while the navigation waits for it.
  await next(page);
  await expect(page.locator(".cx-flow-review")).toBeVisible();
  expect(await page.evaluate(() => window.read)).toEqual({
    kind: "flowSubmission", flow: "settings", version: 1, mode: "edit", baseline: "rev-1",
    values: { host: "new.example.com" }, secrets: { token: { state: "set" } },
    changes: [{ field: "host", path: "mail.host", from: "old.example.com", to: "new.example.com" }],
    patch: [{ op: "replace", path: "/mail/host", value: "new.example.com" }],
    token: "typed-token", key: null
  });
  // While the host handles the submission there is no draft to read, and the one the check read has retired.
  await page.locator(".cx-flow-actions .cx-flow-next").click();
  await expect(page.locator(".cx-flow-result")).toBeVisible();
  expect(await page.evaluate(() => [window.during, window.scoped.signal.aborted])).toEqual([null, true]);
});
