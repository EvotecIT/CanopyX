// Fails when the npm package's public API changed since the last npm release and package.json still allows a patch
// (docs/versioning.md#raising-the-minor-version). The publisher takes package.json's version as its minimum.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const baselines = ["api/canopyx.d.ts.txt", "api/canopyx-roles.txt", "api/canopyx-appearance.txt"];
const minor = version => version.split(".").slice(0, 2).map(Number);

/** What is wrong with the declared version, or null. `changed` lists the baselines that differ from the released ones. */
export function versionProblem(declared, released, changed) {
  const [major, line] = minor(declared), [lastMajor, lastLine] = minor(released);
  if (!changed.length || major > lastMajor || major === lastMajor && line > lastLine) return null;
  return changed.join(", ") + " changed since npm " + released + ", so package.json needs a higher minor version than that (it has " + declared + ").";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 });
  const text = value => value.replace(/\r\n/g, "\n");
  let tag = null;
  try { tag = git("describe", "--tags", "--match", "npm-v*", "--abbrev=0").trim(); } catch { /* a shallow clone or a source archive */ }
  if (!tag) {
    // Build.ps1 also runs in shallow clones; the workflow job that has the full history passes --require-tag.
    console.log("npm version check skipped: no npm-v tag is reachable from this checkout.");
    if (process.argv.includes("--require-tag")) process.exitCode = 1;
  } else {
    const released = file => { try { return text(git("show", tag + ":" + file)); } catch { return ""; } };
    const changed = baselines.filter(file => text(fs.readFileSync(path.join(root, file), "utf8")) !== released(file));
    const problem = versionProblem(JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version, tag.slice("npm-v".length), changed);
    if (problem) { console.error(problem); process.exitCode = 1; }
    else console.log("npm version check passed against " + tag + ".");
  }
}
