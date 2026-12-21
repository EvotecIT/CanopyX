// Choice cards (docs/flow.md#choice-layouts): balanced rows by default, one row, a fixed grid or a stack, one column on a
// narrow host, and a card reached with the keyboard clear of the sticky action bar.
import { test, expect } from "@playwright/test";
import { openFlow } from "./flow-support.mjs";

const options = count => ["Same as before", "Whole forest", "Domains", "Domain controllers", "Sites", "Servers"].slice(0, count)
  .map((label, index) => ({ value: "o" + index, label, description: "Where the run looks." }));

/** The number of cards in each row of every choice field, for a flow of these choice fields in a host this wide. */
async function rows(page, width, fields) {
  return page.evaluate(async ([width, fields]) => {
    const host = document.body.appendChild(document.createElement("div"));
    host.style.width = width + "px";
    const flow = window.CanopyX.createFlow(host, { flow: { kind: "flow", version: 1, id: "where", title: "Where", steps: [{ id: "only", title: "Only", fields }] } });
    await flow.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const result = [...host.querySelectorAll(".cx-flow-cards")].map(group => {
      const tops = new Map();
      for (const card of group.children) { const top = Math.round(card.getBoundingClientRect().top); tops.set(top, (tops.get(top) || 0) + 1); }
      return [...tops.values()].join("+");
    });
    flow.destroy(); host.remove();
    return result;
  }, [width, fields]);
}

const choice = (id, count, extra = {}) => ({ id, type: "choice", label: id, display: "cards", options: options(count), ...extra });

test("choice cards balance their rows, follow their layout and stack on a narrow host", async ({ page }) => {
  await openFlow(page, "flow-pause.html");
  const fields = [choice("four", 4), choice("five", 5), choice("row", 4, { layout: "row" }), choice("grid", 6, { layout: "grid", layoutColumns: 3 }), choice("stack", 4, { layout: "stack" })];
  // The automatic fill put four cards as three and one, and five as four and one.
  expect(await rows(page, 1000, fields)).toEqual(["2+2", "3+2", "4", "3+3", "1+1+1+1"]);
  expect(await rows(page, 360, fields)).toEqual(["1+1+1+1", "1+1+1+1+1", "1+1+1+1", "1+1+1+1+1+1", "1+1+1+1"]);
});

test("a choice card reached with the keyboard is wholly clear of the sticky action bar", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 420 });
  await openFlow(page, "flow-pause.html");
  await page.evaluate(async fields => {
    document.body.replaceChildren();
    const host = document.body.appendChild(document.createElement("div"));
    window.flow = window.CanopyX.createFlow(host, { flow: { kind: "flow", version: 1, id: "run", title: "Run", steps: [{ id: "only", title: "Only", fields }] } });
    await window.flow.ready;
    scrollTo(0, 0);
  }, [{ id: "name", type: "text", label: "Name" }, { id: "notes", type: "textarea", label: "Notes", rows: 6 }, choice("where", 4, { layout: "stack" })]);
  // The radio is a hidden 1 px input at the card's corner; the card is what has to show above the bar. Focus moves to it
  // directly, as Tab does in Chromium and Firefox: Safari's Tab skips radios unless the reader turns that on.
  const card = page.locator('[data-cx-field="where"] .cx-flow-card').first();
  await card.locator("input").focus();
  await expect(card.locator("input")).toBeFocused();
  await expect.poll(async () => {
    const [box, bar] = await Promise.all([card.boundingBox(), page.locator(".cx-flow-actions").boundingBox()]);
    return box.y + box.height <= bar.y;
  }).toBe(true);
});
