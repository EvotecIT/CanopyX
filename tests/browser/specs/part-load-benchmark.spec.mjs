// A report page: the runtime, the tabs part written into the page as a report does, a large document, and a tab strip per
// section mounted in one task. Each mount loads the tabs part, so each part load must not search the whole document again.
// Measures the mount time at normal speed and at 4x CPU slowdown.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { repo } from './support.mjs';

const VIEWS = 200, FILLER = 20000;
const asset = name => fs.readFileSync(path.join(repo, 'CanopyX.Html/Assets', name), 'utf8');
const entries = Object.values(JSON.parse(asset('canopyx-parts.json')).parts);
const part = name => entries.find(entry => entry.name === name);
/** CanopyHtmlPart.Markup for a part and the parts it requires, each written once. */
const markup = (name, seen = new Set()) => {
  if (seen.has(name)) return ''; seen.add(name);
  const entry = part(name);
  return (entry.style ? `<style data-canopyx-part="${name}" data-cx-version="${entry.version}" media="not all" data-canopyx-template>${asset(entry.style)}</style>` : '') +
    `<script data-canopyx-part="${name}" data-cx-version="${entry.version}">${asset(entry.script)}</script>` + (entry.requires || []).map(required => markup(required, seen)).join('');
};
const strip = n => `<div id="s${n}" class="cx-tabs" data-cx-tabs><div role="tablist" aria-label="Strip ${n}">
  <button class="cx-tab" role="tab" data-tab-id="a" aria-controls="p${n}a" aria-selected="true"><span class="cx-tab-label">Overview</span></button>
  <button class="cx-tab" role="tab" data-tab-id="b" aria-controls="p${n}b" aria-selected="false"><span class="cx-tab-label">Details</span></button></div>
  <section id="p${n}a" role="tabpanel">One</section><section id="p${n}b" role="tabpanel">Two</section></div>`;

for (const rate of [1, 4]) test(`mounting ${VIEWS} tab strips in a large document at ${rate}x CPU @benchmark`, async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU throttling needs Chromium');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Parts</title><style>${asset('canopyx.css')}</style><script>${asset('canopyx.js')}</script></head>` +
    `<body class="cx-page"><div id="filler">${'<div><span>row</span><span>cell</span></div>'.repeat(FILLER)}</div><main></main>${markup('ui-tabs')}</body></html>`;
  await page.route('http://canopyx.test/parts', route => route.fulfill({ body: html, headers: { 'content-type': 'text/html; charset=utf-8' } }));
  await page.goto('http://canopyx.test/parts');
  await page.waitForFunction(() => window.CanopyX?.tabs);
  // As in a report, the part has loaded before the sections mount: a page's first view loads it.
  await page.evaluate(async strip => { document.querySelector('main').insertAdjacentHTML('beforeend', strip); await CanopyX.tabs('#sfirst').ready; }, strip('first'));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  // The strips arrive inside the measured part, so each mount below builds a working tab strip.
  const result = await page.evaluate(async ({ views, strips }) => {
    let searches = 0;
    const native = Document.prototype.querySelectorAll;
    Document.prototype.querySelectorAll = function (selector) { if (String(selector).includes('canopyx-part')) searches++; return native.call(this, selector); };
    const started = performance.now();
    document.querySelector('main').insertAdjacentHTML('beforeend', strips);
    const mounted = Array.from({ length: views }, (_, n) => CanopyX.tabs(document.getElementById('s' + n)));
    await Promise.all(mounted.map(view => view.ready));
    const ms = performance.now() - started;
    Document.prototype.querySelectorAll = native;
    const working = document.querySelectorAll('main .cx-tabs-indicator').length - 1;
    return { ms, searches, working, nodes: document.getElementsByTagName('*').length };
  }, { views: VIEWS, strips: Array.from({ length: VIEWS }, (_, n) => strip(n)).join('') });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log(`part-load-benchmark ${rate}x ${JSON.stringify(result)}`);
  expect(result.working).toBe(VIEWS);
  // One search per part per task: a search per strip (200 or more) means every part load walks the document again.
  expect(result.searches).toBeLessThan(VIEWS / 10);
});
