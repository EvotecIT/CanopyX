import { expect, test } from "@playwright/test";
import { nextFrames, viewPage } from "./support.mjs";

// Headless Chromium otherwise hides scrollbars, and then none can change a page's width.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

// A tree that is shorter beside the page's scrollbar than without it has no height that agrees with both widths: without the
// scrollbar it grows until the page overflows, and beside it it shrinks until the page fits.
test("a tree settles when its height decides whether the page has a scrollbar", async ({ page }) => {
  const view = { protocol: "canopyx/2", type: "view", id: "height-scrollbar", label: "Scrollbar",
    columns: [{ id: "name", title: "Name", width: 200 }], source: { kind: "inline" }, roots: ["a", "b", "c"].map(id => ({ id, label: "Row " + id })) };
  await page.setViewportSize({ width: 696, height: 700 });
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage(view).replace('class="cx-page"', "")
    .replace('<div class="cx-host"', '<div id="wrap"><div class="cx-host"').replace("</div></body>", '</div></div><div id="fill"></div></body>') }));
  await page.goto("https://canopyx.test/");
  await page.waitForSelector("[data-cx-ready]");
  await page.addStyleTag({ content: "body{margin:0}html{overflow-y:scroll}#wrap{container-type:inline-size}.cx-host{box-sizing:border-box}@container (min-width:690px){.cx-host{padding-block:30px!important}}" });
  await nextFrames(page);
  test.skip(await page.evaluate(() => document.documentElement.clientWidth === innerWidth), "This browser draws its scrollbars over the page.");
  const height = () => page.locator(".cx-host").evaluate(host => host.offsetHeight);
  const overflow = value => page.evaluate(value => { document.documentElement.style.overflowY = value; }, value);
  await overflow("hidden");
  await expect.poll(height).toBeGreaterThan(0); await nextFrames(page); await nextFrames(page);
  const wide = await height();
  await overflow("scroll");
  await expect.poll(height).toBeLessThan(wide);
  const narrow = await height();
  // The page now fits the shorter tree and not the taller one.
  const changes = await page.evaluate(async rest => {
    document.documentElement.style.overflowY = "auto"; document.querySelector("#fill").style.height = rest + "px";
    const frames = async count => { while (count--) await new Promise(requestAnimationFrame); };
    await frames(20);
    let changes = 0;
    const observer = new MutationObserver(records => { changes += records.length; });
    observer.observe(document.querySelector(".cx-host"), { attributes: true, attributeFilter: ["style"] });
    await frames(30); observer.disconnect();
    return changes;
  }, Math.floor(700 - (wide + narrow) / 2));
  expect(changes).toBe(0);
  // Taller beside its scrollbar, so no row is cut.
  expect(await height()).toBe(wide);
  expect(await page.evaluate(() => document.documentElement.clientWidth < innerWidth)).toBe(true);
  // Another width is measured afresh.
  await page.setViewportSize({ width: 680, height: 700 });
  await expect.poll(height).toBe(narrow);
});

// A window going narrow and back also returns to the width before. The tree did not cause that, so it fits the width again.
for (const [when, attribute] of [["before the tree grew", "class"], ["right after the tree grew", "style"]]) {
  test("a tree fits again when the window returns to its width " + when, async ({ page }) => {
    const view = { protocol: "canopyx/2", type: "view", id: "height-return", label: "Return",
      columns: [{ id: "name", title: "Name", width: 200 }], source: { kind: "inline" }, roots: ["a", "b", "c"].map(id => ({ id, label: "Row " + id })) };
    const tree = viewPage(view).replace('class="cx-page"', "")
      .replace("</head>", "<style>body{margin:0}.cx-host{box-sizing:border-box}.cx-host.cx-phone{padding-block:30px!important}</style></head>");
    // A frame is a window whose width the test can change at an exact moment.
    await page.route("https://canopyx.test/**", route => route.fulfill({ contentType: "text/html",
      body: route.request().url().endsWith("/tree") ? tree : '<!DOCTYPE html><iframe src="/tree" style="width:800px;height:600px;border:0"></iframe>' }));
    await page.goto("https://canopyx.test/");
    const host = page.frameLocator("iframe").locator(".cx-host[data-cx-ready]"), fitted = () => host.evaluate(element => parseFloat(element.style.maxHeight) || 0);
    await expect.poll(fitted).toBeGreaterThan(0);
    const before = await fitted();
    const tallest = await page.evaluate(async attribute => {
      const frame = document.querySelector("iframe"), host = frame.contentDocument.querySelector(".cx-host"), first = parseFloat(host.style.maxHeight);
      const frames = async count => { while (count--) await new Promise(requestAnimationFrame); };
      await frames(5);
      let tallest = first;
      new MutationObserver(() => {
        tallest = Math.max(tallest, parseFloat(host.style.maxHeight));
        // Back at the phone layout's arrival, or at the taller height.
        if (attribute === "class" ? host.classList.contains("cx-phone") : tallest > first) frame.style.width = "800px";
      }).observe(host, { attributes: true, attributeFilter: ["class", "style"] });
      frame.style.width = "500px";
      await frames(20);
      return tallest;
    }, attribute);
    expect(tallest).toBeGreaterThan(before);
    await expect.poll(fitted).toBe(before);
  });
}
