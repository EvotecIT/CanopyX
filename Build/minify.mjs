// Minifies the assembled runtime scripts (Build/Sync-Assets.ps1). The input is a JSON array of jobs; the output is the
// same array of minified scripts. Entry points also use esbuild's syntax pass. Property names stay intact and the target
// stays modern JavaScript. A leading /* */ block identifying the file is kept.
import fs from "node:fs";
import { transformSync } from "esbuild";

const [input, output] = process.argv.slice(2);
const jobs = JSON.parse(fs.readFileSync(input, "utf8"));
const result = jobs.map(job => {
  const header = /^\/\*[\s\S]*?\*\/\n/.exec(job.code)?.[0] ?? "";
  const { code } = transformSync(job.code.slice(header.length), {
    loader: "js", format: job.module ? "esm" : undefined, target: "esnext", charset: "utf8", legalComments: "none",
    minifyIdentifiers: true, minifyWhitespace: true, minifySyntax: !!job.syntax, logLevel: "error"
  });
  return header + code;
});
fs.writeFileSync(output, JSON.stringify(result));
