// Recurrence rules with times of day and positions (docs/calendar.md#recurrence): BYHOUR, BYMINUTE and BYSECOND give a day
// several occurrences in the series zone, across daylight saving changes, BYSETPOS picks among a period's times, iCalendar
// import and export keep the parts, and a move of the whole series that its fixed times would not follow is refused.
import http from "node:http";
import { expect, test } from "@playwright/test";
import { api, openBuilt } from "./calendar-support.mjs";
import { calendarEditPage } from "./calendar-edit-contracts-support.mjs";
import { nextFrames } from "./support.mjs";
import { calendarRangePage, calendarRow } from "./calendar-range-support.mjs";

let server, origin, pages = new Map(), sequence = 0;
test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const content = pages.get(request.url);
    response.writeHead(content ? 200 : 404, { "Content-Type": request.url.endsWith(".ics") ? "text/calendar" : "text/html" }).end(content || "Missing fixture");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(async () => { await new Promise(resolve => server.close(resolve)); });
test.afterEach(() => { pages.clear(); });

async function open(page, rows, calendar) {
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  const url = "/recurrence-times-" + sequence++;
  pages.set(url, calendarRangePage(rows, { inline: true, calendar }));
  await page.goto(origin + url);
  await page.waitForSelector("[data-cx-calendar-ready]");
  return errors;
}
const starts = page => api(page, "api => api.getCalendarEvents().map(event => event.start)");

test("the last weekday of every month shows on that day only", async ({ page }) => {
  // 09:00 in Warsaw: 07:00 UTC in summer time, 08:00 UTC after the change on 25 October.
  const errors = await open(page, [calendarRow("close", "2026-09-30T07:00:00Z", "2026-09-30T08:00:00Z", { title: "Month close", rule: "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1" })],
    { timeZone: "Europe/Warsaw", date: "2026-10-16", view: "month" });
  expect(await starts(page)).toEqual(["2026-09-30T07:00:00Z", "2026-10-30T08:00:00Z"]);
  await api(page, "api => api.setCalendarDate('2027-01-10')");
  // 31 January 2027 is a Sunday, so the last weekday is Friday the 29th.
  await expect.poll(() => starts(page)).toEqual(["2026-12-31T08:00:00Z", "2027-01-29T08:00:00Z"]);
  expect(errors).toEqual([]);
});

test("BYHOUR=9,17 shows two occurrences a day that keep their wall-clock times across a DST change", async ({ page }) => {
  const errors = await open(page, [calendarRow("check", "2026-10-19T07:00:00Z", "2026-10-19T07:30:00Z", { title: "Check", rule: "FREQ=DAILY;COUNT=14;BYHOUR=9,17" })],
    { timeZone: "Europe/Warsaw", date: "2026-10-19", view: "week" });
  const expected = [];
  for (let day = 19; day <= 25; day++) {
    const offset = day < 25 ? 2 : 1;
    expected.push(`2026-10-${day}T${String(9 - offset).padStart(2, "0")}:00:00Z`, `2026-10-${day}T${17 - offset}:00:00Z`);
  }
  expect(await starts(page)).toEqual(expected);
  // Every day draws its two blocks at the same two heights.
  const tops = await page.locator(".cx-cal-slots .cx-cal-ev-block").evaluateAll(elements => elements.map(element => element.style.getPropertyValue("--t")));
  expect(tops).toHaveLength(14);
  expect(new Set(tops).size).toBe(2);
  expect(errors).toEqual([]);
});

// The first occurrence and a later one: either way the fixed times would stay where they are while the start moved.
for (const [mode, refused, index] of [["all", true, 0], ["following", true, 2], ["this", false, 2]]) test("a BYHOUR series " + (refused ? "refuses" : "accepts") + " a time change in " + mode + " mode", async ({ page }) => {
  await openBuilt(page, "fixed-times-" + mode + ".html", calendarEditPage({ occurrence: mode, inline: true, rule: "FREQ=DAILY;COUNT=5;BYHOUR=9" }));
  await nextFrames(page);
  const event = page.locator('.cx-cal-ev[data-cx-record="event"]').nth(index);
  await event.scrollIntoViewIfNeeded(); await event.focus(); await page.keyboard.press("F2");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  if (refused) {
    await expect(page.locator(".cx-cal-notice")).toContainText("Only the time of a whole series can be moved here.");
    expect(await page.evaluate(() => window.commits)).toEqual([]);
  } else await expect.poll(() => page.evaluate(() => window.commits.length)).toBe(1);
  expect(await page.evaluate(() => window.errors)).toEqual([]);
});

test("iCalendar import keeps the times of day and export writes them back", async ({ page }) => {
  pages.set("/times.ics", ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:times", "DTSTART;TZID=America/New_York:20260306T090000", "DURATION:PT30M",
    "SUMMARY:Twice a day", "RRULE:FREQ=DAILY;COUNT=8;BYHOUR=9,17;BYMINUTE=0", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"));
  const calendar = { timeZone: "America/New_York", date: "2026-03-06", view: "week", sources: [{ id: "imported", label: "Imported", ics: "/times.ics" }] };
  const errors = await open(page, [], calendar);
  // 09:00 and 17:00 in New York: UTC-5 until 8 March, UTC-4 from then on.
  await expect.poll(() => starts(page)).toEqual(["2026-03-06T14:00:00Z", "2026-03-06T22:00:00Z", "2026-03-07T14:00:00Z", "2026-03-07T22:00:00Z", "2026-03-08T13:00:00Z", "2026-03-08T21:00:00Z"]);
  const text = await api(page, "async api => (await api.exportCalendar({})).text");
  expect(text).toMatch(/RRULE:FREQ=DAILY;UNTIL=20260309T210000Z;BYHOUR=9,17;BYMINUTE=0\r\n/);
  pages.set("/times-roundtrip.ics", text);
  const again = await open(page, [], { ...calendar, sources: [{ id: "roundtrip", label: "Roundtrip", ics: "/times-roundtrip.ics" }] });
  await expect.poll(() => starts(page)).toEqual(["2026-03-06T14:00:00Z", "2026-03-06T22:00:00Z", "2026-03-07T14:00:00Z", "2026-03-07T22:00:00Z", "2026-03-08T13:00:00Z", "2026-03-08T21:00:00Z"]);
  expect(errors).toEqual([]); expect(again).toEqual([]);
});

test("iCalendar export preserves all starts excluded by a civil date", async ({ page }) => {
  const calendar = { timeZone: "utc", date: "2026-10-16", view: "week" };
  await open(page, [calendarRow("repeat", "2026-10-14T09:00:00Z", "2026-10-14T09:30:00Z", {
    rule: "FREQ=DAILY;COUNT=6;BYHOUR=9,17", exceptions: "2026-10-15"
  })], calendar);
  const expected = ["2026-10-14T09:00:00Z", "2026-10-14T17:00:00Z", "2026-10-16T09:00:00Z", "2026-10-16T17:00:00Z"];
  expect(await starts(page)).toEqual(expected);
  const text = await api(page, "async api => (await api.exportCalendar({})).text");
  expect(text.match(/^EXDATE:.*$/gm)).toEqual(["EXDATE:20261015T090000Z", "EXDATE:20261015T170000Z"]);
  pages.set("/excluded.ics", text);
  await open(page, [], { ...calendar, sources: [{ id: "excluded", label: "Excluded", ics: "/excluded.ics" }] });
  await expect.poll(() => starts(page)).toEqual(expected);
});

test("all-day iCalendar dates ignore intraday parts before counting and when exported", async ({ page }) => {
  pages.set("/all-day.ics", ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:dates", "DTSTART;VALUE=DATE:20261014",
    "SUMMARY:All day", "RRULE:FREQ=DAILY;COUNT=2;BYHOUR=9,17;BYMINUTE=30;BYSECOND=60", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"));
  await open(page, [], { timeZone: "utc", date: "2026-10-16", view: "week", sources: [{ id: "dates", label: "Dates", ics: "/all-day.ics" }] });
  await expect.poll(() => starts(page)).toEqual(["2026-10-14T00:00:00Z", "2026-10-15T00:00:00Z"]);
  const text = await api(page, "async api => (await api.exportCalendar({})).text");
  expect(text).toContain("RRULE:FREQ=DAILY;UNTIL=20261015\r\n");
});

test("second-level occurrences near midnight remain short and have distinct labels", async ({ page }, info) => {
  pages.set("/seconds.ics", ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:seconds", "DTSTART:20261016T000005Z",
    "DURATION:PT5S", "SUMMARY:Pulse", "RRULE:FREQ=DAILY;COUNT=2;BYSECOND=5,30", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"));
  await open(page, [], { timeZone: "utc", date: "2026-10-16", view: "day", views: ["day"], scrollTime: "00:00", sources: [{ id: "seconds", label: "Seconds", ics: "/seconds.ics" }] });
  const blocks = page.locator(".cx-cal-ev-block");
  await expect(blocks).toHaveCount(2);
  await expect(blocks.nth(0)).toHaveAccessibleName(/12:00:05/);
  await expect(blocks.nth(1)).toHaveAccessibleName(/12:00:30/);
  await expect(blocks.nth(0).locator(".cx-cal-ev-time")).toContainText("12:00:05");
  await expect(blocks.nth(1).locator(".cx-cal-ev-time")).toContainText("12:00:30");
  const heights = await blocks.evaluateAll(items => items.map(item => Number(item.style.getPropertyValue("--h"))));
  expect(heights.every(height => height > 0 && height <= 30)).toBe(true);
  if (process.env.CANOPYX_EVIDENCE) await page.locator(".cx-cal").screenshot({ path: info.outputPath("second-level-occurrences.png") });
});

for (const [mode, rule, start, selected, oldRule] of [
  ["all", "FREQ=DAILY;COUNT=6;BYHOUR=9,17", "2026-10-14T09:00:00Z", "2026-10-14T17:00:00Z", null],
  ["following", "FREQ=DAILY;BYSECOND=15", "2026-10-14T09:00:14.500Z", "2026-10-14T09:00:15Z", "FREQ=DAILY;BYSECOND=15;COUNT=1"],
  ["following", "FREQ=DAILY;BYHOUR=9,17;UNTIL=20261016T090000Z", "2026-10-14T09:00:00Z", "2026-10-14T17:00:00Z", "FREQ=DAILY;BYHOUR=9,17;UNTIL=20261014T165959Z"]
]) test(mode + " resize preserves the starts of " + rule, async ({ page }) => {
  const end = new Date(Date.parse(start) + 1800000).toISOString();
  await openBuilt(page, "resize-clock-" + mode + ".html", calendarEditPage({ occurrence: mode, inline: true, rule, starts: start, ends: end }));
  const before = await page.evaluate(() => document.getElementById("cal").canopyx.getCalendarEvents().map(event => event.start));
  const event = page.locator('.cx-cal-ev[data-cx-event="event@' + selected + '"]');
  await event.scrollIntoViewIfNeeded(); await event.focus(); await page.keyboard.press("F2");
  await page.keyboard.press("Shift+ArrowDown"); await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => window.commits.length)).toBe(mode === "following" ? 2 : 1);
  if (oldRule) expect(await page.evaluate(() => window.commits.flatMap(batch => batch.rows).find(row => row.id === "event").values.rule)).toBe(oldRule);
  await expect.poll(() => page.evaluate(() => document.getElementById("cal").canopyx.getCalendarEvents().map(event => event.start))).toEqual(before);
});

test("a late booking is refused when a dense unavailable range exceeds the drawing limit", async ({ page }) => {
  const hours = Array.from({ length: 24 }, (_, hour) => hour).join(",");
  await openBuilt(page, "dense-unavailable.html", calendarEditPage({ inline: true, create: true, date: "2026-11-15", view: "month", ranges: [{
    start: "2026-11-01T00:00:00Z", end: "2026-11-01T00:05:00Z", kind: "unavailable", label: "Unavailable", recurrence: "FREQ=DAILY;BYHOUR=" + hours + ";BYMINUTE=0,30"
  }] }));
  const day = page.locator('.cx-cal-day[data-cx-day="' + Date.UTC(2026, 10, 25) / 86400000 + '"]');
  await day.click({ position: { x: 60, y: 65 } });
  await expect(page.locator(".cx-cal-notice")).toContainText(/unavailable/i);
  await expect(page.getByRole("dialog", { name: "New event" })).toHaveCount(0);
});
