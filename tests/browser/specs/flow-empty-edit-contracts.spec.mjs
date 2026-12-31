import { test, expect } from "@playwright/test";
import { mountContract as mount } from "./flow-contract-support.mjs";

for (const type of ["list", "multiChoice"]) for (const initial of [{}, { items: null }]) test(`an ${Object.hasOwn(initial, "items") ? "explicit null" : "omitted"} edit ${type} stays empty and unchanged through focus`, async ({ page }) => {
  await mount(page, [{ id: "items", type, label: "Items", path: "items", default: ["a"],
    ...(type === "multiChoice" ? { options: [{ value: "a", label: "A" }] } : {})
  }], "({onSubmit:detail=>{window.__proposal=detail;return {status:'saved'};}})", initial);
  expect(await page.evaluate(() => window.__api.getValues())).toEqual({ items: null });
  const input = page.locator('.cx-flow-stage [data-cx-field="items"] input').first();
  await input.press("Tab");
  expect(await page.evaluate(() => window.__api.getValues())).toEqual({ items: null });
  expect(await page.evaluate(() => window.__api.isDirty())).toBe(false);
  await page.evaluate(() => window.__api.submit());
  expect(await page.evaluate(() => window.__proposal.patch)).toEqual([]);
  await page.evaluate(() => window.__api.reset());
  if (type === "list") { await input.fill("a"); await input.press("Tab"); }
  else await input.check();
  expect(await page.evaluate(() => window.__api.getValues())).toEqual({ items: ["a"] });
  await page.evaluate(() => window.__api.submit());
  expect(await page.evaluate(() => window.__proposal.patch)).toEqual([{ op: "add", path: "/items", value: ["a"] }]);
});

test("a select's placeholder names its empty choice and answers nothing", async ({ page }) => {
  const options = [{ value: "a", label: "Ana" }];
  await mount(page, [{ id: "owner", type: "select", label: "Looked after by", placeholder: "Nobody yet", options },
    { id: "plain", type: "select", label: "Backup", options }], "({onSubmit:()=>({status:'saved'})})", {});
  const empty = id => page.locator(`.cx-flow-stage [data-cx-field="${id}"] select option:checked`);
  await expect(empty("owner")).toHaveText("Nobody yet");
  await expect(empty("plain")).toHaveText("(none)");
  expect(await page.evaluate(() => window.__api.getValues())).toEqual({ owner: null, plain: null });
});

test("editing saved settings doesn't call an empty optional step complete until the reader passes it", async ({ page }) => {
  await page.goto("about:blank");
  await mount(page, null, "({onSubmit:()=>({status:'saved'})})", { name: "Lab" }, {
    steps: [
      { id: "settings", title: "Settings", fields: [{ id: "name", type: "text", label: "Name", path: "name" }] },
      { id: "reason", title: "Reason", fields: [{ id: "why", type: "text", label: "Why", path: "why" }] },
      { id: "done", title: "Review", type: "review" }
    ]
  });
  const state = title => page.locator(".cx-flow-mark", { hasText: title }).getAttribute("data-cx-state");
  expect(await state("Reason")).toBe("incomplete");
  await page.locator(".cx-flow-next").click();
  await page.locator(".cx-flow-next").click();
  expect(await state("Settings")).toBe("complete");
  expect(await state("Reason")).toBe("complete");

  // A kept state knows which steps the reader passed.
  const passed = await page.evaluate(() => { const kept = window.__api.getState(); window.__api.reset(); return kept; });
  expect(await state("Reason")).toBe("incomplete");
  const start = await page.evaluate(() => window.__api.getState());
  await page.evaluate(kept => window.__api.setState(kept), passed);
  expect(await state("Reason")).toBe("complete");
  await page.evaluate(kept => window.__api.setState(kept), start);
  expect(await state("Reason")).toBe("incomplete");
  await page.locator(".cx-flow-next").click();
  await page.locator(".cx-flow-next").click();
  expect(await state("Reason")).toBe("complete");
});
