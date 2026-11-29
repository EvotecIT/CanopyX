import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { viewPage, nextFrames, repo } from "./support.mjs";
import { pdfToUnicode } from "./office-file-support.mjs";

// Without pdfFonts a PDF embeds the default Archivo Regular and Bold of the pdf-fonts part, and a character they cannot draw stops
// the export with its name. Host pdfFonts replace them: every face shape (bytes, PdfFont, address, { url }, { data }) embeds the
// font and its ToUnicode map.
const api = "document.querySelector('[data-canopyx-host]').canopyx";
// The writers, the OfficeIMO core they require and the default PDF fonts, registered as a page carries them.
const office = (parts = ["officeimo", "office-export", "pdf-fonts"]) => parts.map(name => fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/canopyx-" + name + ".js"), "utf8")).join("\n");
// The opt-in Archivo Regular CanopyX ships covers every test character.
const font = fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/Fonts/Archivo-Regular.ttf"));
const towns = ["Łódź", "Zażółć gęślą jaźń", "Plzeň", "Győr"];
const definition = (extra = {}) => ({ protocol: "canopyx/2", type: "grid", id: "towns", label: "Towns", source: { kind: "inline" },
  rowHeight: 28, pageSize: 50, selection: "multiple", exportFormats: ["xlsx", "pdf"],
  columns: [{ id: "name", title: "Name", kind: "text", width: 200 }, { id: "rank", title: "Rank", kind: "number", width: 100 }],
  rows: towns.map((name, index) => ({ id: "t" + index, cells: { name, rank: index + 1 } })), ...extra });
const required = "PDF export needs a font for М (U+041C). Use the Excel workbook (.xlsx), or set pdfFonts.";

async function open(page, view, origin = "http://canopyx.test", parts) {
  await page.route("http://canopyx.test/fonts/archivo.ttf", route => route.fulfill({ contentType: "font/ttf", body: font }));
  await page.route(origin + "/office", route => route.fulfill({ contentType: "text/html", body: viewPage(view) }));
  await page.goto(origin + "/office"); await page.waitForSelector("[data-cx-ready]"); await nextFrames(page);
  await page.addScriptTag({ content: office(parts) });
}
// Replaces the page's grid with one created with these host options; "bytes" and "ArrayBuffer" stand for the test font.
const recreate = (page, faces) => page.evaluate(async ({ api, faces, font }) => {
  const host = document.querySelector("[data-canopyx-host]"), view = JSON.parse(JSON.stringify(eval(api).view));
  const bytes = new Uint8Array(font);
  const face = value => value === "bytes" ? bytes : value === "ArrayBuffer" ? bytes.slice().buffer : value;
  eval(api).destroy(); host.replaceChildren();
  const grid = CanopyX.createDataGrid(host, { view, pdfFonts: Object.fromEntries(Object.entries(faces).map(([name, value]) => [name, face(value)])) });
  await grid.ready;
}, { api, faces, font: [...font] });
const exportPdf = (page, options = {}) => page.evaluate(async ({ api, options }) => {
  try {
    const output = await eval(api).exportAs("pdf", { scope: "all", download: false, ...options });
    return { bytes: [...new Uint8Array(await output.blob.arrayBuffer())] };
  } catch (error) { return { message: error.message, cause: error.cause?.name }; }
}, { api, options });
const expectEmbedded = result => {
  expect(result.message).toBeUndefined();
  const mapped = pdfToUnicode(result.bytes);
  for (const character of new Set(towns.join(""))) expect(mapped).toContain(character);
  expect(Buffer.from(result.bytes).toString("latin1")).toContain("/FontFile2");
};

test("a PDF without pdfFonts embeds the default Archivo Regular and Bold", async ({ page }) => {
  await open(page, definition());
  const result = await exportPdf(page);
  expectEmbedded(result);
  // The bold heading uses the default bold face.
  expect(Buffer.from(result.bytes).toString("latin1").match(/\/FontFile2/g)).toHaveLength(2);
});

test("a hosted PDF retries when the default font script is missing or from another build", async ({ page }) => {
  const script = office(["pdf-fonts"]);
  const stale = script.replace(/version:"[a-f0-9]{16}"/, 'version:"0000000000000000"');
  let requests = 0;
  await page.route("**/canopyx-pdf-fonts.js", route => {
    ++requests;
    if (requests === 1) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: "text/javascript", body: requests === 2 ? stale : script });
  });
  await open(page, definition(), undefined, ["officeimo", "office-export"]);
  expect(await page.evaluate(async api => (await eval(api).exportAs("xlsx", { scope: "all", download: false })).blob.size > 0, api)).toBe(true);
  expect(requests).toBe(0);
  expect((await exportPdf(page)).message).toBe("CanopyX: default PDF fonts script unavailable.");
  expect((await exportPdf(page)).message).toBe("CanopyX: default PDF fonts and runtime must come from the same build.");
  expectEmbedded(await exportPdf(page));
  expect(requests).toBe(3);
});

test("a character the default fonts cannot draw names the character and points to pdfFonts", async ({ page }) => {
  const view = definition();
  view.rows.push({ id: "ru", cells: { name: "Москва", rank: 5 } });
  await open(page, view);
  expect(await exportPdf(page)).toEqual({ message: required, cause: "NotSupportedError" });
  // The workbook needs no font.
  expect(await page.evaluate(async api => (await eval(api).exportAs("xlsx", { scope: "all", download: false })).blob.size > 0, api)).toBe(true);
});

test("a character the host's own font cannot draw names the character too", async ({ page }) => {
  const view = definition({ pdfFonts: { regular: { data: font.toString("base64") } } });
  view.rows.push({ id: "ru", cells: { name: "Москва", rank: 5 } });
  await open(page, view);
  expect(await exportPdf(page)).toEqual({ message: required, cause: "NotSupportedError" });
});

test("a host face can be a function that loads the font on the first PDF export, and retries after a failure", async ({ page }) => {
  await open(page, definition());
  await page.evaluate(async ({ api, font }) => {
    const host = document.querySelector("[data-canopyx-host]"), view = structuredClone(eval(api).view);
    window.fontCalls = [];
    const regular = async ({ signal }) => {
      window.fontCalls.push(signal instanceof AbortSignal);
      if (window.fontCalls.length === 1) throw new Error("font offline");
      return new Uint8Array(font).buffer;
    };
    eval(api).destroy(); host.replaceChildren();
    await CanopyX.createDataGrid(host, { view, pdfFonts: { regular } }).ready;
  }, { api, font: [...font] });
  expect(await page.evaluate(() => window.fontCalls)).toEqual([]);
  expect((await exportPdf(page)).message).toBe("CanopyX: the PDF font pdfFonts.regular could not be loaded: font offline");
  expectEmbedded(await exportPdf(page));
  expectEmbedded(await exportPdf(page));
  expect(await page.evaluate(() => window.fontCalls)).toEqual([true, true]);
});

test("cancelling a PDF frees a shared async font even if its loader stays pending", async ({ page }) => {
  await open(page, definition());
  await page.evaluate(async ({ api, font }) => {
    const host = document.querySelector("[data-canopyx-host]"), view = structuredClone(eval(api).view);
    window.fontCalls = 0;
    const regular = ({ signal }) => {
      if (++window.fontCalls !== 1) return new Uint8Array(font);
      window.firstFontSignal = signal;
      return new Promise(resolve => { window.finishFirstFont = () => resolve(new Uint8Array()); });
    };
    eval(api).destroy(); host.replaceChildren();
    const grid = CanopyX.createDataGrid(host, { view, pdfFonts: { regular } });
    await grid.ready;
    window.cancelFirstPdf = new AbortController();
    window.firstPdf = grid.exportAs("pdf", { scope: "all", download: false, signal: window.cancelFirstPdf.signal })
      .then(() => "exported", error => error.name);
  }, { api, font: [...font] });
  await page.waitForFunction(() => window.fontCalls === 1);
  const second = exportPdf(page, { timeoutMs: 3000 });
  await nextFrames(page);
  expect(await page.evaluate(() => window.fontCalls)).toBe(1);
  await page.evaluate(() => window.cancelFirstPdf.abort());
  expect(await page.evaluate(() => window.firstPdf)).toBe("AbortError");
  expect(await page.evaluate(() => window.firstFontSignal.aborted)).toBe(true);
  expectEmbedded(await second);
  await page.evaluate(() => window.finishFirstFont());
  await nextFrames(page);
  expectEmbedded(await exportPdf(page));
  expect(await page.evaluate(() => window.fontCalls)).toBe(2);
});

test("a view's own pdfFonts replace the default faces, which never load", async ({ page }) => {
  const requests = [];
  page.on("request", request => { if (request.url().includes("pdf-fonts")) requests.push(request.url()); });
  await open(page, definition({ pdfFonts: { regular: { data: font.toString("base64") } } }), undefined, ["officeimo", "office-export"]);
  const result = await exportPdf(page);
  expectEmbedded(result);
  expect(Buffer.from(result.bytes).toString("latin1").match(/\/FontFile2/g)).toHaveLength(1);
  expect(requests).toEqual([]);
});

test("the shipped Archivo Regular and Bold embed Central European text in body and heading faces", async ({ page }) => {
  const face = name => ({ data: fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/Fonts/Archivo-" + name + ".ttf")).toString("base64") });
  const romanian = "Șiret, Târgu Mureș";
  const view = definition({ pdfFonts: { regular: face("Regular"), bold: face("Bold") } });
  view.rows.push({ id: "ro", cells: { name: romanian, rank: 5 } });
  await open(page, view);
  const result = await exportPdf(page);
  expect(result.message).toBeUndefined();
  const mapped = pdfToUnicode(result.bytes);
  for (const character of new Set(towns.join("") + romanian)) expect(mapped).toContain(character);
  // The bold heading uses its own embedded face rather than an emboldened regular one.
  expect(Buffer.from(result.bytes).toString("latin1").match(/\/FontFile2/g)).toHaveLength(2);
});

test("the view's pdfFonts embed an inline { data } face", async ({ page }) => {
  await open(page, definition({ pdfFonts: { regular: { data: font.toString("base64") } } }));
  expectEmbedded(await exportPdf(page));
});

test("the view's pdfFonts fetch a { url } face once and reuse it", async ({ page }) => {
  let fetches = 0;
  await open(page, definition({ pdfFonts: { regular: { url: "http://canopyx.test/fonts/archivo.ttf" } } }));
  page.on("request", request => { if (request.url().endsWith("/archivo.ttf")) fetches++; });
  expectEmbedded(await exportPdf(page));
  expectEmbedded(await exportPdf(page));
  expect(fetches).toBe(1);
});

test("a font address follows the current document base", async ({ page }) => {
  let nextBaseRequests = 0;
  await page.route("http://canopyx.test/other/fonts/archivo.ttf", route => {
    nextBaseRequests++;
    return route.fulfill({ contentType: "font/ttf", body: font });
  });
  await open(page, definition({ pdfFonts: { regular: { url: "fonts/archivo.ttf" } } }));
  expectEmbedded(await exportPdf(page));
  await page.evaluate(() => history.pushState(null, "", "/other/office"));
  expectEmbedded(await exportPdf(page));
  expect(nextBaseRequests).toBe(1);
});

test("a timed-out PDF does not fail another export waiting for the same font", async ({ page }) => {
  let release, arrived, requests = 0;
  const held = new Promise(resolve => { release = resolve; });
  const firstRequest = new Promise(resolve => { arrived = resolve; });
  await page.route("http://canopyx.test/fonts/slow.ttf", async route => {
    if (++requests === 1) {
      arrived();
      await held;
      return route.abort().catch(() => {});
    }
    await route.fulfill({ contentType: "font/ttf", body: font });
  });
  await open(page, definition({ pdfFonts: { regular: { url: "fonts/slow.ttf" } } }));
  try {
    await page.evaluate(api => {
      window.fontTimeout = new AbortController();
      window.firstPdf = eval(api).exportAs("pdf", { scope: "all", download: false, signal: window.fontTimeout.signal })
        .then(() => "exported", error => error.message);
    }, api);
    await firstRequest;
    const second = exportPdf(page);
    await nextFrames(page);
    await page.evaluate(() => {
      history.pushState(null, "", "/other/office");
      window.fontTimeout.abort(new DOMException("Caller timed out.", "TimeoutError"));
    });
    expect(await page.evaluate(() => window.firstPdf)).toBe("CanopyX: export timed out.");
    expectEmbedded(await second);
    expect(requests).toBe(2);
  } finally {
    release();
  }
});

test("a URL font over 16 MiB fails before its response ends", async ({ page }) => {
  const server = createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "font/ttf" });
    response.write(Buffer.alloc(17 * 1024 * 1024));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + server.address().port;
    await open(page, definition({ pdfFonts: { regular: { url: "/font.ttf" } } }), origin);
    const message = await page.evaluate(async api => {
      try { await eval(api).exportAs("pdf", { scope: "all", download: false, timeoutMs: 10000 }); }
      catch (error) { return error.message; }
    }, api);
    expect(message).toContain("A PDF font face must not exceed 16 MiB.");
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

for (const regular of ["bytes", "ArrayBuffer", "http://canopyx.test/fonts/archivo.ttf"]) test(`host pdfFonts accept ${regular.startsWith("http") ? "an address" : regular}`, async ({ page }) => {
  await open(page, definition({ pdfFonts: { regular: { url: "http://canopyx.test/missing.ttf" } } }));
  await recreate(page, { regular, bold: regular });
  expectEmbedded(await exportPdf(page));
});

for (const wrapped of [false, true]) test(`host pdfFonts accept ${wrapped ? "an object with toBytes()" : "a prepared OfficeIMO PdfFont"}`, async ({ page }) => {
  await open(page, definition());
  await page.evaluate(async ({ api, font, wrapped }) => {
    const host = document.querySelector("[data-canopyx-host]"), view = JSON.parse(JSON.stringify(eval(api).view));
    // OfficeIMO is defined once the Office export part has loaded, here by a workbook export.
    await eval(api).exportAs("xlsx", { scope: "all", download: false });
    eval(api).destroy(); host.replaceChildren();
    const bytes = new Uint8Array(font);
    const regular = wrapped ? { toBytes: () => bytes } : await OfficeIMO.PdfFont.create(bytes);
    await CanopyX.createDataGrid(host, { view, pdfFonts: { regular } }).ready;
  }, { api, font: [...font], wrapped });
  expectEmbedded(await exportPdf(page));
});

for (const wrapped of [false, true]) test(`a changed ${wrapped ? "font provider" : "byte buffer"} refreshes the embedded PDF face`, async ({ page }) => {
  const bold = fs.readFileSync(path.join(repo, "CanopyX.Html/Assets/Fonts/Archivo-Bold.ttf"));
  await open(page, definition());
  await page.evaluate(async ({ api, regular, bold, wrapped }) => {
    const host = document.querySelector("[data-canopyx-host]"), view = structuredClone(eval(api).view);
    const bytes = new Uint8Array(regular);
    let current = bytes;
    window.changeFont = () => {
      if (wrapped) current = new Uint8Array(bold);
      else { bytes.fill(0); bytes.set(bold); }
    };
    eval(api).destroy(); host.replaceChildren();
    await CanopyX.createDataGrid(host, { view, pdfFonts: { regular: wrapped ? { toBytes: () => current } : bytes } }).ready;
  }, { api, regular: [...font], bold: [...bold], wrapped });
  const bounds = result => {
    expectEmbedded(result);
    return Buffer.from(result.bytes).toString("latin1").match(/\/FontBBox \[([^\]]+)\]/)?.[1];
  };
  expect(bounds(await exportPdf(page))).toBe("-233 -394 1322 1083");
  await page.evaluate(() => window.changeFont());
  expect(bounds(await exportPdf(page))).toBe("-236 -406 1346 1095");
});

test("a PDF font that cannot load rejects the export, and the next export tries again", async ({ page }) => {
  let fail = true;
  await page.route("http://canopyx.test/fonts/flaky.ttf", route => fail ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "font/ttf", body: font }));
  await open(page, definition({ pdfFonts: { regular: "http://canopyx.test/fonts/flaky.ttf" } }));
  expect((await exportPdf(page)).message).toBe("CanopyX: the PDF font pdfFonts.regular could not be loaded from http://canopyx.test/fonts/flaky.ttf: HTTP 404");
  fail = false;
  expectEmbedded(await exportPdf(page));
  await recreate(page, { regular: "bytes", italic: "bytes" });
  expect((await exportPdf(page)).message).toBe("CanopyX: pdfFonts needs a regular face and accepts regular and bold.");
  await recreate(page, { regular: { url: "a.ttf", data: "AAEAAA==" } });
  expect((await exportPdf(page)).message).toBe("CanopyX: pdfFonts.regular must be a PdfFont, TrueType bytes, an address, { url }, { data } or a function that returns bytes.");
});

test("a failed face releases the other face for the next export", async ({ page }) => {
  let release, arrived, boldRequests = 0, regularRequests = 0;
  const held = new Promise(resolve => { release = resolve; });
  const firstBold = new Promise(resolve => { arrived = resolve; });
  await page.route("http://canopyx.test/fonts/bold.ttf", async route => {
    if (++boldRequests === 1) {
      arrived();
      await held;
      return route.abort().catch(() => {});
    }
    await route.fulfill({ contentType: "font/ttf", body: font });
  });
  await page.route("http://canopyx.test/fonts/regular.ttf", async route => {
    if (++regularRequests === 1) {
      await firstBold;
      return route.fulfill({ status: 404, body: "" });
    }
    await route.fulfill({ contentType: "font/ttf", body: font });
  });
  const pdfFonts = { regular: "/fonts/regular.ttf", bold: "/fonts/bold.ttf" };
  await open(page, definition({ pdfFonts }));
  try {
    expect((await exportPdf(page)).message).toContain("HTTP 404");
    expectEmbedded(await exportPdf(page));
    expect(boldRequests).toBe(2);
  } finally {
    release();
  }
});

test("a tree embeds the default fonts or its own pdfFonts, and names a character neither can draw", async ({ page }) => {
  const tree = (extra = {}) => ({ protocol: "canopyx/2", type: "view", id: "regions", label: "Regions", source: { kind: "inline" }, exportFormats: ["xlsx", "pdf"],
    columns: [{ id: "name", title: "Name", kind: "text" }, { id: "rank", title: "Rank", kind: "number" }],
    roots: [{ id: "pl", label: "Poland", cells: { rank: 1 }, children: towns.map((label, index) => ({ id: "t" + index, label, cells: { rank: index + 2 } })) }], ...extra });
  const exportTree = () => page.evaluate(async api => {
    const grid = eval(api); await grid.ready;
    try { return { bytes: [...new Uint8Array(await (await grid.exportAs("pdf", { scope: "all", download: false })).blob.arrayBuffer())] }; }
    catch (error) { return { message: error.message }; }
  }, api);
  await open(page, tree());
  expectEmbedded(await exportTree());
  const russian = tree();
  russian.roots.push({ id: "ru", label: "Москва", cells: { rank: 9 } });
  await open(page, russian);
  expect(await exportTree()).toEqual({ message: required });
  await open(page, tree({ pdfFonts: { regular: { data: font.toString("base64") } } }));
  expectEmbedded(await exportTree());
});
