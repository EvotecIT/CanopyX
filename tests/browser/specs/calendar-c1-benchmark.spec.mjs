import path from "node:path";
import { test, expect } from "@playwright/test";
import { measureResourceColumns, measureTimelineNavigation } from "../bench/calendar-resource-benchmark.mjs";

test("resource column baseline and current at normal and 4x CPU @benchmark", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "CPU throttling requires Chromium.");
  test.setTimeout(240000);
  const out = process.env.CANOPYX_BENCH_OUTPUT;
  test.skip(!out, "Set CANOPYX_BENCH_OUTPUT to a task-owned output folder.");
  const report = await measureResourceColumns(browser, path.join(out, "calendar-resource-columns.json"));
  expect(report.cases).toHaveLength(24);
  for (const item of report.cases.filter(item => item.candidate === "current" && item.count >= 48)) {
    expect(item.samples.every(sample => sample.resources > 0 && sample.resources <= 24 && sample.slots <= 480 && sample.visibleEvents > 0 && sample.logicalEvents === item.count)).toBe(true);
  }
});

test("timeline of 2,000 resources and 50,000 events, baseline and current, at normal and 4x CPU @benchmark", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "CPU throttling requires Chromium.");
  test.setTimeout(600000);
  const out = process.env.CANOPYX_BENCH_OUTPUT;
  test.skip(!out, "Set CANOPYX_BENCH_OUTPUT to a task-owned output folder.");
  const report = await measureTimelineNavigation(browser, path.join(out, "calendar-timeline-navigation.json"));
  expect(report.cases).toHaveLength(4);
  // Both candidates window the resources: a bounded number of lanes, never one per resource.
  for (const item of report.cases) expect(item.samples.every(sample => sample.lanes > 0 && sample.lanes < 200)).toBe(true);
});
