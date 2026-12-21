// Options found by searching (docs/flow.md#searching-for-options): hooks.options gets the text the reader types, a lookup
// keeps one answer and a multiple choice one per pick, answers keep their labels, a late or failed search never becomes an
// answer, and text nobody picked stops the step.
import { test, expect } from "@playwright/test";
import { openFlow, flowCall, field, next, waitForFlow } from "./flow-support.mjs";

const PEOPLE = [["u1", "Ann Archer", "Finance"], ["u2", "Anna Baker", "Finance"], ["u3", "Ben Carter", "Support"]].map(([value, label, description]) => ({ value, label, description }));
const DOC = {
  kind: "flow", version: 1, id: "owners", title: "Owners", initial: { deputy: "u9", team: ["u3"] },
  steps: [{ id: "people", title: "People", fields: [
    { id: "office", type: "select", label: "Office", options: [{ value: "a", label: "North" }, { value: "b", label: "South" }] },
    { id: "owner", type: "lookup", label: "Owner", source: "search", dependsOn: ["office"], required: true },
    { id: "backup", type: "lookup", label: "Backup", source: "search", dependsOn: ["office"] },
    { id: "helpers", type: "multiChoice", label: "Helpers", source: "search" },
    { id: "deputy", type: "lookup", label: "Deputy", source: "search", options: [{ value: "u9", label: "Zoe Zimmer" }] },
    { id: "team", type: "multiChoice", label: "Team", source: "search", options: [{ value: "u3", label: "Ben Carter" }], validation: { maxItems: 2 } }
  ] }, { id: "review", type: "review", title: "Review" }]
};

async function mount(page, width = 1000) {
  await page.setViewportSize({ width, height: 900 });
  await openFlow(page, "flow-mail-checks.html");
  await page.evaluate(([doc, people]) => {
    const old = document.querySelector("[data-canopyx-host]");
    old.canopyx.destroy(); old.remove();
    const host = document.createElement("div");
    host.setAttribute("data-canopyx-host", "");
    document.querySelector(".cx-main").prepend(host);
    window.__asked = [];
    window.CanopyX.createFlow(host, { flow: doc, hooks: { options: (id, values, { signal, search }) => {
      window.__asked.push({ id, office: values.office ?? null, search });
      if (search === "offline") throw new Error("The directory is offline.");
      const found = people.filter(person => person.label.toLowerCase().startsWith(search.toLowerCase()));
      return search === "a" ? new Promise(resolve => setTimeout(resolve, 900, found)) : found;
    } } });
  }, [DOC, PEOPLE]);
  await waitForFlow(page);
}
const box = (page, id) => field(page, id).getByRole("combobox");
const options = (page, id) => field(page, id).getByRole("option");
const chips = (page, id) => field(page, id).getByRole("listitem");

test("a lookup asks the host as the reader types and keeps the label of the answer", async ({ page }) => {
  await mount(page);
  // Nothing is asked before the reader types, and a stored answer shows the label the document gives it.
  expect(await page.evaluate(() => window.__asked)).toEqual([]);
  await expect(box(page, "deputy")).toHaveValue("Zoe Zimmer");

  await box(page, "owner").pressSequentially("a");
  await page.waitForFunction(() => window.__asked.length === 1);
  await box(page, "owner").pressSequentially("nna");
  await expect(options(page, "owner")).toHaveText(["Anna BakerFinance"]);
  // The slower answer to "a" arrives later and changes nothing.
  await page.waitForTimeout(1000);
  await expect(options(page, "owner")).toHaveCount(1);
  await box(page, "owner").press("Enter");
  await expect(box(page, "owner")).toHaveValue("Anna Baker");
  expect((await flowCall(page, "getValues")).owner).toBe("u2");

  await next(page);
  await expect(page.locator(".cx-flow-stage")).toContainText("Anna Baker");
  await page.getByLabel("Show changes only").click();
  await expect(page.locator(".cx-flow-stage")).toContainText("Zoe Zimmer");
  await expect(page.locator(".cx-flow-stage")).toContainText("Ben Carter");
});

test("a search names the answers it depends on, and a change of those empties it", async ({ page }) => {
  await mount(page);
  await field(page, "office").locator("select").selectOption({ label: "North" });
  await box(page, "owner").fill("ben");
  await options(page, "owner").click();
  expect((await page.evaluate(() => window.__asked)).at(-1)).toEqual({ id: "owner", office: "a", search: "ben" });
  await field(page, "office").locator("select").selectOption({ label: "South" });
  await expect(box(page, "owner")).toHaveValue("");
  expect((await flowCall(page, "getValues")).owner).toBeNull();
});

test("a change of what a search depends on drops a search still running for an empty answer", async ({ page }) => {
  await mount(page);
  await field(page, "office").locator("select").selectOption({ label: "North" });
  // The search for "a" answers late, after the office changes.
  await box(page, "owner").pressSequentially("a");
  await page.waitForFunction(() => window.__asked.length === 1);
  await field(page, "office").locator("select").selectOption({ label: "South" });
  await page.waitForTimeout(1000);
  await expect(options(page, "owner")).toHaveCount(0);
  await expect(box(page, "owner")).toHaveValue("");
  expect((await flowCall(page, "getValues")).owner).toBeNull();
});

test("a change of what a search depends on clears the message about text nobody picked", async ({ page }) => {
  await mount(page);
  await field(page, "office").locator("select").selectOption({ label: "North" });
  await box(page, "backup").fill("somebody");
  await box(page, "backup").press("Tab");
  await expect(box(page, "backup")).toHaveAttribute("aria-invalid", "true");
  await field(page, "office").locator("select").selectOption({ label: "South" });
  await expect(box(page, "backup")).toHaveValue("");
  await expect(box(page, "backup")).not.toHaveAttribute("aria-invalid", "true");
  await expect(field(page, "backup").locator(".cx-flow-error").last()).toBeHidden();
});

test("text nobody picked in a multiple choice stops the step when Enter follows Escape", async ({ page }) => {
  await mount(page);
  await box(page, "owner").fill("ben");
  await options(page, "owner").click();
  await box(page, "team").fill("somebody");
  await box(page, "team").press("Escape");
  await box(page, "team").press("Enter");
  await expect(box(page, "team")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".cx-flow-stage")).not.toContainText("Ready to submit");
});

test("searching a multiple choice without picking leaves it unanswered", async ({ page }) => {
  await mount(page);
  await box(page, "helpers").fill("zz");
  await box(page, "helpers").fill("");
  expect((await flowCall(page, "getValues")).helpers).toBeNull();
  expect(await flowCall(page, "isDirty")).toBe(false);
});

test("a typed label that matches a suggestion keeps its label as a pick does", async ({ page }) => {
  await mount(page);
  await box(page, "owner").fill("Anna Baker");
  await expect(options(page, "owner")).toHaveText(["Anna BakerFinance"]);
  await box(page, "owner").press("Tab");
  expect((await flowCall(page, "getValues")).owner).toBe("u2");
  await next(page);
  await expect(page.locator(".cx-flow-stage")).toContainText("Anna Baker");
  await expect(page.locator(".cx-flow-stage")).not.toContainText("u2");
});

test("a failed search reads in the list, and text nobody picked stops the step", async ({ page }) => {
  await mount(page);
  await box(page, "owner").fill("offline");
  await expect(field(page, "owner").locator(".cx-editor-note")).toHaveText("The options could not load: The directory is offline.");
  await box(page, "owner").fill("ben");
  await options(page, "owner").click();
  await box(page, "team").fill("somebody");
  await expect(field(page, "team").locator(".cx-editor-note")).toHaveText("No matches");
  await next(page);
  await expect(field(page, "team").locator(".cx-flow-error").last()).toBeVisible();
  await expect(box(page, "team")).toHaveAttribute("aria-invalid", "true");
});

for (const width of [1000, 390]) test(`several answers are chips the keyboard and the pointer can change at ${width} px`, async ({ page }) => {
  await mount(page, width);
  const team = async () => (await flowCall(page, "getValues")).team;
  await expect(chips(page, "team")).toHaveText(["Ben Carter×"]);
  await box(page, "team").fill("an");
  await expect(options(page, "team")).toHaveCount(2);
  await box(page, "team").press("ArrowDown");
  await box(page, "team").press("Enter");
  expect(await team()).toEqual(["u3", "u2"]);
  await expect(box(page, "team")).toHaveValue("");
  await expect(box(page, "team")).toBeFocused();
  await expect(box(page, "team")).toHaveAttribute("aria-description", "Ben Carter, Anna Baker");
  // What is chosen already is not offered again.
  await box(page, "team").fill("an");
  await expect(options(page, "team")).toHaveText(["Ann ArcherFinance"]);
  await box(page, "team").press("Escape");
  await box(page, "team").fill("");

  const remove = field(page, "team").getByRole("button", { name: "Remove Ben Carter" });
  if (width === 390) expect((await remove.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await remove.click();
  expect(await team()).toEqual(["u2"]);
  await expect(box(page, "team")).toBeFocused();
  await box(page, "team").press("Backspace");
  expect(await team()).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
