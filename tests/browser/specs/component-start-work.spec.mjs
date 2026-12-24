// Starting many components at once: work that covers the whole page happens once, not once per component. The page supplies the
// part and its stylesheet itself, so the runtime finds none of its own and has nothing to keep from one component to the next.
import path from "node:path";
import { expect, test } from "@playwright/test";
import { readAsset } from "./part-fixture-support.mjs";

const drawer = n => `<dialog class="cx-drawer" id="drawer-${n}" data-cx-drawer data-side="end" data-state="closed" aria-label="Record ${n}">
  <div data-cx-part="body"><p>Details of record ${n}</p></div></dialog>`;
const pageOf = count => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Drawers</title><style>${readAsset("canopyx.css")}</style>
  <script>${readAsset("canopyx-ui.js")}</script></head><body><main>${Array.from({ length: count }, (_, n) => drawer(n)).join("")}</main>
  <script>CanopyX.setPartLoader(async ({ name }) => {
    const load = element => new Promise((resolve, reject) => { element.onload = resolve; element.onerror = reject; document.head.append(element); });
    await load(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/part/canopyx-" + name + ".css" }));
    await load(Object.assign(document.createElement("script"), { src: "/part/canopyx-" + name + ".js" }));
    return true;
  });</script></body></html>`;

async function startWork(page, count) {
  await page.route("https://canopyx.test/**", route => {
    const { pathname } = new URL(route.request().url());
    return pathname === "/" ? route.fulfill({ contentType: "text/html", body: pageOf(count) }) :
      route.fulfill({ contentType: pathname.endsWith(".css") ? "text/css" : "text/javascript", body: readAsset(path.basename(pathname)) });
  });
  await page.addInitScript(() => {
    const work = window.work = { searches: 0, observers: 0 };
    for (const name of ["querySelector", "querySelectorAll"]) {
      const native = Document.prototype[name];
      Document.prototype[name] = function (...values) { work.searches++; return native.apply(this, values); };
    }
    const observe = MutationObserver.prototype.observe;
    MutationObserver.prototype.observe = function (...values) { work.observers++; return observe.apply(this, values); };
  });
  await page.goto("https://canopyx.test/");
  return page.evaluate(async () => {
    const apis = CanopyX.mountUi(document);
    await Promise.all(apis.map(api => api.ready));
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    const work = { ...window.work };
    apis[3].open();
    return { ...work, started: apis.length, opens: document.getElementById("drawer-3").open };
  });
}

test("starting ten times the drawers searches and watches the page no more often", async ({ page, context }) => {
  const few = await startWork(page, 20), other = await context.newPage(), many = await startWork(other, 200);
  expect([few.started, many.started, few.opens, many.opens]).toEqual([20, 200, true, true]);
  expect(many.searches).toBe(few.searches);
  // The theme is watched once per element: each drawer adds itself, and the elements above it are shared.
  expect(many.observers - few.observers).toBeLessThanOrEqual(180);
});
