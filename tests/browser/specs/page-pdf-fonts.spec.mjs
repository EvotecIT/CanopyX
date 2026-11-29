import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { expectClean, open as openCsp, serve, SELF, POLICIES } from "./csp-support.mjs";
import { pdfToUnicode } from "./office-file-support.mjs";
import { repo, viewPage } from "./support.mjs";

const assets = path.join(repo, "CanopyX.Html", "Assets");
const regular = fs.readFileSync(path.join(assets, "Fonts", "Archivo-Regular.ttf"));
const bold = fs.readFileSync(path.join(assets, "Fonts", "Archivo-Bold.ttf"));
const bounds = { regular: "-233 -394 1322 1083", bold: "-236 -406 1346 1095" };
const columns = [{ id: "name", title: "Town", kind: "text" }];
const rows = [{ id: "town", cells: { name: "Łódź" } }];
const base = { protocol: "canopyx/2", label: "Towns", rowHeight: 28, pageSize: 50, selection: "none",
  source: { kind: "inline" }, exportFormats: ["xlsx", "pdf"], columns };
const grid = (id, extra) => ({ ...base, id, type: "grid", rows, ...extra });
const tree = { ...base, id: "town-tree", type: "view", roots: [{ id: "town", label: "Łódź" }] };

async function serveRuntime(page, body) {
  await page.route("http://canopyx.test/**", route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === "") return route.fulfill({ contentType: "text/html", body });
    const asset = path.join(assets, name.startsWith("Fonts/") ? "Fonts" : "", path.basename(name));
    if (!fs.existsSync(asset)) return route.fulfill({ status: 404 });
    return route.fulfill({ path: asset, contentType: name.endsWith(".css") ? "text/css" : name.endsWith(".ttf") ? "font/ttf" : "text/javascript" });
  });
}

const exportBytes = (host, format = "pdf") => host.evaluate(async (element, format) => {
  const api = element.canopyx;
  await api.ready;
  const { blob } = await api.exportAs(format, { scope: "all", download: false });
  return [...new Uint8Array(await blob.arrayBuffer())];
}, format);

function expectFace(bytes, ...faces) {
  const pdf = Buffer.from(bytes).toString("latin1");
  expect(pdf.match(/\/FontFile2/g)).toHaveLength(faces.length);
  expect([...pdf.matchAll(/\/FontBBox \[([^\]]+)\]/g)].map(match => match[1]).sort()).toEqual(faces.map(face => bounds[face]).sort());
}

test("a page font survives a tree-to-grid takeover and keeps its prepared face across fragments", async ({ page }) => {
  const requests = [];
  page.on("request", request => { if (request.url().includes("pdf-fonts")) requests.push(request.url()); });
  await serveRuntime(page, viewPage(tree).replace('<div class="cx-host"', '<div id="town-tree" class="cx-host"'));
  await page.goto("http://canopyx.test/");
  const first = page.locator("#town-tree");
  await expect(first).toHaveAttribute("data-cx-ready", "true");
  await page.evaluate(bytes => {
    window.fontCalls = 0;
    CanopyX.setPdfFonts({ regular: async ({ signal }) => {
      signal.throwIfAborted();
      window.fontCalls++;
      return new Uint8Array(bytes).buffer;
    } });
  }, [...bold]);

  expect(Buffer.from(await exportBytes(first, "xlsx")).subarray(0, 2).toString()).toBe("PK");
  expect(await page.evaluate(() => window.fontCalls)).toBe(0);
  expectFace(await exportBytes(first), "bold");

  await page.addScriptTag({ url: "http://canopyx.test/canopyx-grid.js" });
  await page.evaluate(views => {
    for (const view of views) {
      const host = document.createElement("div"), config = document.createElement("script");
      host.id = view.id;
      host.setAttribute("data-canopyx-host", "");
      config.className = "cx-config";
      config.type = "application/json";
      config.textContent = JSON.stringify(view);
      host.append(config);
      document.body.append(host);
      CanopyX.mount(host);
    }
  }, [grid("town-grid"), grid("own-fonts", { pdfFonts: { regular: { data: regular.toString("base64") } } })]);
  const second = page.locator("#town-grid");
  expectFace(await exportBytes(second), "bold");
  expect(await page.evaluate(() => window.fontCalls)).toBe(1);
  expectFace(await exportBytes(page.locator("#own-fonts")), "regular");

  const own = page.locator("#own-fonts");
  await own.evaluate(async (host, bytes) => {
    const view = host.canopyx.view;
    host.canopyx.destroy();
    await CanopyX.createDataGrid(host, { view, pdfFonts: { regular: new Uint8Array(bytes) } }).ready;
  }, [...bold]);
  expectFace(await exportBytes(own), "bold");
  const inFlight = await second.evaluate(async host => {
    const face = { url: "Fonts/Archivo-Bold.ttf" };
    CanopyX.setPdfFonts({ regular: face });
    const exporting = host.canopyx.exportAs("pdf", { scope: "all", download: false });
    face.url = "Fonts/Archivo-Regular.ttf";
    CanopyX.setPdfFonts({ regular: face });
    const { blob } = await exporting;
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  expectFace(inFlight, "bold");
  expectFace(await exportBytes(first), "regular");
  expectFace(await exportBytes(second), "regular");
  expect(requests).toEqual([]);

  await page.evaluate(() => CanopyX.setPdfFonts(null));
  expectFace(await exportBytes(second), "regular", "bold");
  expect(requests).toEqual(["http://canopyx.test/canopyx-pdf-fonts.js"]);
});

test("a view-local PDF plugin runs without reading the built-in writer's fonts", async ({ page }) => {
  await serveRuntime(page, viewPage(tree));
  await page.goto("http://canopyx.test/");
  const result = await page.evaluate(async view => {
    const host = document.createElement("div");
    document.body.append(host);
    let fontReads = 0;
    Object.defineProperty(view, "pdfFonts", { get() {
      fontReads++;
      return { regular: { url: "Fonts/Archivo-Regular.ttf" } };
    } });
    const api = CanopyX.createTreeGrid(host, { view, plugins: [{ name: "custom-document", exportFormats: [{
      id: "pdf", label: "Host PDF", extension: "pdf", write: () => new Blob(["Report from the host"])
    }] }] });
    await api.ready;
    const before = fontReads;
    const { blob } = await api.exportAs("pdf", { scope: "all", download: false });
    return { text: await blob.text(), fontReads: fontReads - before };
  }, { ...tree, id: "custom" });
  expect(result).toEqual({ text: "Report from the host", fontReads: 0 });
});

test("a record collection's PDF uses page fonts and reports a missing glyph through the grid label", async ({ page }) => {
  const collection = { columns, rows };
  const view = grid("directory", {
    record: { fields: [{ id: "nearby", title: "Nearby towns" }], sections: [{ id: "places", label: "Places", fields: ["nearby"] }] },
    rows: [{ id: "first", cells: { name: "Poland" }, fields: { nearby: { records: collection } } },
      { id: "second", cells: { name: "Russia" }, fields: { nearby: { records: { ...collection, rows: [{ id: "moscow", cells: { name: "Москва" } }] } } } }]
  });
  await serveRuntime(page, viewPage(view).replace("</head>", `<script>
    CanopyX.use({ name: "collection-pdf", init({ element, view }) {
      if (element.classList.contains("cx-record-nested")) view.exportFormats = ["pdf"];
    } });
    CanopyX.setPdfFonts({ regular: { data: "${regular.toString("base64")}" } });
    </script></head>`));
  const defaults = [];
  page.on("request", request => { if (request.url().includes("pdf-fonts")) defaults.push(request.url()); });
  await page.goto("http://canopyx.test/");
  const outer = page.locator("[data-canopyx-host]");
  const collectionHost = page.locator("dialog .cx-record-nested");
  await outer.evaluate(element => element.canopyx.openRecord("first"));
  await expect(collectionHost.getByText("Łódź", { exact: true })).toBeVisible();
  expectFace(await exportBytes(collectionHost), "regular");
  await page.keyboard.press("Escape");
  await outer.evaluate(element => element.canopyx.openRecord("second"));
  await expect(collectionHost.getByText("Москва", { exact: true })).toBeVisible();
  await expect(exportBytes(collectionHost)).rejects.toThrow("PDF export needs a font for М (U+041C). Use the Excel workbook (.xlsx), or set pdfFonts.");
  expect(defaults).toEqual([]);
});

for (const external of [false, true]) test(`a C# ${external ? "hosted" : "single-file"} page supplies the detail grid's PDF font under strict CSP`, async ({ page }) => {
  const requests = [];
  page.on("request", request => { if (/canopyx-pdf-fonts|pdf-export-regular\.ttf/.test(request.url())) requests.push(new URL(request.url()).pathname); });
  const report = await serve(page, external ? SELF : POLICIES["nonce only"], { nonceInMarkup: !external });
  await openCsp(page, external ? "self/page-pdf-fonts.html" : "page-pdf-fonts.html");
  await expect(page.locator("script[data-canopyx-part=pdf-fonts]")).toHaveCount(0);
  await page.getByRole("button", { name: "Show details", exact: true }).click();
  const child = page.locator(".cx-detail-view");
  await expect(child.getByText("Łódź", { exact: true })).toBeVisible();
  expect(requests).toEqual([]);
  // A fragment refresh can remove the declaration before the first export.
  await page.locator("script[data-cx-pdf-fonts]").evaluate(element => element.remove());
  const offline = [];
  if (!external) await page.route(/^https?:/, route => {
    offline.push(route.request().url());
    return route.abort("internetdisconnected");
  });
  const bytes = await exportBytes(child);
  expect(offline).toEqual([]);
  expectFace(bytes, "regular");
  for (const char of "Łódź") expect(pdfToUnicode(bytes)).toContain(char);
  expect(requests).toEqual(external ? ["/csp/self/pdf-export-regular.ttf"] : []);
  await expectClean(page, report);
});
