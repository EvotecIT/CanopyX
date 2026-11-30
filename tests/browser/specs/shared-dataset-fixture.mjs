import fs from "node:fs";
import path from "node:path";
import { repo, runtimeAssets } from "./support.mjs";

export const ORIGIN = "http://canopyx.test";
export const COLUMNS = [{ id: "region", kind: "text" }, { id: "amount", kind: "number" }];
export const ROWS = Array.from({ length: 6 }, (_, i) => ({ id: "o" + i, cells: { region: i % 2 ? "South" : "North", amount: i * 10 } }));
export const grid = (id, source = { kind: "inline", dataset: "orders" }, columns = [{ id: "region", title: "Region", kind: "text", rowHeader: true, sortable: true },
  { id: "amount", title: "Amount", kind: "number", sortable: true }]) =>
  ({ protocol: "canopyx/2", type: "grid", id, label: id, rowHeight: 32, pageSize: 50, selection: "none", search: true, source, columns });
const json = value => JSON.stringify(value).replace(/</g, "\\u003c");

export function html(dataset, views, { chunks = [], script = "", parts = [], theme = "light", nonce, runtime = "reporting" } = {}) {
  const { script: runtimeScript, style } = runtimeAssets(runtime);
  const element = dataset ? `<div class="cx-dataset" data-cx-dataset="${dataset.id}" hidden><script type="application/json" class="cx-config">${json({ protocol: "canopyx/2", type: "dataset", ...dataset })}</script>` +
    chunks.map(text => `<script type="application/x-canopyx-rows">${text}</script>`).join("") + "</div>" : "";
  const attr = nonce ? ` nonce="${nonce}"` : "";
  const files = extension => parts.map(name => path.join(repo, "CanopyX.Html/Assets/canopyx-" + name + extension));
  const scripts = files(".js").map(file => fs.readFileSync(file, "utf8")).join("\n");
  const styles = files(".css").filter(file => fs.existsSync(file)).map(file => fs.readFileSync(file, "utf8")).join("\n");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Datasets</title><style${attr}>${style}\n${styles}</style><script${attr}>${runtimeScript}\n${scripts}</script></head><body>` +
    `<script${attr}>${script}</script>${element}` + views.map(view => `<div class="cx-host" data-canopyx-host id="${view.id}" data-cx-height="320px" data-cx-theme="${theme}">` +
    `<script type="application/json" class="cx-config">${json(view)}</script></div>`).join("") + "</body></html>";
}
export async function open(page, body, headers) {
  page.errors = [];
  page.on("pageerror", error => page.errors.push(error.message));
  await page.route(ORIGIN + "/page", route => route.fulfill({ contentType: "text/html", body, headers }));
  await page.goto(ORIGIN + "/page");
}
export const ids = (page, host) => page.locator(`#${host} .cx-row[data-cx-id]`).evaluateAll(rows => rows.map(row => row.dataset.cxId));
export const api = host => `document.getElementById(${JSON.stringify(host)}).canopyx`;

export async function holdQuerySlice(page) {
  await page.evaluate(() => {
    // Spend the first slice's time budget deterministically and pause at its real browser yield.
    const now = performance.now, origin = now.call(performance);
    let elapsed = 0;
    performance.now = () => origin + (elapsed += 16);
    Object.defineProperty(window, "scheduler", { configurable: true, value: { yield: () =>
      window.releaseQuery ? Promise.resolve() : new Promise(resolve => {
        performance.now = now;
        window.releaseQuery = resolve;
      }) } });
  });
}
