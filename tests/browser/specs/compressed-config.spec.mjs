import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { exampleUrl, nextFrames } from "./support.mjs";

const configPage = () => exampleUrl("compressed-config.html");
const propagation = "#share-propagation";
const matrix = "#bench-18";

async function watchConfig(page) {
  await page.addInitScript(() => {
    window.decoded = [];
    window.mountErrors = [];
    window.violations = [];
    const decode = window.atob;
    window.atob = text => {
      for (const script of document.querySelectorAll("script.cx-config[data-cx-encoding]")) {
        if (script.textContent === text) window.decoded.push(script.parentElement.id);
      }
      return decode(text);
    };
    Object.defineProperty(window, "DecompressionStream", { value: undefined });
    addEventListener("securitypolicyviolation", event => violations.push(event.violatedDirective));
    document.addEventListener("canopyx:error", event => mountErrors.push([event.target.id, event.detail.error.message]));
  });
}

test("compressed configurations mount on demand in a strict offline document", async ({ page }) => {
  await watchConfig(page);
  const requests = [];
  page.on("request", request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  await page.goto(configPage());
  const grid = page.locator("#config-grid");
  await expect(grid.getByText("Raport łódzki & <verify> — 🔍 0", { exact: true })).toBeVisible();
  await expect(grid).toHaveAttribute("data-cx-theme", "dark");
  expect(await page.evaluate(() => decoded)).toEqual(["config-grid"]);

  await page.locator("#config-folders summary").press("Enter");
  const tree = page.locator("#config-tree");
  await expect(tree.getByText("Shared folder 0", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => decoded)).toEqual(["config-grid", "config-tree"]);

  const printed = await page.evaluate(selector => {
    dispatchEvent(new Event("beforeprint"));
    return document.querySelector(selector).canopyx?.view.id;
  }, matrix);
  expect(printed).toBe("bench-18");
  await page.locator(matrix).evaluate(host => host.canopyx.ready);
  await expect(page.locator(matrix).getByText("Entity 001", { exact: true }).first()).toHaveCount(1);
  expect(await page.evaluate(() => decoded)).toEqual(["config-grid", "config-tree", "bench-18"]);

  const result = await page.locator(propagation).evaluate(async host => {
    const [api] = CanopyX.mount(host);
    await api.ready;
    const fromScript = CanopyX.readConfig(host.querySelector("script.cx-config"));
    return [fromScript.id, api.view.witnesses.length, fromScript.witnesses.at(-1).note];
  });
  expect(result).toEqual(["share-propagation", 66, "No observation has arrived."]);
  await expect(page.locator(propagation).getByText("FS01", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => [mountErrors, violations])).toEqual([[], []]);
  expect(requests).toEqual([]);
});

test("mount errors reject unsupported, oversized and corrupted configuration at the requested lifecycle", async ({ page }) => {
  await watchConfig(page);
  const original = fs.readFileSync(new URL(configPage()), "utf8");
  const change = (html, id, edit) => html.replace(new RegExp(`( id="${id}"[^>]*>)(<script [^>]*class="cx-config"[^>]*>[^<]*</script>)`),
    (_, prefix, script) => prefix + edit(script));
  let body = change(original, "config-grid", script => script.replace('data-cx-encoding="lz4-base64"', 'data-cx-encoding="unsupported"'));
  body = change(body, "config-tree", script => script.replace(/data-cx-bytes="\d+"/, 'data-cx-bytes="268435457"'));
  body = change(body, "bench-18", script => script.replace(/>[A-Za-z0-9+/]+=*<\/script>$/, '>AAAA</script>'));
  body = change(body, "share-propagation", script => script.replace(/(data-cx-checksum=")([0-9a-f])/, (_, attr, digit) => attr + (digit === "0" ? "1" : "0")));
  await page.route("http://canopyx.test/compressed", route => route.fulfill({ contentType: "text/html", body }));
  await page.goto("http://canopyx.test/compressed");

  const error = (id, message) => [id, "CanopyX: " + message + "."];
  const unsupported = error("config-grid", "unsupported view configuration encoding");
  const corrupt = id => error(id, "invalid compressed view configuration");
  await expect(page.locator("#config-grid").getByRole("alert")).toContainText(unsupported[1]);
  await nextFrames(page);
  expect(await page.evaluate(() => mountErrors)).toEqual([unsupported]);
  expect(await page.evaluate(() => decoded)).toEqual([]);

  await page.locator("#config-folders summary").press("Enter");
  await expect(page.locator("#config-tree").getByRole("alert")).toContainText(corrupt("config-tree")[1]);
  expect(await page.evaluate(() => decoded)).toEqual([]);

  const printError = await page.locator(matrix).evaluate(host => {
    dispatchEvent(new Event("beforeprint"));
    return host.getAttribute("data-cx-error");
  });
  expect(printError).toBe(corrupt("bench-18")[1]);
  await expect(page.locator(matrix).getByRole("alert", { includeHidden: true })).toHaveCount(1);
  expect(await page.locator(propagation).evaluate(host => CanopyX.mount(host).length)).toBe(0);
  await expect(page.locator(propagation).getByRole("alert")).toContainText(corrupt("share-propagation")[1]);
  expect(await page.evaluate(() => mountErrors)).toEqual([unsupported, corrupt("config-tree"), corrupt("bench-18"), corrupt("share-propagation")]);
  await expect(page.locator("[data-cx-ready]")).toHaveCount(0);
});

test("configurations larger than 64 MiB decode", async ({ page }) => {
  await page.goto(configPage());
  const length = await page.evaluate(() => {
    // ["aaa…a"] as one LZ4 block: three literals, one long match of the last byte, then the last twelve bytes as literals.
    const size = 64 * 1024 * 1024 + 16, tail = new TextEncoder().encode("aaaaaaaaaa\"]");
    const match = size - 3 - tail.length, block = [0x3f, 0x5b, 0x22, 0x61, 1, 0];
    for (let rest = match - 4 - 15; ; rest -= 255) { block.push(Math.min(rest, 255)); if (rest < 255) break; }
    block.push(tail.length << 4, ...tail);
    let hash = 2166136261;
    const add = byte => { hash = Math.imul(hash ^ byte, 16777619); };
    for (const byte of [0x5b, 0x22]) add(byte);
    for (let index = 0; index < size - 4; index++) add(0x61);
    for (const byte of [0x22, 0x5d]) add(byte);
    let binary = "";
    for (let index = 0; index < block.length; index += 8192) binary += String.fromCharCode(...block.slice(index, index + 8192));
    // The page enforces Trusted Types, so the script is given as the reader sees one rather than built in the document.
    const attributes = { "data-cx-encoding": "lz4-base64", "data-cx-bytes": String(size), "data-cx-checksum": (hash >>> 0).toString(16).padStart(8, "0") };
    const script = { type: "application/octet-stream", textContent: btoa(binary), getAttribute: name => attributes[name] ?? null };
    return CanopyX.readConfig(script)[0].length;
  });
  expect(length).toBe(64 * 1024 * 1024 + 12);
});

test("the standalone flow entry decodes a deferred flow synchronously for printing", async ({ page }) => {
  await watchConfig(page);
  await page.goto(exampleUrl("compressed-config-flow.html"));
  await nextFrames(page);
  expect(await page.evaluate(() => decoded)).toEqual([]);
  const flow = page.locator("#config-flow");
  const mounted = await flow.evaluate(host => {
    dispatchEvent(new Event("beforeprint"));
    return typeof host.canopyx?.ready.then === "function";
  });
  expect(mounted).toBe(true);
  await flow.evaluate(async host => { await host.canopyx.ready; host.closest("main").hidden = false; });
  await expect(flow.getByRole("textbox", { name: "Server name" })).toBeVisible();
  expect(await page.evaluate(() => [decoded, mountErrors, violations])).toEqual([["config-flow"], [], []]);
});

for (const [file, sourceId] of [["compressed-config.html", "config-grid"], ["compressed-config-flow.html", "config-flow"]]) {
  test(`a reentrant mount reports each invalid configuration once in ${file}`, async ({ page }) => {
    await page.goto(exampleUrl(file));
    const result = await page.evaluate(id => {
      const script = document.querySelector("#" + id + " > script.cx-config");
      const region = document.createElement("section");
      document.body.append(region);
      for (const id of ["invalid-first", "invalid-next"]) {
        const host = document.createElement("div");
        host.id = id;
        host.setAttribute("data-canopyx-host", "");
        const config = script.cloneNode(true);
        config.setAttribute("data-cx-encoding", "unsupported");
        host.append(config);
        region.append(host);
      }
      const failures = [];
      region.addEventListener("canopyx:error", event => {
        failures.push(event.target.id);
        if (failures.length === 1) CanopyX.mount(region);
      });
      CanopyX.mount(region);
      return { failures, alerts: region.querySelectorAll('[role="alert"]').length };
    }, sourceId);
    expect(result).toEqual({ failures: ["invalid-first", "invalid-next"], alerts: 2 });
  });
}

test("a compressed tree prints its outline the first time it mounts", async ({ page }) => {
  await page.goto(configPage());
  const tree = page.locator("#config-tree");
  await expect(tree).not.toHaveAttribute("data-canopyx-mounted", "true");
  const rows = await tree.evaluate(host => {
    host.closest("details").open = true;
    dispatchEvent(new Event("beforeprint"));
    return [...host.querySelectorAll(".cx-outline-table tbody tr")].map(row => row.textContent.trim());
  });
  expect(rows).toHaveLength(100);
  expect(rows[0]).toBe("Shared folder 0");
  expect(rows[99]).toBe("Shared folder 99");
});
