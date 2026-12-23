// Documented calendar, board, plan, live, cell-range and hosted-source options whose effect on the page no other spec observes.
// Each case names the option, sets it on a view and reads what the reader gets. Add a row here before writing another spec for one.
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { repo } from "./support.mjs";

const assets = path.join(repo, "CanopyX.Html/Assets"), origin = "https://hosted-options.test/";
const dayOf = date => Date.parse(date + "T00:00:00Z") / 864e5;
const text = (id, extra) => ({ id, title: id, kind: "text", editable: true, ...extra }), time = id => ({ id, title: id, kind: "datetime", editable: true });
const event = (id, starts, ends, cells) => ({ id, cells: { title: id, starts, ends, ...cells } });
const morning = event("a", "2026-10-16T09:00:00Z", "2026-10-16T10:00:00Z", { place: "Room 1", res: "r1" });
const saturday = event("sat", "2026-10-17T09:00:00Z", "2026-10-17T10:00:00Z");
const calendar = (settings, rows = [morning], extra) => ({ protocol: "canopyx/2", type: "grid", id: "options", label: "Options", pageSize: 200, selection: "single", search: true,
  source: { kind: "inline" }, columns: [text("title", { rowHeader: true }), time("starts"), time("ends"), ...["res", "allday", "place", "state"].map(id => text(id)), time("last")], rows,
  calendar: { start: "starts", end: "ends", title: "title", date: "2026-10-16", firstDay: 1, timeZone: "utc", ...(settings.view ? { views: [settings.view] } : {}), ...settings }, ...extra });
const rooms = { protocol: "canopyx/2", type: "view", id: "rooms", label: "Rooms", selection: "single", source: { kind: "inline" }, columns: [{ id: "name", title: "Name", width: 150 }],
  roots: [{ id: "r1", label: "Oak", cells: {} }, { id: "r2", label: "Elm", cells: {} }] };
const grid = (extra, columns) => ({ protocol: "canopyx/2", type: "grid", id: "options", label: "Options", pageSize: 20, selection: "multiple", search: true, source: { kind: "inline" },
  columns: columns || [{ id: "name", title: "Name", kind: "text", sortable: true, rowHeader: true }, { id: "amount", title: "Amount", kind: "number", sortable: true }, { id: "state", title: "State", kind: "text", sortable: true }], ...extra });
const some = [["a", "Alpha", 1234.567], ["b", "Beta", 20], ["c", "Gamma", 3]].map(([id, name, amount]) => ({ id, cells: { name, amount, state: "ok" } }));

/** Mounts a view. `options` is JavaScript source for the host's own options, `respond` answers other addresses. */
async function open(page, view, { options = "{}", respond, width = 1200, ready = !!view.calendar } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(new Date("2026-10-16T10:30:00Z"));
  await page.route(origin + "**", route => {
    const url = new URL(route.request().url()), file = url.pathname.slice(1), runtime = view.reporting ? "canopyx-reporting" : view.type === "grid" ? "canopyx-grid" : "canopyx";
    const answer = respond?.(url);
    if (answer) return route.fulfill({ contentType: "application/json", body: JSON.stringify(answer) });
    if (file) return route.fulfill(fs.existsSync(path.join(assets, file)) ? { path: path.join(assets, file), contentType: file.endsWith(".css") ? "text/css" : "text/javascript" } : { status: 404 });
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Options</title><link rel="stylesheet" href="/${runtime}.css">
      <script src="/${runtime}.js"></script></head><body style="margin:0"><div id="host" style="height:700px"></div><script>
      window.api = CanopyX.${view.type === "grid" ? "createDataGrid" : "createTreeGrid"}(document.querySelector("#host"), { view: ${JSON.stringify(view)}, ...(${options}) });
      window.texts = (selector, root = document) => [...root.querySelectorAll(selector)].map(element => element.textContent);
      window.order = () => [...document.querySelectorAll(".cx-row[data-cx-id]")].sort((a, b) => a.ariaRowIndex - b.ariaRowIndex).map(row => row.dataset.cxId);
      </script></body></html>` });
  });
  await page.goto(origin);
  await page.evaluate(() => api.ready);
  if (ready) await page.waitForSelector("[data-cx-calendar-ready]");
}
/** One test per row: the view, what to read from the page and what the documented option makes of it. */
function table(title, cases) {
  test.describe(title, () => {
    for (const [name, view, read, expected, options] of cases) test(name, async ({ page }) => {
      await open(page, view, options);
      await expect.poll(() => page.evaluate(read)).toEqual(expected);
    });
  });
}
const heading = `document.querySelector(".cx-cal-title").textContent`, slots = `document.querySelectorAll(".cx-cal-slot").length`;
const visible = `[...document.querySelectorAll(".cx-toolbar button, .cx-toolbar input, .cx-toolbar summary")].filter(e => e.checkVisibility()).map(e => (e.getAttribute("aria-label") || e.textContent).trim())`;

table("calendar time axis", [
  ["days sets the length of the days view", calendar({ view: "days", days: 5 }), `document.querySelectorAll(".cx-cal-dayhead").length`, 5],
  ["slotMinutes, minTime and maxTime set the slots", calendar({ view: "day", slotMinutes: 15, minTime: "08:00", maxTime: "18:00" }),
    `[${slots}, document.querySelector(".cx-cal-slot").dataset.cxMinutes, [...document.querySelectorAll(".cx-cal-slot")].at(-1).dataset.cxMinutes]`, [40, "480", "1065"]],
  ["scrollTime is the hour in view first", calendar({ view: "day", scrollTime: "06:00" }), `(() => { const top = document.querySelector(".cx-cal-scroll").getBoundingClientRect().top;
    return Number([...document.querySelectorAll(".cx-cal-slot")].find(slot => slot.getBoundingClientRect().top >= top - 1).dataset.cxMinutes); })()`, 360],
  ["workingHours shades the time outside it", calendar({ view: "day", workingHours: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" } }), `document.querySelectorAll(".cx-cal-off").length`, 2],
  ["no workingHours shades nothing", calendar({ view: "day" }), `document.querySelectorAll(".cx-cal-off").length`, 0],
  ["nowIndicator draws the current time", calendar({ view: "day" }), `[...document.querySelectorAll(".cx-cal-now")].filter(e => !e.hidden).length > 0`, true],
  ["nowIndicator: false draws none", calendar({ view: "day", nowIndicator: false }), `[...document.querySelectorAll(".cx-cal-now")].filter(e => !e.hidden).length`, 0]
]);

const evening = Array.from({ length: 12 }, (_, i) => event("e" + i, `2026-10-14T${String(i + 8).padStart(2, "0")}:00:00Z`, `2026-10-14T${String(i + 8).padStart(2, "0")}:30:00Z`));
const cell = `document.querySelector('.cx-cal-day[data-cx-day="${dayOf("2026-10-14")}"]')`;
const limited = `(() => { const cell = ${cell}, row = cell.parentElement.getBoundingClientRect(), more = cell.querySelector(".cx-cal-more-btn");
  return [cell.querySelectorAll(".cx-cal-ev").length, more ? parseInt(more.textContent.replace(/\\D+/, ""), 10) : 0,
    [...cell.querySelectorAll(".cx-cal-ev,.cx-cal-more-btn")].every(e => e.getBoundingClientRect().bottom <= row.bottom)]; })()`;
table("calendar months and lists", [
  ...["month", "months"].flatMap(view => [[1, 11], [5, 7], [12, 0]].map(([limit, more]) =>
    [`eventLimit ${limit} shows that many events in ${view}`, calendar({ view, eventLimit: limit }, evening), limited, [limit, more, true]])),
  ...["day", "dayList"].map(view => [`a ${view} view that opens on a hidden weekday shows the next shown day`, calendar({ view, hiddenDays: [0, 6], date: "2026-10-17" }),
    `/19/.test(${heading}) && !!document.querySelector(".cx-cal-slot,.cx-cal-lday,.cx-cal-dayhead")`, true]),
  ["a day view at the end of validRange shows the last shown day", calendar({ view: "day", hiddenDays: [0, 6], date: "2026-10-17", validRange: { end: "2026-10-18" } }), `/16/.test(${heading}) && ${slots} > 0`, true],
  ["a day view stays in a validRange without a shown day", calendar({ view: "day", hiddenDays: [0, 6], date: "2026-10-17", validRange: { start: "2026-10-17", end: "2026-10-19" } }), `[api.getCalendar().from, api.getCalendar().to]`, ["2026-10-17", "2026-10-17"]],
  ["a list that starts in the middle of a week shows that week's number", calendar({ view: "weekList", listDays: 2, weekNumbers: "iso" }), `texts(".cx-cal-wknum").map(text => Number(text.replace(/\\D/g, "")))`, [42]],
  ["hiddenDays leaves the weekdays out of the week", calendar({ view: "week", hiddenDays: [0, 6] }, [morning, saturday]), `[document.querySelectorAll(".cx-cal-dayhead").length, !!document.querySelector('[data-cx-record="sat"]')]`, [5, false]],
  ["the year's lists leave events on hidden weekdays out", calendar({ view: "year", yearEvents: true, hiddenDays: [0, 6] }, [morning, saturday]),
    `(text => [text.includes("a"), text.includes("sat")])(texts(".cx-cal-ylist").join(" "))`, [true, false]],
  ...[["iso", 42], ["locale", 42]].map(([weekNumbers, week]) => [`weekNumbers ${weekNumbers} agree between the month and the week list`, calendar({ view: "weekList", views: ["weekList", "month"], weekNumbers, firstDay: 0, date: "2026-10-14" }),
    `(async () => { const number = () => texts(".cx-cal-wknum").map(text => Number(text.replace(/\\D/g, ""))); const list = number()[0]; await api.setCalendarView("month"); return [list, number().includes(list)]; })()`, [week, true]]),
  ...[["day", ["2026-10-16", "2026-10-16"]], ["week", ["2026-10-12", "2026-10-18"]], ["year", ["2026-01-01", "2026-12-31"]]].map(([agendaSpan, days]) =>
    [`agendaSpan ${agendaSpan}`, calendar({ view: "agenda", agendaSpan }), `[api.getCalendar().from, api.getCalendar().to]`, days]),
  ...[2, 24].map(months => [`months ${months} stacks that many`, calendar({ view: "months", months }), `document.querySelectorAll(".cx-cal-mblock").length`, months]),
  ["navLinks opens the day of a number", calendar({ view: "month", views: ["month", "day"] }), `(async () => { ${cell}.querySelector(".cx-cal-num").click(); await new Promise(done => setTimeout(done, 100)); return api.getCalendar().view; })()`, "day"],
  ["navLinks: false leaves the numbers as text", calendar({ view: "month", views: ["month", "day"], navLinks: false }), `(async () => { ${cell}.querySelector(".cx-cal-num").click(); await new Promise(done => setTimeout(done, 100)); return api.getCalendar().view; })()`, "month"]
]);

table("calendar chrome", [
  ["eventStyle strong fills events with their tone", calendar({ view: "week", eventStyle: "strong" }), `(() => { const style = getComputedStyle(document.querySelector('.cx-cal-ev[data-cx-record="a"]')); return style.color; })()`, "rgb(255, 255, 255)"],
  ["toolbar: false leaves the calendar's own bar", calendar({ view: "month", toolbar: false }), visible, []],
  ["toolbar takes a list of controls", calendar({ view: "month", toolbar: ["search"] }), `${visible}.length`, 1],
  ["capacity.label names the lane's highest count", calendar({ view: "timeline", resource: "res", resources: { view: { ...rooms, roots: [{ id: "all", label: "All rooms", cells: {}, children: rooms.roots }] } }, capacity: { thresholds: [{ at: 1, tone: "warning" }], label: "Rooms in use" } }),
    `document.querySelector(".cx-tl-lane").getAttribute("aria-label").includes("Rooms in use")`, true],
  ["zooms limits the zoom levels offered", calendar({ view: "timeline", zooms: ["week", "hour"] }), `[...document.querySelector(".cx-cal-zoom").options].length`, 2]
]);

test("the print button prints the page, and hover: false opens no card", async ({ page }) => {
  await open(page, calendar({ view: "day", print: true, hover: false }));
  await page.evaluate(() => { window.printed = 0; window.print = () => { printed++; }; });
  await page.locator(".cx-cal-print").click();
  await expect.poll(() => page.evaluate(() => printed)).toBe(1);
  await page.locator('.cx-cal-ev[data-cx-record="a"]').hover();
  await page.waitForTimeout(1000);
  await expect(page.locator(".cx-cal-details, [class*=cx-cal-hover]")).toHaveCount(0);
});

test("menu: false leaves the browser's own menu", async ({ page }) => {
  await open(page, calendar({ view: "day", menu: false }));
  await page.locator('.cx-cal-ev[data-cx-record="a"]').click({ button: "right" });
  await page.waitForTimeout(300);
  await expect(page.getByRole("menuitem")).toHaveCount(0);
});

for (const details of ["drawer", "popover"]) test(`details ${details} shows an event's location`, async ({ page }) => {
  await open(page, calendar({ view: "day", details, location: "place" }));
  await page.locator('.cx-cal-ev[data-cx-record="a"]').click();
  await expect(page.locator(details === "drawer" ? "dialog.cx-drawer" : ".cx-cal-details")).toContainText("Room 1");
});

const commits = `{ editing: { commit(batch) { (window.commits ||= []).push(batch); return { protocol: "canopyx/2", type: "gridCommitResult", view: batch.view, rows: batch.rows.map(row => ({ id: row.id, status: "saved" })) }; } } }`;
async function move(page, ...keys) {
  await page.locator('.cx-cal-ev[data-cx-record="a"]').first().focus();
  await page.keyboard.press("F2");
  await expect(page.locator(".cx-cal .cx-live")).toHaveText(/^Arrow keys move/);
  for (const key of keys) await page.keyboard.press(key);
  await page.keyboard.press("Enter");
}
const times = page => page.evaluate(() => { const item = api.getCalendarEvents().find(event => event.record === "a"); return [item.start, item.end].map(value => new Date(value).toISOString().slice(11, 16)); });
for (const [name, editable, keys, expected] of [
  ["snapMinutes 5", { snapMinutes: 5 }, ["ArrowDown"], ["09:05", "10:05"]],
  ["snapMinutes 60", { snapMinutes: 60 }, ["ArrowDown"], ["10:00", "11:00"]],
  ["no snapMinutes uses slotMinutes", {}, ["ArrowDown"], ["09:30", "10:30"]],
  ["resize: false still moves, and its key does nothing", { resize: false }, ["Shift+ArrowDown", "ArrowDown"], ["09:30", "10:30"]],
  ["resources: false moves in time only", { resources: false }, ["Alt+ArrowDown", "ArrowDown"], ["09:30", "10:30"]]
]) test(`calendar editing: ${name}`, async ({ page }) => {
  await open(page, calendar({ view: "day", editable }), { options: commits });
  await move(page, ...keys);
  await expect.poll(() => times(page)).toEqual(expected);
});

test("commit: manual keeps a move until Save, also without the grid's toolbar", async ({ page }) => {
  await open(page, calendar({ view: "day", editable: { commit: "manual" }, toolbar: false }), { options: commits });
  const save = page.getByRole("button", { name: /^Save/ });
  await expect(save).toBeHidden();
  await move(page, "ArrowDown");
  await expect.poll(() => times(page)).toEqual(["09:30", "10:30"]);
  expect(await page.evaluate(() => window.commits)).toBeUndefined();
  await page.evaluate(() => api.setSelection(["a"]));
  await expect.poll(() => page.evaluate(() => [...api.getSelection()].length)).toBe(1);
  await expect(page.locator(".cx-selbar")).toBeHidden();
  await save.click();
  await expect.poll(() => page.evaluate(() => window.commits?.length)).toBe(1);
  await expect(save).toBeHidden();
});

test("a move that only changes the resource is announced with the resource's name", async ({ page }) => {
  await open(page, calendar({ view: "day", editable: true, resource: "res", resources: { view: rooms } }), { options: commits });
  await page.evaluate(() => { window.said = []; new MutationObserver(() => { for (const region of document.querySelectorAll("[aria-live],[role=status]")) if (region.textContent) said.push(region.textContent); })
    .observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await move(page, "Alt+ArrowDown");
  await expect.poll(() => page.evaluate(() => api.getRowById?.("a")?.cells.res ?? api.getCalendarEvents().find(event => event.record === "a").resource)).toBe("r2");
  await expect.poll(() => page.evaluate(() => said.some(text => /^a moved to Elm/.test(text)))).toBe(true);
  expect(await page.evaluate(() => said.some(text => /now ends/.test(text)))).toBe(false);
});

for (const [name, create, minutes, expected] of [["minutes sets a new event's length", { minutes: 30 }, 840, ["14:00:00", "14:30:00"]], ["a new event in a slot ends at midnight at the latest", { minutes: 1440 }, 840, ["14:00:00", "00:00:00"]]])
  test(`calendar create: ${name}`, async ({ page }) => {
    await open(page, calendar({ view: "day", create, scrollTime: "13:00" }), { options: `{ onCreate(detail) { window.created = [detail.start, detail.end]; return false; } }` });
    await page.locator(`.cx-cal-slot[data-cx-minutes="${minutes}"]`).first().click({ position: { x: 20, y: 6 } });
    await expect.poll(() => page.evaluate(() => window.created?.map(value => new Date(value).toISOString().slice(11, 19)))).toEqual(expected);
  });

test("a source's fetchParams reach its address", async ({ page }) => {
  let asked;
  await open(page, calendar({ view: "week", source: "state", sources: [{ id: "feed", label: "Feed", url: "/feed.json", fetchParams: { location: "studio" } }] }),
    { respond: url => url.pathname === "/feed.json" ? (asked = url.searchParams.get("location"), [{ title: "Fed", start: "2026-10-14T09:00:00Z" }]) : undefined });
  await expect(page.locator(".cx-cal-ev", { hasText: "Fed" })).toBeVisible();
  expect(asked).toBe("studio");
});

test("seriesEnd is asked for in a hosted range", async ({ page }) => {
  const view = calendar({ view: "week", recurrence: "state", seriesEnd: "last" }, undefined, { source: { kind: "host", navigation: "offset" } });
  delete view.rows;
  await open(page, view, { ready: false, options: `{ source: { query: query => ({ protocol: "canopyx/2", type: "gridPage", view: "options", revision: "1", offset: query.offset, total: 0, matched: 0, items: [] }),
    range(request) { window.asked = request.seriesEnd; throw new Error("not served"); } } }` });
  await expect.poll(() => page.evaluate(() => window.asked)).toBe("last");
});

const cards = extra => grid({ board: { column: "state", ...extra }, rows: some.map(row => ({ ...row, cells: { ...row.cells, team: "Core", due: "Friday" } })) },
  [{ id: "name", title: "Name", kind: "text", rowHeader: true }, { id: "amount", title: "Amount", kind: "number" }, text("state"), text("team"), text("due")]);
const card = `document.querySelector(".cx-board-card").textContent`;
table("board cards", [
  ["the title is the row header, with the first two other columns", cards({}), `(text => [text.includes("Alpha"), /1[,.]?234/.test(text), text.includes("Core"), text.includes("Friday")])(${card})`, [true, true, true, false]],
  ["titleColumn and fields choose the card's columns", cards({ titleColumn: "team", fields: ["due"] }), `(text => [text.includes("Alpha"), text.includes("Core"), text.includes("Friday")])(${card})`, [false, true, true]]
]);

const at = day => `2026-10-${String(day).padStart(2, "0")}T00:00:00Z`;
const plan = settings => grid({ rows: [["a", "r1", 12, 14], ["b", "r1", 14, 18], ["c", "r2", 14, 16]].map(([id, res, start, end]) => ({ id, cells: { title: id, res, starts: at(start), ends: at(end), was: at(start - 1), due: at(end - 1) } })),
  calendar: { start: "starts", end: "ends", title: "title", resource: "res", view: "timeline", views: ["timeline"], date: "2026-10-16", timeZone: "utc", resources: { view: rooms } }, plan: settings },
  [text("title", { rowHeader: true }), text("res"), ...["starts", "ends", "was", "due"].map(time)]);
const links = [{ predecessor: "a", successor: "b" }, { predecessor: "a", successor: "c" }], legend = `texts(".cx-plan-legend > span")`;
const critical = `[...document.querySelectorAll(".cx-plan-task.cx-plan-critical")].map(task => task.dataset.cxRecord).sort()`, clash = `[...document.querySelectorAll(".cx-plan-task.cx-plan-conflict")].map(task => task.dataset.cxRecord)`;
table("plan", [
  ["criticalPath marks the longest path", plan({ dependencies: links }), critical, ["a", "b"]],
  ["criticalPath: false marks none", plan({ dependencies: links, criticalPath: false }), critical, []],
  ["a successor that keeps its lag has no conflict", plan({ dependencies: links }), clash, []],
  ["lagMinutes counts in the path and in conflicts", plan({ dependencies: [links[0], { ...links[1], lagMinutes: 4320 }] }), `[${critical}, ${clash}]`, [["a", "c"], ["a", "c"]]],
  ["the legend names what the plan draws", plan({ dependencies: links, baselineStart: "was", baselineEnd: "due" }), legend, ["Critical path", "Baseline", "Dependencies", "Conflict"]],
  ["the legend leaves out what it doesn't draw", plan({ criticalPath: false }), legend, ["Conflict"]]
]);
for (const [name, settings, expected] of [["proposeMoves is off by default", {}, []], ["avoidOverlap reports an overlap", { proposeMoves: true }, [1]], ["avoidOverlap: false doesn't", { proposeMoves: true, avoidOverlap: false }, [0]]])
  test(`plan: ${name}`, async ({ page }) => {
    await open(page, plan(settings));
    await page.evaluate(() => { window.proposed = []; document.querySelector("#host").addEventListener("canopyx:planChangeProposal", event => proposed.push(event.detail.conflicts.length)); });
    await page.locator('.cx-plan-task[data-cx-record="a"]').focus();
    await page.keyboard.press("Alt+ArrowRight");
    if (!expected.length) await page.waitForTimeout(400);
    await expect.poll(() => page.evaluate(() => proposed)).toEqual(expected);
  });

const counting = `source: { query(query) { window.reads = (window.reads || 0) + 1; return { protocol: "canopyx/2", type: "gridPage", view: "options", revision: "r" + reads, offset: query.offset, total: 1, matched: 1, items: query.offset ? [] : [{ id: "a", cells: { name: "read " + reads, amount: 1 } }] }; } }`;
const hosted = (live, extra) => grid({ source: { kind: "host" }, live, ...extra });
const hide = `Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange"));`;
const pause = milliseconds => `await new Promise(done => setTimeout(done, ${milliseconds}));`;
table("live data", [
  ["pollMs in the view reads again and again", hosted({ pollMs: 250 }), `window.reads >= 3`, true, { options: `{ ${counting} }` }],
  ["live: false turns the view's polling off", hosted({ pollMs: 250 }), `(async () => { ${pause(700)} return reads; })()`, 1, { options: `{ ${counting}, live: false }` }],
  ["a hidden page is not polled", hosted({ pollMs: 250 }), `(async () => { ${hide} ${pause(100)} const before = reads; ${pause(700)} return reads - before; })()`, 0, { options: `{ ${counting} }` }],
  ["pauseWhenHidden: false polls a hidden page", hosted({ pollMs: 250, pauseWhenHidden: false }), `(async () => { ${hide} ${pause(100)} const before = reads; ${pause(900)} return reads > before; })()`, true, { options: `{ ${counting} }` }],
  ["load gives an inline grid its polled rows", grid({ rows: some, live: { pollMs: 250 } }), `order()`, ["z"], { options: `{ live: { load: () => [{ id: "z", cells: { name: "Zeta", amount: 1 } }] } }` }],
  ["flash.durationMs sets how long a changed cell flashes", grid({ rows: some, live: { flash: { durationMs: 5000 } } }), `(async () => { await api.updateRows([{ id: "a", cells: { amount: Math.random() } }]);
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); return [...new Set([...document.querySelectorAll("[class*=flash]")].map(cell => getComputedStyle(cell).animationDuration))]; })()`, ["5s"]]
]);
test("announce: false announces no live change, and a query still announces its count", async ({ page }) => {
  const columns = [{ id: "name", title: "Name", kind: "text", sortable: true }];
  await open(page, grid({ rows: some.map(({ id, cells }) => ({ id, cells: { name: cells.name } })), live: { announce: false } }, columns));
  await page.evaluate(() => api.setQuery({ search: "a" }));
  const count = page.locator(".cx-grid-result-count"), added = page.evaluate(() => api.addRows([{ id: "d", cells: { name: "Delta" } }]));
  await added;
  await expect(count).toContainText("4");
  await expect(count).toHaveAttribute("aria-live", "off");
  await page.evaluate(() => api.setQuery({ search: "Delta" }));
  await expect(count).toContainText("1");
  await expect(count).not.toHaveAttribute("aria-live", "off");
});

const drag = async page => {
  const [from, to] = await Promise.all([["a", "Alpha"], ["b", "20"]].map(([row, value]) => page.locator(`.cx-row[data-cx-id="${row}"] > .cx-cell`, { hasText: value }).boundingBox()));
  await page.mouse.move(from.x + 20, from.y + 8); await page.mouse.down(); await page.mouse.move(to.x + 20, to.y + 8, { steps: 6 }); await page.mouse.up();
};
for (const [name, extra, expected, options] of [
  ["enabled: false selects no cells", { rangeSelection: { enabled: false } }, 0],
  ["enabled selects the dragged cells", { rangeSelection: {} }, 4],
  ["the host's setting overrides the view's", { rangeSelection: { enabled: false } }, 4, "{ rangeSelection: true }"]
]) test(`cell ranges: ${name}`, async ({ page }) => {
  await open(page, grid({ rows: some, ...extra }), { options });
  await drag(page);
  if (!expected) await page.waitForTimeout(200);
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('.cx-cell[aria-selected="true"]').length)).toBe(expected);
});

// Only Chromium grants a test the system clipboard.
test.describe("clipboard", () => {
  test.use({ permissions: async ({ browserName }, use) => { await use(browserName === "chromium" ? ["clipboard-read", "clipboard-write"] : []); } });
  test.beforeEach(({ browserName }) => { test.skip(browserName !== "chromium", "The system clipboard needs Chromium's clipboard permissions."); });
  const dated = [{ id: "name", title: "Name", kind: "text", rowHeader: true }, { id: "amount", title: "Amount", kind: "number" }, { id: "when", title: "When", kind: "datetime" }];
  const rows = [{ id: "a", cells: { name: "Alpha", amount: 1234.567, when: "2026-03-20T10:00:00Z" } }];
  for (const [copyValues, expected] of [["raw", "Alpha\t1234.567\t2026-03-20 10:00:00"], [undefined, null]]) test(`copyValues ${copyValues || "display (the default)"}`, async ({ page }) => {
    await open(page, grid({ rows, rangeSelection: true, ...(copyValues ? { clipboard: { copyValues } } : {}) }, dated));
    await page.locator('.cx-row[data-cx-id="a"] > .cx-cell', { hasText: "Alpha" }).click();
    await page.keyboard.press("Control+a"); await page.keyboard.press("Control+c");
    const shown = expected ?? await page.evaluate(() => [...document.querySelectorAll('.cx-row[data-cx-id="a"] > .cx-cell')].map(cell => cell.innerText.trim()).filter(Boolean).join("\t"));
    await expect.poll(async () => (await page.evaluate(() => navigator.clipboard.readText())).trim()).toBe(shown);
  });
  test("paste: false takes no paste and offers none", async ({ page }) => {
    await open(page, grid({ rows: some, rangeSelection: true, clipboard: { paste: false } }));
    await page.evaluate(() => { window.pasted = 0; document.querySelector("#host").addEventListener("canopyx:paste", () => { pasted++; }); return navigator.clipboard.writeText("9"); });
    const target = page.locator('.cx-row[data-cx-id="b"] > .cx-cell', { hasText: "20" });
    await target.click(); await page.keyboard.press("Control+v"); await page.waitForTimeout(200);
    expect(await page.evaluate(() => pasted)).toBe(0);
    await target.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: /^Copy/ }).first()).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /^Paste/ })).toHaveCount(0);
  });
});

// A host source over 60 records that answers offset and cursor queries, with counts or without, and value lists.
const records = navigation => `(() => {
  const all = Array.from({ length: 60 }, (_, i) => ({ id: "r" + String(i).padStart(2, "0"), cells: { name: (i % 3 ? "Beta " : "Alpha ") + i, amount: i, state: i % 2 ? "ok" : "bad" } }));
  const pick = query => { const [key] = query.sort, rows = all.filter(row => row.cells.name.toLowerCase().includes(query.search.toLowerCase()) && query.filters.every(filter => filter.values.includes(row.cells[filter.column])));
    return key ? rows.sort((a, b) => (a.cells[key.column] - b.cells[key.column]) * (key.direction === "desc" ? -1 : 1)) : rows; };
  window.asked = []; window.revision = 1;
  return { navigation: ${JSON.stringify(navigation)}, query(query) { asked.push(performance.now());
      const rows = pick(query), offset = query.offset ?? Number(query.cursor || 0), items = rows.slice(offset, offset + query.limit), page = { protocol: "canopyx/2", view: "options", revision: "r" + revision, offset, items };
      return query.offset !== undefined ? { ...page, type: "gridPage", total: all.length, matched: rows.length } : { ...page, type: "gridCursorPage", total: null, matched: null,
        ...(offset + items.length < rows.length ? { nextCursor: String(offset + items.length) } : {}), ...(offset ? { previousCursor: String(Math.max(0, offset - query.limit)) } : {}) }; },
    facet(request) { const rows = pick({ ...request.query, filters: request.query.filters.filter(filter => request.includeCurrentFilter || filter.column !== request.column) }), counts = new Map();
      for (const row of rows) counts.set(row.cells[request.column], (counts.get(row.cells[request.column]) || 0) + 1);
      const items = [...counts].sort().map(([value, count]) => ({ value, count }));
      return { protocol: "canopyx/2", type: "gridFacetPage", view: "options", revision: "r" + revision, column: request.column, search: request.search, includeCurrentFilter: request.includeCurrentFilter,
        matched: rows.length, totalValues: items.length, items, truncated: false }; } }; })()`;
for (const navigation of ["offset", "cursor"]) test(`a hosted ${navigation} source combines search, sort, a facet choice and a reload`, async ({ page }) => {
  await open(page, grid({ source: { kind: "host", navigation }, presentation: "paged", pageLength: 10, reporting: { facetColumns: ["state"] }, facets: { columns: ["state"] } }), { options: `{ source: ${records(navigation)} }` });
  const first = () => page.evaluate(() => order().slice(0, 3)), panel = page.getByRole("checkbox", { name: /^bad/ });
  await page.getByRole("searchbox").first().fill("alpha");
  await expect.poll(first).toEqual(["r00", "r03", "r06"]);
  await page.evaluate(() => api.setQuery({ ...api.getQuery(), sort: [{ column: "amount", direction: "desc" }] }));
  await expect.poll(first).toEqual(["r57", "r54", "r51"]);
  // The value list counts the searched records, and choosing a value keeps the search and the order.
  await expect(page.locator(".cx-facets, [class*=cx-facet]").first()).toContainText(/bad\s*10/);
  await panel.first().click();
  await expect.poll(first).toEqual(["r54", "r48", "r42"]);
  await page.evaluate(() => { revision = 2; return api.reload(); });
  await expect.poll(() => page.evaluate(() => [order().slice(0, 3), api.getQuery().search])).toEqual([["r54", "r48", "r42"], "alpha"]);
});
for (const [name, extra, least] of [["waits 300 ms by default", {}, 290], ["waits its searchDelayMs", { searchDelayMs: 900 }, 890]]) test(`hosted search ${name}`, async ({ page }) => {
  await open(page, grid({ source: { kind: "host" }, ...extra }), { options: `{ source: ${records("offset")} }` });
  await page.evaluate(() => { asked.length = 0; document.addEventListener("input", () => { window.typed = performance.now(); }, true); });
  await page.getByRole("searchbox").first().fill("alpha");
  await expect.poll(() => page.evaluate(() => order()[1])).toBe("r03");
  // The grid can still ask for its first rows just before the typing; only a later request is the search.
  expect(await page.evaluate(() => asked.find(time => time >= typed) - typed)).toBeGreaterThan(least);
});

const remote = source => ({ protocol: "canopyx/2", type: "view", id: "options", label: "Options", pageSize: 50, selection: "single", columns: [{ id: "name", title: "Name", width: 200 }, { id: "n", title: "N", kind: "number", width: 80 }],
  source: { kind: "remote", children: "/children?ref={ref}&cursor={cursor}", ...source } });
const many = Array.from({ length: 120 }, (_, i) => "n" + i);
test("a remote tree without a search endpoint has no search box, and counts are asked for 50 rows at a time", async ({ page }) => {
  const asked = [];
  await open(page, remote({ counts: "/counts?ids={ids}" }), { respond: url => {
    if (url.pathname === "/children") return { protocol: "canopyx/2", type: "page", parent: null, offset: 0, total: 120, next: null, items: many.map(id => ({ id, label: id, cells: { n: 1 } })) };
    if (url.pathname !== "/counts") return undefined;
    const ids = url.searchParams.get("ids").split(",").map(decodeURIComponent); asked.push(ids.length);
    return { protocol: "canopyx/2", type: "counts", items: ids.map(id => ({ id, cells: { n: 77 } })) };
  } });
  await expect(page.locator('.cx-row[data-cx-id="n0"]')).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveCount(0); await expect(page.getByRole("combobox")).toHaveCount(0);
  await page.evaluate(ids => api.refreshCounts(ids), many);
  await expect(page.locator('.cx-row[data-cx-id="n0"]')).toContainText("77");
  expect(asked.sort((a, b) => b - a)).toEqual([50, 50, 20]);
});
