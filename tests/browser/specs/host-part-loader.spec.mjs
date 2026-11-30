import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { readAsset, requiredParts, partFixture } from "./part-fixture-support.mjs";
import { zipEntry } from "./office-file-support.mjs";

const grid = (id, manual = false) => {
  const view = { protocol: "canopyx/2", type: "grid", id, label: id, source: { kind: "inline" },
    rowHeight: 32, pageSize: 50, selection: "single", search: true, exportFormats: ["xlsx"],
    columns: [{ id: "name", title: "Name", kind: "text", width: 160 }],
    record: { titleColumn: "name", sections: [{ id: "summary", label: "Summary", fields: ["notes"] }], fields: [{ id: "notes", title: "Notes", kind: "text" }] },
    rows: [{ id: "a", cells: { name: "Atlas" }, fields: { notes: "Host carried details" } }] };
  return `<div id="${id}" class="cx-host" data-canopyx-host ${manual ? 'data-cx-mount="manual"' : ""} data-cx-height="240px" data-cx-theme="${id === "first" ? "light" : "dark"}">
    <script type="application/json" class="cx-config">${JSON.stringify(view)}</script></div>`;
};

const tabs = '<div id="tabs" class="cx-tabs" data-cx-tabs><div role="tablist" aria-label="Sections">' +
  '<button id="tab" role="tab" data-tab-id="overview" aria-selected="true" aria-controls="panel">Overview</button></div>' +
  '<section id="panel" role="tabpanel" aria-labelledby="tab">Summary</section></div>';

// The page owns the code that inflates known build assets and supplies them to its CSP and Trusted Types policy.
const packed = text => gzipSync(text).toString("base64");
const cspHash = text => "'sha256-" + createHash("sha256").update(text).digest("base64") + "'";
function offlinePage(useNonce) {
  const nonce = useNonce ? "Y2Fub3B5eA" : "", attribute = nonce ? ` nonce="${nonce}"` : "";
  const assets = requiredParts("ui-tabs", "filter-editor", "record-panel", "export", "office-export");
  const payload = Object.fromEntries(assets.map(part => [part.name, { version: part.version,
    script: packed(readAsset(part.script)), ...(part.style ? { style: packed(readAsset(part.style)) } : {}) }]));
  const host = `const payloads = new Map(Object.entries(JSON.parse(document.querySelector("#payloads").textContent)));
    const trusted = window.trustedTypes?.createPolicy("report-assets", { createScript: text => text });
    const nonce = document.currentScript.nonce;
    const inflate = async base64 => new Response(new Blob([Uint8Array.from(atob(base64), byte => byte.charCodeAt(0))])
      .stream().pipeThrough(new DecompressionStream("gzip"))).text();
    window.requests = [];
    window.violations = [];
    addEventListener("securitypolicyviolation", event => violations.push(event.violatedDirective));
    CanopyX.setPartLoader(async request => {
      requests.push(request);
      const { name, version } = request, payload = payloads.get(name);
      if (payload?.version !== version) return false;
      const attrs = { canopyxPart: name, cxVersion: version };
      const script = document.createElement("script");
      Object.assign(script.dataset, attrs); script.nonce = nonce;
      const text = await inflate(payload.script);
      script.text = trusted ? trusted.createScript(text) : text;
      document.head.appendChild(script); script.remove();
      if (payload.style) {
        const sheet = document.createElement("style");
        sheet.nonce = nonce; sheet.textContent = await inflate(payload.style);
        if (name !== "record-panel") { Object.assign(sheet.dataset, attrs, { canopyxTemplate: "" }); sheet.media = "not all"; }
        else sheet.id = "host-record-style";
        document.head.appendChild(sheet);
      }
      return true;
    });`;
  const scripts = [readAsset("canopyx-ui.js"), host, readAsset("canopyx-grid.js")];
  const styles = [readAsset("canopyx-grid.css")];
  const source = values => (nonce ? ["'nonce-" + nonce + "'"] : [...new Set(values.map(cspHash))]).join(" ");
  const policy = "default-src 'none'; script-src " + source(scripts.concat(assets.map(p => readAsset(p.script)))) +
    "; style-src " + source(styles.concat(assets.filter(p => p.style).map(p => readAsset(p.style)))) +
    "; require-trusted-types-for 'script'; trusted-types canopyx report-assets";
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
    <title>Offline host assets</title>${styles.map(text => `<style${attribute}>${text}</style>`).join("")}
    <script type="application/json" id="payloads">${JSON.stringify(payload)}</script>
    ${scripts.map(text => `<script${attribute}>${text}</script>`).join("")}
    <main>${tabs}${grid("first")}</main><div id="late" hidden>${grid("second", true)}</div>`;
}

for (const policy of ["hash", "nonce"]) test(`a ${policy} policy allows host parts for an upgraded runtime and a later fragment`, async ({ page }, testInfo) => {
  const file = testInfo.outputPath("offline.html");
  await fs.mkdir(testInfo.outputDir, { recursive: true });
  await fs.writeFile(file, offlinePage(policy === "nonce"));
  const companionRequests = [];
  page.on("request", request => { if (/canopyx-.*\.(js|css)$/.test(request.url())) companionRequests.push(request.url()); });
  await page.goto(pathToFileURL(file).href);
  await expect(page.locator("#first [role=gridcell]").getByText("Atlas")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => {
    const slot = document.querySelector("main");
    slot.append(document.querySelector("#late").firstElementChild);
    CanopyX.mount(slot);
  });
  await expect(page.locator("#second [role=gridcell]").getByText("Atlas")).toBeVisible();

  await page.evaluate(() => {
    document.querySelector("#first .cx-grid-filters > summary").click();
    document.querySelector("#second .cx-grid-filters > summary").click();
  });
  await expect(page.getByRole("button", { name: "+ Condition" })).toBeVisible();
  await page.evaluate(() => document.querySelector("#second").canopyx.openRecord("a"));
  await expect(page.getByText("Host carried details")).toBeVisible();
  await expect(page.locator("#host-record-style")).toHaveCount(1);
  await expect(page.locator('style[data-canopyx-owned][data-canopyx-part="ui-tabs"]')).toHaveCount(1);

  const bytes = await page.evaluate(async () => {
    const outputs = await Promise.all([...document.querySelectorAll("[data-canopyx-host]")].map(host =>
      host.canopyx.exportAs("xlsx", { scope: "all", download: false })));
    return Array.from(new Uint8Array(await outputs[1].blob.arrayBuffer()));
  });
  expect(zipEntry(bytes, "xl/worksheets/sheet1.xml")).toContain("Atlas");
  const requests = await page.evaluate(() => window.requests);
  expect(new Set(requests.map(({ name }) => name)).size).toBe(requests.length);
  expect(requests.map(({ name }) => name)).toEqual(expect.arrayContaining([
    "ui-tabs", "ui-picker", "ui-navigation", "ui-overlays", "ui-menu", "filter-editor",
    "record-panel", "export", "office-export", "officeimo"
  ]));
  for (const request of requests) {
    const [part] = requiredParts(request.name).slice(-1);
    expect(request).toEqual({ name: part.name, version: part.version, scriptFileName: part.script, styleFileName: part.style ?? null });
  }
  expect(await page.evaluate(() => window.violations)).toEqual([]);
  expect(companionRequests).toEqual([]);
});

test("declines load companion files and failed host deliveries can be tried again", async ({ page }) => {
  const origin = "http://parts.test/", { files } = partFixture("ui-tabs");
  await page.route(origin + "**", route => {
    const name = new URL(route.request().url()).pathname.slice(1), asset = files.get(name);
    if (!name) return route.fulfill({ contentType: "text/html", body: '<!doctype html><script src="/runtime.js"></script>' + tabs.replace("data-cx-tabs", "") });
    if (name === "runtime.js") return route.fulfill({ contentType: "text/javascript", body: readAsset("canopyx-ui.js") });
    return route.fulfill(asset ?? { status: 404 });
  });
  await page.goto(origin);
  const [{ version, script }] = requiredParts("ui-tabs").slice(-1);
  const result = await page.evaluate(async ({ code, version }) => {
    const calls = [], errors = [];
    CanopyX.setPartLoader(async ({ name }) => {
      calls.push(name);
      if (name !== "ui-tabs") return false;
      const attempt = calls.filter(part => part === name).length;
      if (attempt === 3) return false;
      const script = document.createElement("script");
      script.text = attempt === 2 ? code.replace(version, "0000000000000000") : code;
      document.head.appendChild(script);
      if (attempt === 1) throw new Error("Styles could not be provided.");
      return true;
    });
    for (let i = 0; i < 3; i++) {
      try { await CanopyX.tabs("#tabs").ready; } catch (error) { errors.push(error.message); }
    }
    return { calls, errors };
  }, { code: readAsset(script), version });
  expect(result.errors).toEqual(["Styles could not be provided.", "CanopyX: UI tabs and runtime must come from the same build."]);
  expect(result.calls.filter(name => name === "ui-tabs")).toHaveLength(3);
  await expect(page.locator('link[data-canopyx-owned][data-canopyx-part="ui-tabs"]')).toHaveCount(1);
  await expect(page.getByRole("tabpanel")).toBeVisible();
});

test("a host loader can retry styling a part after its module has run", async ({ page }) => {
  const origin = "http://parts.test/", parts = requiredParts("ui-tabs");
  const { script, style } = parts.at(-1);
  const dependencies = partFixture(...parts.slice(0, -1).map(part => part.name)).payloads;
  const requests = [];
  await page.route(origin + "**", route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    if (!file) return route.fulfill({ contentType: "text/html", body: '<!doctype html><script>' + readAsset("canopyx-ui.js") + '</script>' +
      dependencies + tabs.replace("data-cx-tabs", "") });
    requests.push(file);
    if (file === script) return route.fulfill({ contentType: "text/javascript", body: readAsset(script) });
    return route.fulfill({ status: 404 });
  });
  await page.goto(origin);
  const first = await page.evaluate(({ script, css }) => {
    let attempts = 0;
    CanopyX.setPartLoader(async () => {
      await import("/" + script);
      if (++attempts === 1) throw new Error("Styles are unavailable.");
      const sheet = document.createElement("style");
      sheet.textContent = css;
      document.head.appendChild(sheet);
      return true;
    });
    return CanopyX.tabs("#tabs").ready.catch(error => error.message);
  }, { script, css: readAsset(style) });
  expect(first).toBe("Styles are unavailable.");
  await page.evaluate(() => CanopyX.tabs("#tabs").ready.then(() => {}));
  await expect(page.locator("#tabs")).toHaveCSS("display", "grid");
  expect(requests).toEqual([script]);
});

test("a fragment that registers while the loader is deciding survives a decline", async ({ page }) => {
  const origin = "http://parts.test/";
  const requests = [];
  const names = requiredParts("ui-tabs").map(part => part.name).filter(name => name !== "ui-tabs");
  await page.route(origin + "**", route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname !== "/") { requests.push(pathname); return route.fulfill({ status: 404 }); }
    return route.fulfill({ contentType: "text/html", body: '<!doctype html><script>' + readAsset("canopyx-ui.js") + '</script>' +
      partFixture(...names).payloads + tabs.replace("data-cx-tabs", "") });
  });
  await page.goto(origin);
  await page.evaluate(() => {
    CanopyX.setPartLoader(() => new Promise(resolve => { window.decline = resolve; }));
    window.tabsReady = CanopyX.tabs("#tabs").ready.then(() => true, error => error.message);
  });
  await expect.poll(() => page.evaluate(() => typeof window.decline)).toBe("function");
  const tabMarkup = partFixture("ui-tabs").payloads.replace(partFixture(...names).payloads, "");
  await page.evaluate(markup => {
    document.body.append(document.createRange().createContextualFragment(markup));
    decline(false);
  }, tabMarkup);
  expect(await page.evaluate(() => window.tabsReady)).toBe(true);
  await expect(page.locator('style[data-canopyx-owned][data-canopyx-part="ui-tabs"]')).toHaveCount(1);
  expect(requests).toEqual([]);
});

test("a rejecting host loader leaves an independently registered fragment available for retry", async ({ page }) => {
  const origin = "http://parts.test/", requests = [], parts = requiredParts("ui-tabs");
  const names = parts.filter(part => part.name !== "ui-tabs").map(part => part.name);
  const dependencies = partFixture(...names).payloads, tabsPayload = partFixture("ui-tabs").payloads.replace(dependencies, "");
  await page.route(origin + "**", route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname !== "/") { requests.push(pathname); return route.fulfill({ status: 404 }); }
    return route.fulfill({ contentType: "text/html", body: '<!doctype html><script>' + readAsset("canopyx-ui.js") + '</script>' +
      dependencies + tabs.replace("data-cx-tabs", "") });
  });
  await page.goto(origin);
  const tabsPart = parts.find(part => part.name === "ui-tabs");
  await page.evaluate(({ code, version }) => {
    CanopyX.setPartLoader(() => new Promise((resolve, reject) => {
      const script = document.createElement("script");
      Object.assign(script.dataset, { canopyxPart: "ui-tabs", cxVersion: version });
      script.text = code;
      document.head.appendChild(script);
      window.rejectPart = reject;
    }));
    window.tabsReady = CanopyX.tabs("#tabs").ready.catch(error => error.message);
  }, { code: readAsset(tabsPart.script), version: tabsPart.version });
  await expect.poll(() => page.evaluate(() => typeof window.rejectPart)).toBe("function");
  const first = await page.evaluate(async markup => {
    document.body.append(document.createRange().createContextualFragment(markup));
    rejectPart(new Error("Host delivery failed."));
    const message = await tabsReady;
    CanopyX.setPartLoader(null);
    return message;
  }, tabsPayload);
  expect(first).toBe("Host delivery failed.");
  await page.evaluate(() => CanopyX.tabs("#tabs").ready.then(() => {}));
  await expect(page.locator('style[data-canopyx-owned][data-canopyx-part="ui-tabs"]')).toHaveCount(1);
  expect(requests).toEqual([]);
});

test("the first print includes a deferred tree's rows while its toolbar assets are pending", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "view", id: "deferred", label: "Deferred tree", source: { kind: "inline" },
    columns: [{ id: "name", title: "Name", kind: "text" }], roots: [{ id: "a", label: "Available at print" }] };
  const body = '<!doctype html><script>' + readAsset("canopyx.js") + '</script><div hidden>' +
    '<div data-canopyx-host data-cx-mount="visible"><script class="cx-config" type="application/json">' + JSON.stringify(view) + '</script></div></div>';
  const origin = "http://parts.test/";
  await page.route(origin, route => route.fulfill({ contentType: "text/html", body }));
  await page.goto(origin);
  const outline = await page.evaluate(() => {
    CanopyX.setPartLoader(() => new Promise(resolve => { window.decline = resolve; }));
    dispatchEvent(new Event("beforeprint"));
    return document.querySelector(".cx-outline tbody")?.textContent ?? null;
  });
  expect(outline).toBe("Available at print");
  await expect.poll(() => page.evaluate(() => typeof window.decline)).toBe("function");
});
