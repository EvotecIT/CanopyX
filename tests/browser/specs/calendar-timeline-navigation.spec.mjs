// Resource timeline navigation (docs/resource-timeline.md#zoom-and-pan): continuous zoom from the wheel, pinches and the keyboard
// around the pointer or focus, moving between zoom steps, the author's zoom bounds, panning by dragging empty lanes and with
// Shift and the wheel, and stacking deeper than four sub-rows with "+N more". Wheel events are synthetic and deterministic.
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";
import { nextFrames } from "./support.mjs";
import { openBuilt, timelinePage } from "./calendar-support.mjs";

const live = page => page.locator(".cx-cal > .cx-live");
/** The unit width, the scroll position and the lanes' width. */
/** Scrolls the lanes to the start of the span, so a pan has room. */
const toStart = page => page.evaluate(() => { document.querySelector(".cx-tl-main").scrollLeft = 0; return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
const axis = page => page.evaluate(() => {
  const main = document.querySelector(".cx-tl-main"), cell = document.querySelector(".cx-tl-lower > .cx-tl-hcell");
  return { width: Number.parseFloat(cell.style.width), left: main.scrollLeft, top: main.scrollTop, view: main.clientWidth, zoom: window.api.getCalendar().zoom };
});
/** A synthetic wheel event at a point of the lanes (a fraction of their width), returning whether the page cancelled it. */
const wheel = (page, init, at = 0.5) => page.evaluate(([init, at]) => {
  const box = document.querySelector(".cx-tl-main").getBoundingClientRect(), x = box.left + box.width * at, y = box.top + 120;
  const target = init.overTree ? document.querySelector(".cx-tl-tree .cx-row") : document.elementFromPoint(x, y);
  const event = new WheelEvent("wheel", { deltaY: 0, deltaX: 0, deltaMode: 0, ...init, clientX: x, clientY: y, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}, [init, at]);
/** The unit position (in units, fractional) under a point of the lanes. */
const unitAt = (page, at) => page.evaluate(at => {
  const main = document.querySelector(".cx-tl-main"), width = Number.parseFloat(document.querySelector(".cx-tl-lower > .cx-tl-hcell").style.width);
  return (main.scrollLeft + main.clientWidth * at) / width;
}, at);
/** The first day (a day number) of the unit under a point of the lanes, from its cells. */
const dayAt = (page, at) => page.evaluate(at => {
  const main = document.querySelector(".cx-tl-main"), width = Number.parseFloat(document.querySelector(".cx-tl-lower > .cx-tl-hcell").style.width);
  const unit = Math.floor((main.scrollLeft + main.clientWidth * at) / width);
  return Number(document.querySelector('.cx-tl-cell[data-cx-unit="' + unit + '"]').dataset.cxDay);
}, at);
/** A point on empty lane space (no event under it), in page coordinates. */
const emptyPoint = page => page.evaluate(() => {
  const box = document.querySelector(".cx-tl-main").getBoundingClientRect();
  for (let y = box.top + 80; y < box.bottom - 20; y += 9) for (let x = box.left + 40; x < box.right - 260; x += 13) {
    const element = document.elementFromPoint(x, y);
    if (element?.closest(".cx-tl-lane") && !element.closest(".cx-cal-ev,.cx-tl-more")) return { x, y };
  }
  return null;
});

test.describe("resource timeline navigation", () => {
  test("by default Ctrl and the wheel stay the browser's, a deep lane keeps four sub-rows, and Shift with the wheel pans", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "defaults.html", timelinePage({ sites: 1, roles: 1, hostsPerRole: 3, events: 240, span: 4 }));
    await toStart(page);
    const before = await axis(page);
    expect(before.width).toBe(44);
    expect(await wheel(page, { deltaY: -100, ctrlKey: true })).toBe(false);
    await nextFrames(page);
    expect((await axis(page)).width).toBe(44);
    const rows = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".cx-tl-lane")].map(lane => new Set([...lane.querySelectorAll(".cx-cal-ev")].map(event => event.style.top)).size)));
    expect(rows).toBe(4);
    expect(await page.locator(".cx-tl-more").count()).toBe(0);
    // Shift with a vertical wheel pans sideways over the lanes and over the tree, and leaves the rows where they were.
    expect(await wheel(page, { deltaY: 120, shiftKey: true })).toBe(true);
    expect(await wheel(page, { deltaY: 80, shiftKey: true, overTree: true })).toBe(true);
    expect(await wheel(page, { deltaX: 40, shiftKey: true, overTree: true })).toBe(true);
    const after = await axis(page);
    expect(after.left).toBe(before.left + 240);
    expect(after.top).toBe(before.top);
  });

  test("Ctrl or Command with the wheel and pinches zoom around the pointer and move between zoom steps", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "wheel.html", timelinePage({ timeline: { wheelZoom: true } }));
    await nextFrames(page);
    const cell = page.locator('.cx-tl-lane[data-cx-resource="host-0-0-1"] .cx-tl-cell[data-cx-unit="15"]');
    await cell.focus();
    const under = await unitAt(page, 0.6);
    expect(await wheel(page, { deltaY: -100, ctrlKey: true }, 0.6)).toBe(true);
    await expect.poll(async () => (await axis(page)).width).toBeGreaterThan(44);
    expect(Math.abs(await unitAt(page, 0.6) - under)).toBeLessThan(0.02);
    await expect(cell).toBeFocused();
    // A pinch is a wheel event with ctrlKey and small deltas; Command does the same on macOS.
    const pinched = (await axis(page)).width;
    await wheel(page, { deltaY: -8, ctrlKey: true }, 0.6);
    await wheel(page, { deltaY: -40, metaKey: true }, 0.6);
    await expect.poll(async () => (await axis(page)).width).toBeGreaterThan(pinched);
    await expect(live(page)).toHaveText(/^Days, /);
    // Zooming out past the day step's narrowest units moves to weeks, keeping the instant under the pointer (near the start of
    // the span, where the new range leaves room to scroll it there).
    let anchor = null;
    for (let step = 0; step < 12 && (await axis(page)).zoom === "day"; step++) { anchor = await dayAt(page, 0.2); await wheel(page, { deltaY: 100, ctrlKey: true }, 0.2); await nextFrames(page); }
    await expect.poll(async () => (await axis(page)).zoom).toBe("week");
    await expect(live(page)).toHaveText(/^Weeks, /);
    await expect(page.locator("select.cx-cal-zoom")).toHaveValue("week");
    expect(await page.evaluate(() => window.api.getState().calendar.zoom)).toBe("week");
    // The week under the pointer holds the day that was under it.
    const week = await dayAt(page, 0.2);
    expect(anchor - week).toBeGreaterThanOrEqual(0);
    expect(anchor - week).toBeLessThan(7);
  });

  test("+ and - zoom around the focused cell, 0 resets, and the author's spans bound the zoom", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "keys.html", timelinePage({ timeline: { minSpan: 7 * 1440, maxSpan: 60 * 1440 } }));
    await nextFrames(page);
    const cell = page.locator('.cx-tl-lane[data-cx-resource="host-0-0-1"] .cx-tl-cell[data-cx-unit="15"]');
    await cell.click({ position: { x: 4, y: 4 }, force: true });
    const focused = () => page.evaluate(() => { const cell = document.activeElement.closest(".cx-tl-cell"); return cell ? [cell.dataset.cxResource, Number(cell.dataset.cxUnit)] : null; });
    expect(await focused()).toEqual(["host-0-0-1", 15]);
    await page.keyboard.press("+");
    await expect.poll(async () => (await axis(page)).width).toBe(55);
    expect(await focused()).toEqual(["host-0-0-1", 15]);
    await expect(live(page)).toHaveText(/^Days, /);
    await page.keyboard.press("0");
    await expect.poll(async () => (await axis(page)).width).toBe(44);
    // minSpan: at least a week stays across the lanes however far the keyboard zooms in, so the day step never becomes hours.
    for (let step = 0; step < 12; step++) await page.keyboard.press("=");
    await nextFrames(page);
    let state = await axis(page);
    expect(state.zoom).toBe("day");
    expect(state.view / state.width).toBeGreaterThanOrEqual(7 - 0.01);
    expect(await focused()).toEqual(["host-0-0-1", 15]);
    // maxSpan: zooming out moves to weeks, then stops with at most sixty days across the lanes.
    for (let step = 0; step < 30; step++) await page.keyboard.press("-");
    await expect.poll(async () => (await axis(page)).zoom).toBe("week");
    await nextFrames(page);
    state = await axis(page);
    expect(state.view / state.width * 7).toBeLessThanOrEqual(60 + 0.01);
    expect(await focused()).not.toBeNull();
    await expect(live(page)).toHaveText(/^Weeks, /);
  });

  test("zooming out stops at the configured limit and explicit resets clear magnification", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "reset.html", timelinePage({ timeline: { maxSpan: 14 * 1440 } }));
    const cell = page.locator('.cx-tl-lane[data-cx-resource="host-0-0-1"] .cx-tl-cell[data-cx-unit="15"]');
    await cell.focus();
    const initial = await axis(page);
    expect(initial.view / initial.width).toBeCloseTo(14);
    await page.keyboard.press("-");
    await nextFrames(page);
    expect((await axis(page)).width).toBe(initial.width);
    await page.keyboard.press("+");
    await expect.poll(async () => (await axis(page)).width).toBeGreaterThan(initial.width);
    await page.evaluate(() => window.api.setCalendarZoom("day"));
    expect((await axis(page)).width).toBe(initial.width);
    // Dispatch both key presses before the zoom frame runs.
    await cell.evaluate(element => {
      for (const key of ["+", "0"]) element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
    await nextFrames(page);
    expect((await axis(page)).width).toBe(initial.width);
  });

  test("changing tick scale keeps the configured days on a hosted timeline", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "period.html", timelinePage({ hosted: true, period: { count: 30, unit: "day" } }));
    const cell = page.locator('.cx-tl-lane[data-cx-resource="host-0-0-1"] .cx-tl-cell[data-cx-unit="15"]');
    await cell.focus();
    const period = () => page.evaluate(() => { const { date, from, to } = window.api.getCalendar(); return { date, from, to }; });
    const initial = await period();
    for (let step = 0; step < 16 && (await axis(page)).zoom === "day"; step++) { await page.keyboard.press("+"); await nextFrames(page); }
    await expect.poll(async () => (await axis(page)).zoom).toBe("hour");
    await expect(live(page)).toHaveText(/^Hours, /);
    expect(await period()).toEqual(initial);
    expect(await page.evaluate(() => [...new Set(window.ranges.map(({ from, to }) => from + "/" + to))])).toHaveLength(1);
  });

  test("hosted zoom recovers after a failed request and preserves a later focus move", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "hosted-zoom.html", timelinePage({ hosted: true, zoom: "hour", timeline: { wheelZoom: true } }));
    await page.evaluate(() => {
      const source = window.timelineSource, range = source.range.bind(source);
      let attempts = 0;
      source.range = request => {
        attempts++;
        if (attempts === 1) return Promise.reject(new Error("Timeline range unavailable"));
        return new Promise(resolve => { window.finishTimelineRange = () => resolve(range(request)); });
      };
    });
    const cell = page.locator('.cx-tl-lane[data-cx-resource="host-0-0-1"] .cx-tl-cell[data-cx-unit="12"]');
    await cell.focus();
    await wheel(page, { ctrlKey: true, deltaY: 300 });
    await expect(page.getByText(/Timeline range unavailable/)).toBeVisible();
    await expect.poll(async () => (await axis(page)).zoom).toBe("hour");
    await expect(page.locator(".cx-cal-zoom")).toHaveValue("hour");
    await wheel(page, { ctrlKey: true, deltaY: 300 });
    await page.waitForFunction(() => typeof window.finishTimelineRange === "function");
    const later = page.locator('.cx-tl-cell[data-cx-resource="host-0-0-2"][data-cx-unit="12"]');
    await later.focus();
    await expect(later).toBeFocused();
    await page.evaluate(() => window.finishTimelineRange());
    await expect(live(page)).toHaveText(/^Days, /);
    await expect(page.locator('.cx-tl-cell[data-cx-resource="host-0-0-2"]:focus')).toHaveCount(1);
  });

  test("a focused cell keeps focus when its lane is drawn again while a period loads", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "hosted-loading.html", timelinePage({ hosted: true, zoom: "hour", timeline: { wheelZoom: true } }));
    await page.evaluate(() => { window.timelineSource.range = () => { window.rangeAsked = true; return new Promise(() => {}); }; });
    const cell = page.locator('.cx-tl-cell[data-cx-resource="host-0-0-2"][data-cx-unit="12"]');
    await cell.focus();
    // Taken before the zoom: on a busy machine the lane can already be drawn again once the range is asked for.
    const old = await cell.elementHandle();
    await wheel(page, { ctrlKey: true, deltaY: 300 });
    await page.waitForFunction(() => window.rangeAsked);
    await page.locator(".cx-tl-main").evaluate(main => { main.scrollTop += 1; main.dispatchEvent(new Event("scroll")); });
    await expect.poll(() => old.evaluate(element => element.isConnected)).toBe(false);
    await expect(cell).toBeFocused();
  });

  test("an explicit maximum span overrides the ordinary tick width limit", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "hour-bound.html", timelinePage({ zoom: "hour", zooms: ["hour"], timeline: { maxSpan: 60 } }));
    const initial = await axis(page);
    expect(initial.width).toBeGreaterThan(480);
    expect(initial.view / initial.width).toBeCloseTo(1);
    const cell = page.locator('.cx-tl-lane[data-cx-resource="host-0-0-1"] .cx-tl-cell[data-cx-unit="0"]');
    await cell.focus();
    await page.keyboard.press("-");
    await nextFrames(page);
    expect((await axis(page)).width).toBe(initial.width);
  });

  test("a long custom period can zoom to hours and pan to its far end", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "long-period.html", timelinePage({ sites: 1, roles: 1, hostsPerRole: 3, events: 1, period: { count: 240, unit: "month" }, timeline: { wheelZoom: true } }));
    await page.locator(".cx-tl-main").evaluate(target => {
      const box = target.getBoundingClientRect();
      for (let step = 0; step < 8; step++) target.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, ctrlKey: true, clientX: box.left + 400, bubbles: true, cancelable: true }));
    });
    await expect(live(page)).toHaveText(/^Hours, /);
    const ticks = page.locator(".cx-tl-lower .cx-tl-hcell");
    expect(await ticks.count()).toBeLessThan(512);
    const first = await ticks.first().getAttribute("title");
    await page.locator(".cx-tl-main").evaluate(main => { main.scrollLeft = main.scrollWidth; });
    await expect(ticks.first()).not.toHaveAttribute("title", first);
    await expect(ticks.last()).toHaveAttribute("title", /September 30, 2046/);
    expect(await ticks.count()).toBeLessThan(512);
  });

  test("a very wide viewport span still renders usable ticks on a single-scale hour axis", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const period = { count: 366, unit: "month" };
    await openBuilt(page, "long-hour-limit.html", timelinePage({ sites: 1, roles: 1, hostsPerRole: 3, events: 1, period,
      zoom: "hour", zooms: ["hour"], timeline: { minSpan: 3660 * 1440 } }));
    expect(await page.locator(".cx-tl-lower .cx-tl-hcell").count()).toBeLessThan(512);
    expect((await axis(page)).width).toBeGreaterThanOrEqual(8);
  });

  test("with pan, dragging empty lane space pans; a click still selects and dragging an event still moves it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "pan.html", timelinePage({ editable: true, create: true, timeline: { pan: true } }));
    await toStart(page);
    const edge = await emptyPoint(page);
    expect(edge).not.toBeNull();
    const lanes = await page.locator(".cx-tl-main").boundingBox();
    await page.mouse.move(lanes.x + 2, edge.y);
    await page.mouse.down();
    await page.mouse.move(lanes.x - 12, edge.y);
    await page.mouse.up();
    await page.mouse.move(edge.x, edge.y);
    await expect(page.locator(".cx-tl-panning")).toHaveCount(0);
    const before = await axis(page), point = await emptyPoint(page);
    expect(point).not.toBeNull();
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x - 100, point.y - 30, { steps: 4 });
    await page.mouse.move(point.x - 200, point.y - 30, { steps: 4 });
    await page.mouse.up();
    const after = await axis(page);
    expect(after.left).toBe(before.left + 200);
    expect(await page.evaluate(() => String(document.getSelection()))).toBe("");
    expect(await page.locator(".cx-tl-cell[aria-selected=\"true\"]").count()).toBe(0);
    await expect(page.locator(".cx-cal-create")).toHaveCount(0);
    // A press without travel is a click: the unit under it is selected.
    const click = await emptyPoint(page);
    await page.mouse.click(click.x, click.y);
    await expect(live(page)).toHaveText(/^Selected /);
    expect((await axis(page)).left).toBe(after.left);
    // An event drags as before: the lanes do not pan under it.
    const left = (await axis(page)).left;
    const bar = await page.evaluate(() => {
      const box = document.querySelector(".cx-tl-main").getBoundingClientRect();
      const event = [...document.querySelectorAll(".cx-tl-lane .cx-cal-ev-lane")].map(element => element.getBoundingClientRect()).find(rect => rect.width > 10 && rect.left > box.left + 20 && rect.right < box.right - 300 && rect.top > box.top + 60 && rect.bottom < box.bottom - 20);
      return event ? { x: event.left + event.width / 2, y: event.top + event.height / 2 } : null;
    });
    expect(bar).not.toBeNull();
    await page.mouse.move(bar.x, bar.y);
    await page.mouse.down();
    for (let step = 1; step <= 20; step++) await page.mouse.move(bar.x + step * 4, bar.y);
    await expect(page.locator(".cx-cal-ghost")).toHaveCount(1);
    expect((await axis(page)).left).toBe(left);
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });

  test("without pan, dragging empty lane space does not scroll", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "no-pan.html", timelinePage({}));
    await toStart(page);
    const before = await axis(page), point = await emptyPoint(page);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x - 200, point.y, { steps: 6 });
    await page.mouse.up();
    expect((await axis(page)).left).toBe(before.left);
  });

  test("stack sets the depth; deeper lanes show +N more, reachable from the keyboard, which lists that unit's events", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "stack.html", timelinePage({ sites: 1, roles: 1, hostsPerRole: 3, events: 240, span: 4, rowHeight: 64, editable: true, create: true, timeline: { stack: 3 } }));
    await nextFrames(page);
    const rows = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".cx-tl-lane")].map(lane => new Set([...lane.querySelectorAll(".cx-cal-ev")].map(event => event.style.top)).size)));
    expect(rows).toBe(2);
    const more = page.locator(".cx-tl-more");
    expect(await more.count()).toBeGreaterThan(0);
    const shared = page.locator(".cx-tl-cell:has(.cx-cal-ev):has(.cx-tl-more)").first();
    const first = await shared.locator(".cx-tl-more").evaluate(button => ({ resource: button.dataset.cxResource, unit: Number(button.dataset.cxUnit), count: Number(button.textContent.match(/\d+/)[0]), label: button.getAttribute("aria-label") }));
    // The accessible name starts with the visible text, then says whose events and which unit.
    const noun = first.count === 1 ? "event" : "events";
    expect(first.label).toMatch(new RegExp("^\\+" + first.count + " more, Show " + first.count + " more " + noun + " of " + first.resource + ", "));
    // From the unit's cell, Enter reaches the first event or button; Right walks on to the button; Enter opens the list.
    const cell = page.locator('.cx-tl-lane[data-cx-resource="' + first.resource + '"] .cx-tl-cell[data-cx-unit="' + first.unit + '"]');
    await cell.scrollIntoViewIfNeeded();
    await cell.click({ position: { x: 2, y: 2 }, force: true });
    await page.keyboard.press("Enter");
    const shown = await cell.locator(".cx-cal-ev").count();
    for (let step = 0; step < shown; step++) await page.keyboard.press("ArrowRight");
    await expect(cell.locator(".cx-tl-more")).toBeFocused();
    const focusedButton = await page.evaluate(() => ({ unit: Number(document.activeElement.dataset.cxUnit), count: Number(document.activeElement.textContent.match(/\d+/)[0]) }));
    await page.keyboard.press("Enter");
    const list = page.locator(".cx-cal-more");
    await expect(list).toBeVisible();
    await expect(list.locator(".cx-cal-more-h")).toHaveText(new RegExp("^" + first.resource + ", "));
    expect(await list.locator(".cx-cal-ev").count()).toBeGreaterThan(focusedButton.count);
    expect(await new AxeBuilder({ page }).include(".cx-cal").analyze().then(result => result.violations.filter(item => ["serious", "critical"].includes(item.impact)).map(item => item.id))).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement.classList.contains("cx-tl-more"))).toBe(true);
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => !!document.activeElement.closest(".cx-tl-cell") && !document.activeElement.closest(".cx-tl-more"))).toBe(true);
    // A click opens it too.
    await more.first().click();
    await expect(list).toBeVisible();
  });

  test("Enter on an overflow-only cell reaches its singular button even when creation is enabled", async ({ page }) => {
    const resource = "host-0-0-0";
    const row = (id, start, end) => ({ id, cells: { title: id, host: resource, starts: "2026-10-" + start + ":00Z", ends: "2026-10-" + end + ":00Z" } });
    const events = [row("visible", "15T12:00", "17T04:00"), row("hidden-early", "15T18:00", "16T22:00"), row("hidden-late", "16T01:00", "17T01:00")];
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "overflow-only.html", timelinePage({ sites: 1, roles: 1, hostsPerRole: 3, events, editable: true, create: true, timeline: { stack: 2 } }));
    const cell = page.locator('.cx-tl-cell[data-cx-resource="' + resource + '"][data-cx-unit="16"]');
    const more = cell.getByRole("button", { name: /Show 1 more event of/ });
    await expect(cell.locator(".cx-cal-ev")).toHaveCount(0);
    await cell.focus();
    await page.keyboard.press("Enter");
    await expect(more).toBeFocused();
    await page.keyboard.press("Space");
    await expect(page.locator(".cx-cal-more .cx-cal-ev")).toHaveCount(2);
    await expect(page.locator(".cx-cal-create")).toHaveCount(0);
  });

  test("deep stacks keep the overflow button clickable at the default row height", async ({ page }) => {
    const host = "host-0-0-0";
    const events = Array.from({ length: 25 }, (_, index) => ({ id: "shift-" + index, cells: {
      title: "Shift " + index, host, starts: "2026-10-16T00:00:00Z", ends: "2026-10-17T00:00:00Z"
    } }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBuilt(page, "dense-stack.html", timelinePage({ sites: 1, roles: 1, hostsPerRole: 3, events, timeline: { stack: 20 } }));
    const lane = page.locator('.cx-tl-lane[data-cx-resource="' + host + '"]');
    const more = lane.getByRole("button", { name: /Show \d+ more events/ });
    await more.click();
    await expect(page.locator(".cx-cal-more .cx-cal-ev")).toHaveCount(events.length);
  });
});
