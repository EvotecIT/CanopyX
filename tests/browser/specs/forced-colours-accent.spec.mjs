// Controls and marks with a solid accent fill in forced colours (docs/accessibility.md), with the shipped stylesheets. A host
// theme may map the accent to Highlight and HighlightText; the browser keeps those, and draws the page's colour behind the
// label of any control it still adjusts, so white text lands on white. Each control therefore takes the pair itself.
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { repo } from "./support.mjs";

const asset = name => fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/" + name + ".css"), "utf8");
const styles = ["canopyx-reporting", "canopyx-flow", "canopyx-editing", "canopyx-record-panel", "canopyx-highlight", "canopyx-calendar", "canopyx-timeline",
  "canopyx-plan", "canopyx-time-slider", "canopyx-ui-stepper", "canopyx-view-intents"].map(asset).join("\n");

// The buttons carry `state`, so the same markup gives the disabled ones.
const buttons = {
  "shared primary button": state => `<button class="cx-btn" data-variant="primary"${state}>Apply</button>`,
  "flow primary button": state => `<div class="cx-flow"><button class="cx-flow-btn cx-primary cx-flow-next"${state}>Next</button></div>`,
  "Save of an edited grid": state => `<div class="cx-data-grid"><div class="cx-editbar"><button class="cx-button cx-edit-save"${state}>Save</button></div></div>`,
  "record panel action": state => `<div class="cx-drawer"><div class="cx-record-footer"><button class="cx-record-btn cx-record-primary"${state}><span>Approve</span></button></div></div>`,
  "view proposal action": state => `<div class="cx-view-intent-actions"><button class="cx-button" data-variant="primary"${state}>Apply</button></div>`,
  "stepper Next": state => `<div class="cx-stepper-host"><div class="cx-stepper-footer"><button data-cx-stepper-action="next"${state}>Next</button></div></div>`,
  "stepper Finish": state => `<div class="cx-stepper-host"><div class="cx-stepper-footer"><button data-cx-stepper-action="finish"${state}>Finish</button></div></div>`
};
const marks = {
  "count on a button": [`<button class="cx-button">Filters <span class="badge" data-target>2</span></button>`],
  "flow step number": [`<div class="cx-flow"><div class="cx-flow-mark" data-cx-state="current"><span class="cx-flow-num" data-target>2</span></div></div>`],
  "finished stepper mark": [`<ol class="cx-stepper"><li class="cx-step" data-state="done"><button class="cx-step-btn"><span class="cx-step-marker" data-target>1</span></button></li></ol>`],
  "chosen day of the small calendar": [`<div class="cx-cal-mini"><div class="cx-cal-day" aria-selected="true"><span class="cx-cal-num" data-target>14</span></div></div>`],
  "today in a calendar": [`<div class="cx-cal-day cx-cal-today"><span class="cx-cal-num" data-target>15</span></div>`],
  "Today label of a plan": [`<div style="position:relative;height:40px"><span class="cx-plan-today" data-target>Today</span></div>`],
  "playing time slider": [`<div class="cx-time" data-playing="true"><button class="cx-btn icon cx-time-button" aria-pressed="true" data-target>II</button></div>`],
  "tick of the matches switch": [`<button class="cx-button cx-matches-toggle on" data-target>Matches only</button>`, "::before"]
};
const hostTheme = "html { --hfx-color-accent:Highlight;--hfx-color-accent-hover:Highlight;--hfx-color-accent-contrast:HighlightText; }";

async function open(page, body, host) {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.setContent(`<!DOCTYPE html><html lang="en"><head><title>Forced colours</title><style>${styles}</style><style>${host ? hostTheme : ""}</style></head><body class="cx-page"><div class="cx-host" data-cx-theme="light" style="height:auto;padding:20px">${body}</div></body></html>`);
  return page.evaluate(() => Object.fromEntries(["Highlight", "HighlightText", "ButtonFace", "GrayText"].map(name => {
    const probe = document.body.appendChild(document.createElement("i")); probe.style.cssText = "forced-color-adjust:none;color:" + name;
    const value = getComputedStyle(probe).color; probe.remove(); return [name, value];
  })));
}
const paint = (target, pseudo) => target.evaluate((element, pseudo) => {
  const style = getComputedStyle(element, pseudo);
  // WebKit has no forced-color-adjust and draws nothing behind the label; its colours are still checked.
  return { adjust: style.forcedColorAdjust ?? "none", background: style.backgroundColor, color: style.color, opacity: style.opacity };
}, pseudo || null);

for (const host of [false, true]) {
  const where = host ? "on a host page with a system accent" : "on its own";

  test(`accent buttons stay readable and keep their states in forced colours ${where}`, async ({ page }) => {
    const ids = Object.keys(buttons);
    const system = await open(page, ids.map((id, i) => `<section id="on${i}">${buttons[id]("")}</section><section id="off${i}">${buttons[id](" disabled")}</section><section id="aria${i}">${buttons[id](' aria-disabled="true"')}</section>`).join(""), host);
    const pair = (background, color) => ({ adjust: "none", background: system[background], color: system[color], opacity: "1" });
    for (const [i, id] of ids.entries()) {
      const button = page.locator(`#on${i} button`);
      await page.mouse.move(0, 0);
      expect.soft(await paint(button), id).toEqual(pair("Highlight", "HighlightText"));
      await button.hover();
      expect.soft(await paint(button), id + ", hovered").toEqual(pair("HighlightText", "Highlight"));
      await page.mouse.move(0, 0);
      await button.evaluate(element => element.focus({ focusVisible: true }));
      expect.soft(await button.evaluate(element => element.matches(":focus-visible") ? getComputedStyle(element).outlineStyle : "no focus"), id + ", focused").toBe("solid");
      for (const off of ["off", "aria"]) expect.soft(await paint(page.locator(`#${off}${i} button`)), `${id}, ${off === "off" ? "disabled" : "aria-disabled"}`).toEqual(pair("ButtonFace", "GrayText"));
    }
  });

  test(`accent marks stay readable in forced colours ${where}`, async ({ page }) => {
    const ids = Object.keys(marks);
    const system = await open(page, ids.map((id, i) => `<section id="mark${i}">${marks[id][0]}</section>`).join(""), host);
    for (const [i, id] of ids.entries()) {
      expect.soft(await paint(page.locator(`#mark${i} [data-target]`), marks[id][1]), id).toEqual({ adjust: "none", background: system.Highlight, color: system.HighlightText, opacity: "1" });
    }
  });
}
