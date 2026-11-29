import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { exampleUrl, nextFrames } from "./support.mjs";

test("a compressed change list mounts only when opened and prints closed details offline under CSP", async ({ page }) => {
  const requests = [];
  page.on("request", request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  await page.addInitScript(() => {
    window.violations = [];
    addEventListener("securitypolicyviolation", event => violations.push(event.violatedDirective));
    Object.defineProperty(window, "DecompressionStream", { value: undefined });
  });
  await page.goto(exampleUrl("changes-report.html"));
  const drawer = page.locator("#change-drawer");
  const host = drawer.locator("[data-canopyx-host]");
  await nextFrames(page);
  await expect(host).not.toHaveAttribute("data-canopyx-mounted", "true");
  const config = await host.locator(".cx-config").textContent();
  expect(JSON.parse(config).encoding).toBe("lz4-base64");

  await drawer.getByText("Review changes", { exact: true }).press("Enter");
  await expect(host).toHaveAttribute("data-cx-ready", "");
  expect(await host.evaluate(element => element.canopyx.view.items.length)).toBe(7);

  const settings = host.getByRole("button", { name: "Details of settings.ini" });
  await settings.press("Enter");
  await expect(settings).toBeFocused();
  await expect(settings).toHaveAttribute("aria-expanded", "true");
  await expect(host.locator(".cx-chg-diff")).toContainText("preview");
  await settings.press("Enter");
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await expect(host.locator(".cx-chg-diff")).toHaveCount(0);

  // Print expands details without changing the saved screen state.
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await expect(host.getByRole("row", { name: /Review Zażółć & <verify> — 🔍/ })).toBeVisible();
  await expect(host.locator('[data-cx-item="settings"] .cx-diff-print')).toContainText("channel=preview");
  expect(await host.evaluate(element => element.canopyx.getState().open)).toEqual([]);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(settings).toHaveAttribute("aria-expanded", "false");
  await expect(host.locator(".cx-chg-diff")).toHaveCount(0);
  expect(await page.evaluate(() => violations)).toEqual([]);
  expect(requests).toEqual([]);
});

for (const suffix of ["", "-dark"]) test(`class-based static diffs keep the inline print appearance in ${suffix ? "dark" : "light"}`, async ({ page }) => {
  const renderedDiff = async selector => page.locator(selector).filter({ has: page.locator(":scope > caption", { hasText: /^map-drives\.ps1$/ }) }).first().evaluate(table => {
    const keys = ["backgroundColor", "color", "fontFamily", "fontSize", "padding", "printColorAdjust", "textDecorationLine", "whiteSpace"];
    return [...table.querySelectorAll("caption,th,td,span,del,ins")].concat(table).map(element => {
      const style = getComputedStyle(element);
      return [element.localName, element.textContent, ...keys.map(key => style[key])];
    });
  });
  await page.emulateMedia({ media: "print" });
  await page.goto(exampleUrl(`changes-static${suffix}.html`));
  const inline = await renderedDiff("table");
  expect(inline.some(([tag]) => tag === "ins")).toBe(true);
  await page.goto(exampleUrl(`changes-report${suffix}.html`));
  const report = page.getByRole("region", { name: "Printable change report" });
  await expect(report.locator("[style]")).toHaveCount(0);
  expect(await page.locator("style").evaluateAll(styles => styles.filter(style => style.textContent.startsWith(".cx-sc0{")).map(style => style.nonce))).toEqual(["changeReport"]);
  expect(await renderedDiff("section table")).toEqual(inline);
});

test("an invalid compact length produces a mount alert without a change list", async ({ page }) => {
  const html = fs.readFileSync(fileURLToPath(exampleUrl("changes-report.html")), "utf8");
  const body = html.replace(/("encoding":"lz4-base64","bytes":)(\d+)/, (_, prefix, bytes) => prefix + (Number(bytes) + 1));
  expect(body).not.toEqual(html);
  await page.route("http://canopyx.test/broken", route => route.fulfill({ contentType: "text/html", body }));
  await page.goto("http://canopyx.test/broken");
  await page.getByText("Review changes", { exact: true }).click();
  const drawer = page.locator("#change-drawer");
  await expect(drawer.getByRole("alert")).toContainText("invalid compressed change list");
  await expect(drawer.getByRole("list")).toHaveCount(0);
});
