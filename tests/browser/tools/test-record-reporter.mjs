// Records which tests a Playwright run selected and the final status of each test it ran, for the shard runner
// (tools/shards.mjs). CANOPYX_TEST_RECORD names the JSON file it writes: when the last selected test has ended, so the
// results outlive a browser that never finishes closing, and again when the run ends.
import fs from "node:fs";
import path from "node:path";

/** The test-list line for a test: [project] › file › titles, with the file relative to the test directory. */
export function testId(rootDir, test) {
  const [, project, , ...titles] = test.titlePath();
  const file = path.relative(rootDir, test.location.file).split(path.sep).join("/");
  return [`[${project}]`, file, ...titles].join(" › ");
}

export default class TestRecordReporter {
  onBegin(config, suite) {
    this.rootDir = config.rootDir;
    this.selected = suite.allTests().map(test => testId(this.rootDir, test));
    this.results = [];
    this.failed = [];
    this.errors = [];
  }

  onTestEnd(test, result) {
    // Without retries each test ends once; a repeated id shows a test that ran twice.
    const id = testId(this.rootDir, test);
    this.results.push({ id, status: result.status });
    if (!test.ok()) this.failed.push(id);
    if (this.results.length === this.selected.length) this.save();
  }

  // An error outside a test, such as a worker that crashed or a fixture that failed to close.
  onError(error) {
    this.errors?.push(error.message || String(error.value));
    if (this.saved) this.save();
  }

  onEnd() { this.save(); }

  save() {
    const file = process.env.CANOPYX_TEST_RECORD;
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // The shard runner can read the record while the run goes on, so it is replaced whole.
    fs.writeFileSync(file + ".tmp", JSON.stringify({ selected: this.selected, results: this.results, failed: this.failed, errors: this.errors }));
    fs.renameSync(file + ".tmp", file);
    this.saved = true;
  }

  printsToStdio() { return false; }
}
