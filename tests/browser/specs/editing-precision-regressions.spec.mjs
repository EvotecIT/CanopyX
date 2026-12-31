// Typed editors retain components the reader did not change and honour decimal steps written with an exponent.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { repo } from "./support.mjs";
import { serveGrid } from "./editing-support.mjs";

async function open(page, { kind = "datetime", editor = "date", value = "2026-03-28T12:34:56.789Z", timeZone = "utc", lang = "en" } = {}) {
  await serveGrid(page, { lang, view: { protocol: "canopyx/2", type: "grid", id: "precision", label: "Editor precision",
    source: { kind: "inline" }, selection: "none", search: false, pageSize: 10, timeZone,
    editing: { drawer: "never" }, columns: [{ id: "value", title: "Value", kind, editable: true, editor }],
    rows: [{ id: "a", cells: { value } }] } });
  await page.evaluate(async () => { window.grid = document.querySelector("[data-canopyx-host]").canopyx; await grid.beginEdit("a", "value"); });
  return page.locator("input.cx-editor");
}

test.beforeEach(async ({ page }) => {
  page.editorErrors = [];
  page.on("pageerror", error => page.editorErrors.push(error.message));
});
test.afterEach(async ({ page }) => {
  expect(page.editorErrors).toEqual([]);
  expect(await page.evaluate(() => window.errors)).toEqual([]);
});

for (const zone of ["utc", "local"]) test.describe(zone + " clock components", () => {
  test.use({ timezoneId: "Europe/Warsaw" });
  test("date-only edits retain seconds and milliseconds while observing a local DST transition", async ({ page }) => {
    const input = await open(page, { timeZone: zone });
    await expect(input).toHaveValue("2026-03-28");
    expect(await page.evaluate(() => grid.endEdit())).toBe(true);
    expect(await page.evaluate(() => grid.getChanges())).toEqual([]);
    await page.evaluate(() => grid.beginEdit("a", "value"));
    await input.fill("2026-03-29");
    expect(await page.evaluate(() => grid.endEdit())).toBe(true);
    expect(await page.evaluate(() => grid.getChanges()[0].values.value)).toBe(
      zone === "utc" ? "2026-03-29T12:34:56.789Z" : "2026-03-29T11:34:56.789Z");
    await page.evaluate(() => { grid.undo(); });
    expect(await page.evaluate(() => grid.getChanges())).toEqual([]);
    await page.evaluate(() => grid.beginEdit("a", "value"));
    await input.fill("");
    expect(await page.evaluate(() => grid.endEdit())).toBe(true);
    expect(await page.evaluate(() => grid.getChanges()[0].values.value)).toBeNull();
  });

  test("time and datetime inputs retain their displayed sub-minute components", async ({ page }, testInfo) => {
    for (const editor of ["time", "datetime"]) {
      const input = await open(page, { editor, timeZone: zone });
      const time = zone === "utc" ? "12:34:56.789" : "13:34:56.789";
      await expect.soft(input).toHaveValue(editor === "time" ? time : "2026-03-28T" + time);
      await testInfo.attach(editor + "-" + zone, { body: await input.screenshot(), contentType: "image/png" });
      expect(await page.evaluate(() => grid.endEdit())).toBe(true);
      expect(await page.evaluate(() => grid.getChanges())).toEqual([]);
      await page.evaluate(() => grid.beginEdit("a", "value"));
      await input.fill(editor === "time" ? "14:25:17.125" : "2026-03-29T14:25:17.125");
      expect(await page.evaluate(() => grid.endEdit())).toBe(true);
      const day = editor === "time" ? "2026-03-28" : "2026-03-29";
      const hour = zone === "utc" ? "14" : editor === "time" ? "13" : "12";
      expect.soft(await page.evaluate(() => grid.getChanges()[0].values.value)).toBe(day + "T" + hour + ":25:17.125Z");
    }
  });
});

for (const step of [1e-7, 1.5e-7, 1e-21, 1e-101]) test("number arrows retain the positive and negative exponent step " + step, async ({ page }) => {
  const input = await open(page, { kind: "number", editor: { type: "number", step }, value: 0 });
  await input.press("ArrowUp");
  expect.soft(Number(await input.inputValue())).toBe(step);
  await input.press("ArrowDown");
  expect.soft(Number(await input.inputValue())).toBe(0);
  await input.press("ArrowDown");
  expect.soft(Number(await input.inputValue())).toBe(-step);
  expect(await page.evaluate(() => grid.endEdit())).toBe(true);
  expect.soft(await page.evaluate(() => grid.getChanges()[0]?.values.value)).toBe(-step);
});

test("ordinary decimal and positive-exponent steps retain locale, bounds and undo", async ({ page }) => {
  for (const [step, start, min, max, lang, first, second] of [
    [0.01, 0.29, -0.01, 0.31, "pl", "0,3", "0,31"], [1e3, 0, -1000, 2000, "en", "1000", "2000"]
  ]) {
    const input = await open(page, { kind: "number", editor: { type: "number", step, min, max }, value: start, lang });
    await input.press("ArrowUp"); await expect(input).toHaveValue(first);
    await input.press("ArrowUp"); await expect(input).toHaveValue(second);
    await input.press("ArrowUp"); await expect(input).toHaveValue(second);
    expect(await page.evaluate(() => grid.endEdit())).toBe(true);
    expect(await page.evaluate(() => grid.getChanges()[0].values.value)).toBe(max);
    await page.evaluate(() => grid.undo());
    expect(await page.evaluate(() => grid.getChanges())).toEqual([]);
    await page.evaluate(() => grid.beginEdit("a", "value"));
    await input.fill(lang === "pl" ? "-0,01" : "-1000");
    await input.press("ArrowDown");
    expect(await page.evaluate(() => grid.endEdit())).toBe(true);
    expect(await page.evaluate(() => grid.getChanges()[0].values.value)).toBe(min);
  }
});

// The parts a native control offers are not in the page, so the keyboard walks them and raises each by one.
test.describe("native parts", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "The parts and keys of a native date and time differ between browsers.");
  test("a time takes seconds when its value has them or its editor asks for them", async ({ page }) => {
    for (const [value, seconds, offered] of [["2026-03-28T20:00:00Z", undefined, false], ["2026-03-28T20:00:30Z", undefined, true],
      ["2026-03-28T20:00:00Z", true, true], ["2026-03-28T20:00:30.250Z", true, true]]) {
      const input = await open(page, { editor: { type: "datetime", seconds }, value });
      expect(await input.evaluate(element => element.validity.valid)).toBe(true);
      for (let part = 0; part < 8; part++) { await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowRight"); }
      expect(await input.evaluate(element => element.validity.valid)).toBe(true);
      expect(await page.evaluate(() => grid.endEdit())).toBe(true);
      const after = await page.evaluate(() => grid.getChanges()[0].values.value), minute = text => text.slice(14, 16), second = text => text.slice(17, 19);
      expect(minute(after)).not.toBe(minute(value));
      expect(second(after) !== second(value)).toBe(offered);
    }
  });
});

test("only the time editors of a date and time column take seconds", async ({ page }) => {
  await open(page);
  for (const [kind, type] of [["datetime", "date"], ["text", "time"], ["number", "number"]]) {
    expect(await page.evaluate(async ([kind, type]) => {
      const errors = [], host = document.body.appendChild(document.createElement("div"));
      try {
        const other = CanopyX.createDataGrid(host, { view: { protocol: "canopyx/2", type: "grid", id: "refused", label: "Refused", source: { kind: "inline" }, selection: "none", rows: [], pageSize: 10,
          columns: [{ id: "value", title: "Value", kind, editable: true, editor: { type, seconds: true } }] }, onError: event => { errors.push(event.error.message); } });
        await other.ready; await other.loadEditing?.();
      } catch (error) { errors.push(error.message); }
      return errors.join();
    }, [kind, type])).toContain("seconds");
  }
});

test("a step accepts its multiples far from zero, and arrows leave each value for the next: the shared cases", async ({ page }) => {
  const cases = JSON.parse(fs.readFileSync(path.join(repo, "tests/fixtures/number-steps.json"), "utf8"));
  for (const { value, min, step, valid, next } of cases) {
    const input = await open(page, { kind: "number", editor: { type: "number", step, ...min !== undefined && { min } }, value: 7 });
    await input.fill(String(value));
    expect.soft(await page.evaluate(() => grid.endEdit()), value + " by " + step).toBe(valid);
    if (valid) await page.evaluate(() => grid.beginEdit("a", "value"));
    await input.press("ArrowUp");
    await expect.soft(input).toHaveValue(String(next));
  }
});

test("numbers are read in the groups their language writes them in", async ({ page }) => {
  for (const [lang, text, expected] of [
    ["en-IN", "12,34,567.5", 1234567.5], ["en-IN", "1,234,567", 1234567], ["en-IN", "1,23,4567", null], ["hi-IN", "-1,23,45,678", -12345678],
    ["en", "12,34,567", null], ["en", "1,234,567", 1234567], ["fr", "1\u202f234\u202f567,5", 1234567.5], ["fr", "1 234\u00a0567", 1234567],
    ["de-CH", "1'234'567.5", 1234567.5], ["de-CH", "1\u2019234\u2019567", 1234567], ["de-CH", "12'34", null]
  ]) {
    const input = await open(page, { kind: "number", editor: "number", value: 0, lang });
    await input.fill(text);
    expect.soft(await page.evaluate(() => grid.endEdit()), lang + " " + text).toBe(expected !== null);
    if (expected !== null) expect.soft(await page.evaluate(() => grid.getChanges()[0]?.values.value), lang + " " + text).toBe(expected);
  }
});
