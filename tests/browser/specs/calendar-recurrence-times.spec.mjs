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
for (const [mode, refused, index] of [["all", true, 0], ["following", true, 2], ["this", false, 2]]) test("a series BYHOUR fixes " + (refused ? "refuses" : "accepts") + " a " + mode + " move to another time", async ({ page }) => {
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
