import { test, expect } from "@playwright/test";
import { grid, html, open } from "./shared-dataset-fixture.mjs";

const columns = [
  { id: "title", title: "Task", kind: "text", rowHeader: true },
  { id: "lane", title: "Lane", kind: "text", sortable: true },
  { id: "start", title: "Starts", kind: "datetime" },
  { id: "end", title: "Ends", kind: "datetime" },
  { id: "amount", title: "Points", kind: "number" }
];
const start = "2026-10-16T10:00:00Z", end = "2026-10-16T18:00:00Z";
const task = (id, title, lane, amount) => ({ id, cells: { title, lane, start, end, amount } });
const first = task("first", "Design review", "Queued", 10);
const second = task("second", "Publish draft", "Ready", 15);
const calendar = { start: "start", end: "end", title: "title", date: "2026-10-16", timeZone: "UTC", nowIndicator: false };
const view = id => grid(id, undefined, columns);
const pivot = { ...view("pivot"), reporting: {
  aggregates: [{ id: "points", column: "amount", operation: "sum", label: "Points" }],
  pivot: { rows: [{ column: "lane", direction: "asc" }], columns: [], values: ["points"] }
} };
const plan = { ...view("plan"), calendar: {
  ...calendar, view: "timeline", views: ["timeline"], phone: "timeline", resource: "lane",
  resources: { view: { protocol: "canopyx/2", type: "view", id: "lanes", label: "Lanes", rowHeight: 34, selection: "single",
    source: { kind: "inline" }, columns: [{ id: "name", title: "Lane", kind: "text" }],
    roots: ["Queued", "Ready"].map(name => ({ id: name, label: name })) } }
}, plan: {} };

test("board, calendar, plan, pivot and printed rows follow a shared patch and replacement", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {
    window.parent.printed = [...document.querySelectorAll("[data-cx-print-record]")].map(row => row.firstElementChild.textContent);
  }; });
  const views = [{ ...view("board"), board: { column: "lane", titleColumn: "title" } },
    { ...view("calendar"), calendar: { ...calendar, view: "week", views: ["week"], phone: "week" } }, plan, pivot, view("paper")];
  const dataset = { id: "orders", columns, rows: [first] };
  await open(page, html(dataset, views, { parts: ["board", "plan", "buckets", "pivot"] }));
  await expect(page.locator("#paper")).toHaveAttribute("data-cx-ready", "true");
  const board = page.locator("#board .cx-board-card"), cal = page.locator("#calendar .cx-cal-ev-title"), tasks = page.locator("#plan .cx-plan-task .cx-cal-ev-title");
  const boardLane = page.locator("#board .cx-board-lane").filter({ has: page.getByRole("heading", { name: "Ready", exact: true }) });
  const totals = () => page.evaluate(() => document.getElementById("pivot").canopyx.getPivotResult()?.cells
    .find(cell => cell.row === "r" && cell.column === "c")?.aggregates.points);
  const print = () => page.evaluate(async () => {
    await document.getElementById("paper").canopyx.print({ scope: "all" });
    return window.printed;
  });
  await expect(board).toHaveText(/Design review/);
  await expect(cal).toHaveText("Design review");
  await expect(tasks).toHaveText("Design review");
  await expect(page.locator("#pivot table")).toBeVisible();
  await expect.poll(totals).toBe(10);
  expect(await print()).toEqual(["Design review"]);

  await page.evaluate(row => CanopyX.dataset("orders").applyTransaction({
    update: [{ id: "first", cells: { title: "Review complete", lane: "Ready", amount: 20 } }], add: [row]
  }), second);
  await expect(boardLane.locator(".cx-board-card")).toHaveCount(2);
  await expect(cal.filter({ hasText: "Review complete" })).toHaveCount(1);
  await expect(tasks.filter({ hasText: "Review complete" })).toHaveCount(1);
  await expect(cal.filter({ hasText: "Publish draft" })).toHaveCount(1);
  await expect(tasks.filter({ hasText: "Publish draft" })).toHaveCount(1);
  await expect(page.locator("#pivot table")).toBeVisible();
  await expect.poll(totals).toBe(35);
  expect(await print()).toEqual(["Review complete", "Publish draft"]);

  await page.evaluate(row => CanopyX.dataset("orders").setRows([row]), second);
  await expect(board).toHaveText(/Publish draft/);
  await expect(cal).toHaveText("Publish draft");
  await expect(tasks).toHaveText("Publish draft");
  await expect(page.locator("#pivot table")).toBeVisible();
  await expect.poll(totals).toBe(15);
  expect(await print()).toEqual(["Publish draft"]);
  expect(page.errors).toEqual([]);
});

test("destroy clears a solo timeline after switching to the month view", async ({ page }) => {
  const solo = { ...view("solo"), calendar: { ...calendar, view: "timeline", views: ["timeline", "month"], phone: "timeline" } };
  await open(page, html({ id: "orders", columns, rows: [first] }, [solo], { parts: ["timeline"] }));
  const canvas = page.locator("#solo .cx-tl-canvas");
  await expect(canvas.locator(".cx-cal-ev-title")).toHaveText("Design review");
  await canvas.evaluate(element => { window.timelineCanvas = element; });
  await page.evaluate(() => document.getElementById("solo").canopyx.setCalendarView("month"));
  await expect(canvas).toHaveCount(0);
  await expect(page.locator("#solo .cx-cal-ev-title")).toHaveText("Design review");
  await page.evaluate(async () => {
    document.getElementById("solo").canopyx.destroy();
    await CanopyX.dataset("orders").remove();
  });
  expect(await page.evaluate(() => window.timelineCanvas.childElementCount)).toBe(0);
});

test("destroy detaches a plan's phone agenda", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, html({ id: "orders", columns, rows: [first] }, [plan], { parts: ["plan"] }));
  const agenda = page.locator("#plan .cx-plan-agenda");
  await expect(agenda.locator(".cx-plan-agenda-title")).toHaveText("Design review");
  await agenda.evaluate(element => { window.planAgenda = element; });
  await page.evaluate(async () => {
    document.getElementById("plan").canopyx.destroy();
    await CanopyX.dataset("orders").remove();
  });
  expect(await page.evaluate(() => window.planAgenda.parentNode === null)).toBe(true);
});
