import { test } from "node:test";
import assert from "node:assert/strict";
import { versionProblem } from "../../../Build/Check-NpmVersion.mjs";

test("a changed API needs a higher minor than the last release, once per release line", () => {
  const api = ["api/canopyx.d.ts.txt"];
  assert.match(versionProblem("0.6.0", "0.6.43", api), /higher minor/);
  assert.match(versionProblem("0.6.44", "0.6.43", api), /higher minor/);
  assert.equal(versionProblem("0.7.0", "0.6.43", api), null);
  assert.equal(versionProblem("1.0.0", "0.10.2", api), null);
  assert.match(versionProblem("0.9.0", "0.10.2", api), /higher minor/);
  assert.equal(versionProblem("0.6.0", "0.6.43", []), null);
});
