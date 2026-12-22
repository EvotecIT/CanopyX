import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { finishedStatus, laneProblems, planShards } from "./shards.mjs";

const ids = [
  ...["a", "b", "c", "d", "e"].map(title => `[webkit] › big.spec.mjs › ${title}`),
  ...["a", "b"].map(title => `[webkit] › small.spec.mjs › group › ${title}`),
  ...["one", "two", "three", "four"].map(page => `[webkit] › sweep.spec.mjs › axe on ${page}`),
  "[visual] › big.spec.mjs › a"
];

test("shards keep serial spec files whole, stripe parallel-file tests and balance test counts", () => {
  const shards = planShards(ids, 3, file => file === "sweep.spec.mjs");
  assert.deepEqual(shards.map(shard => shard.lines), [
    ["[webkit] › sweep.spec.mjs › axe on one", "[webkit] › sweep.spec.mjs › axe on four", "[visual] › big.spec.mjs"],
    ["[webkit] › sweep.spec.mjs › axe on two", "[webkit] › big.spec.mjs"],
    ["[webkit] › sweep.spec.mjs › axe on three", "[webkit] › small.spec.mjs"]
  ]);
  assert.deepEqual(shards.flatMap(shard => shard.ids).sort(), [...ids].sort());
  assert.deepEqual(shards.map(shard => shard.ids.length), [3, 6, 3]);
});

test("lane coverage rejects missing shards and tests that were dropped, duplicated, unlisted or not run once, or only skipped", () => {
  const records = planShards(ids, 2, () => false).map((shard, index) => ({ shard: index + 1, shards: 2, full: ids,
    assigned: shard.ids, selected: shard.ids, results: shard.ids.map(id => ({ id, status: "passed" })) }));
  assert.deepEqual(laneProblems(records, 2), []);
  assert.deepEqual(laneProblems(records.slice(0, 1), 2).slice(0, 1), ["shard 2/2 has no record"]);
  const [first, second] = records;
  const dropped = second.assigned[0];
  const broken = [first, { ...second, assigned: second.assigned.slice(1), selected: second.selected.slice(1),
    results: [...second.results.slice(1), { id: first.assigned[0], status: "passed" }, { id: "[webkit] › new.spec.mjs › x", status: "passed" }] }];
  assert.deepEqual(laneProblems(broken, 2), [
    `shard 2: ran without assignment: ${first.assigned[0]}`,
    "shard 2: ran without assignment: [webkit] › new.spec.mjs › x",
    `assigned to 0 shards: ${dropped}`
  ]);
  const unrun = [first, { ...second, results: second.results.slice(1) }];
  assert.deepEqual(laneProblems(unrun, 2), [`shard 2: ran 0 times: ${dropped}`]);
  const empty = [first, { ...second, assigned: [], selected: [], results: [] }];
  assert.ok(laneProblems(empty, 2).includes("shard 2: the shard has no tests"));
  const skipped = [first, { ...second, results: second.results.map(result => ({ ...result, status: "skipped" })) }];
  assert.deepEqual(laneProblems(skipped, 2), ["shard 2: every test skipped"]);
});

test("the stall watchdog passes output through, keeps the exit status and ends a silent run", async () => {
  const { runWatched, stallLimit, browsersRoot } = await import("./stall-watchdog.mjs");
  const chunks = [], logs = [], output = { write: chunk => chunks.push(String(chunk)) };
  const ok = await runWatched(process.execPath, ["-e", "console.log('ok 1'); process.exitCode = 3"], { stallMs: 2000, output, log: text => logs.push(text) });
  assert.equal(ok, 3);
  assert.match(chunks.join(""), /ok 1/);
  assert.deepEqual(logs, []);
  const silent = await runWatched(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stallMs: 300, output, log: text => logs.push(text), browsersRoot: "/nowhere" });
  assert.equal(silent, 1);
  assert.match(logs[0], /printed nothing for 0 s/);
  assert.match(logs[1], /still silent/);
  // A run whose every test ended keeps the tests' own result when only the browser's close is outstanding.
  for (const status of [0, 1]) {
    logs.length = 0;
    const closed = await runWatched(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stallMs: 300, output, log: text => logs.push(text), browsersRoot: "/nowhere", finished: () => status });
    assert.equal(closed, status);
    assert.match(logs[1], /::warning::Every browser test ended/);
  }
  assert.equal(stallLimit({}), 300000);
  assert.equal(stallLimit({ CANOPYX_TEST_STALL_SECONDS: "20" }), 20000);
  assert.throws(() => stallLimit({ CANOPYX_TEST_STALL_SECONDS: "0" }));
  assert.equal(browsersRoot({ LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" }, "win32", "C:\\Users\\a").endsWith("ms-playwright"), true);
});

test("the Windows cleanup picks the run's browsers and their orphaned helpers, not another run's", async t => {
  const { spawnSync } = await import("node:child_process");
  if (spawnSync("pwsh", ["-NoProfile", "-Command", "exit 0"]).status !== 0) return t.skip("PowerShell 7 is not installed");
  const { windowsBrowserScript } = await import("./stall-watchdog.mjs");
  const root = "C:\\pw\\ms-playwright", browser = name => `'${root}\\webkit\\${name}.exe'`;
  const process = (id, parent, exe, seconds) => `[pscustomobject]@{ProcessId=${id};ParentProcessId=${parent};ExecutablePath=${exe};CreationDate=$now.AddSeconds(${seconds})}`;
  const fake = "@(" + [
    process(1234, 1, "'C:\\node.exe'", -600), process(2000, 1234, "'C:\\node.exe'", 0), process(3000, 2000, browser("Playwright"), 0),
    process(3001, 9999, browser("WebKitNetworkProcess"), 0), process(3002, 3001, browser("WebKitWebProcess"), 1),
    process(3003, 7777, browser("WebKitWebProcess"), 0), process(7777, 1, "'C:\\reused.exe'", 5),
    process(4000, 5000, browser("Playwright"), 0), process(4001, 4000, browser("WebKitWebProcess"), 1), process(5000, 1, "'C:\\node.exe'", -60)
  ].join(",") + ")";
  // The script is written for Windows paths; on other systems the separator it appends is replaced.
  const script = "$now = Get-Date; " + windowsBrowserScript(root, 1234, new Date(Date.now() - 60000), false)
    .replace(root + "/", root + "\\").replace("@(Get-CimInstance Win32_Process)", fake);
  const listed = spawnSync("pwsh", ["-NoProfile", "-Command", script], { encoding: "utf8" }).stdout.trim().split(/\r?\n/).map(line => line.split(" ")[0]);
  assert.deepEqual(listed, ["3000", "3001", "3002", "3003"]);
});

test("the run record appears when the last test ends and takes in an error reported after it", async t => {
  const { default: Reporter } = await import("./test-record-reporter.mjs");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "canopyx-record-")), file = path.join(folder, "ran.json"), before = process.env.CANOPYX_TEST_RECORD;
  t.after(() => {
    if (before === undefined) delete process.env.CANOPYX_TEST_RECORD; else process.env.CANOPYX_TEST_RECORD = before;
    fs.rmSync(folder, { recursive: true, force: true });
  });
  process.env.CANOPYX_TEST_RECORD = file;
  const entry = title => ({ titlePath: () => ["", "chromium", "a.spec.mjs", title], location: { file: path.join(folder, "a.spec.mjs") }, ok: () => true });
  const tests = [entry("one"), entry("two")], reporter = new Reporter(), read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  reporter.onBegin({ rootDir: folder }, { allTests: () => tests });
  reporter.onTestEnd(tests[0], { status: "passed" });
  assert.equal(fs.existsSync(file), false);
  reporter.onTestEnd(tests[1], { status: "passed" });
  assert.equal(finishedStatus(read()), 0);
  reporter.onError({ message: "a worker crashed" });
  assert.equal(finishedStatus(read()), 1);
  assert.deepEqual(fs.readdirSync(folder), ["ran.json"]);
});
