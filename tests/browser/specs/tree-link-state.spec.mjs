import { expect, test } from "@playwright/test";
import { viewPage } from "./support.mjs";

// A tree that remembers its state in the tab and is opened again through a link: the address wins over the remembered selection.
const view = { protocol: "canopyx/2", type: "view", id: "servers", label: "Servers", selection: "multiple", deepLink: true, stateKey: "servers",
  source: { kind: "inline" }, columns: [{ id: "name", title: "Name", width: 300 }],
  roots: [{ id: "site", label: "Site", children: ["a", "b", "c"].map(id => ({ id, label: "Server " + id })) }] };
const schemes = {
  "the default scheme": { own: false, to: id => "#x=1&cx.servers=site/" + id + "&y=2" },
  "a host's scheme": { own: true, to: id => "#server " + id }
};

async function open(page, scheme, hash) {
  await page.goto("about:blank");
  await page.goto("https://canopyx.test/" + hash);
  await page.evaluate(async own => {
    const host = document.querySelector(".cx-host"), data = host.canopyx.view; await host.canopyx.ready; host.canopyx.destroy();
    window.api = CanopyX.createTreeGrid(host, { view: { ...data, stateKey: "servers", deepLink: true }, ...own && {
      formatLink: path => path.length ? "server " + path[path.length - 1] : "",
      parseLink: link => { const id = /^server%20(\w+)$/.exec(link)?.[1]; return id ? ["site", id] : null; } } });
    await window.api.ready;
  }, scheme.own);
}
const selected = page => page.evaluate(() => window.api.getSelected().map(node => node.id));
const hash = page => page.evaluate(() => location.hash);

for (const [name, scheme] of Object.entries(schemes)) test("a link opens its row in a tree that remembers its state, with " + name, async ({ page }) => {
  // The page's own tree keeps no state, so only the tree under test reads and writes it.
  await page.route("https://canopyx.test/", route => route.fulfill({ contentType: "text/html", body: viewPage({ ...view, stateKey: undefined, deepLink: false }) }));
  const remember = ids => page.evaluate(ids => { window.api.setSelection(ids); sessionStorage.setItem("canopyx:servers", JSON.stringify(window.api.getState())); }, ids);
  const address = id => new URL(scheme.to(id), "https://canopyx.test/").hash;
  await open(page, scheme, "");
  for (const remembered of [[], ["a"], ["a", "c"]]) {
    await remember(remembered);
    await open(page, scheme, scheme.to("b"));
    expect(await selected(page)).toEqual(["b"]);
    expect(await hash(page)).toContain(scheme.own ? address("b") : "cx.servers=site/b");
  }
  // The address names the remembered row: the whole selection comes back, as after a reload.
  await remember(["a", "c"]);
  await open(page, scheme, scheme.to("c"));
  expect(await selected(page)).toEqual(["a", "c"]);
  // Without a link the remembered row is written to the address.
  await open(page, scheme, "");
  expect(await selected(page)).toEqual(["a", "c"]);
  expect(await hash(page)).toBe(scheme.own ? address("c") : "#cx.servers=site/c");
});
