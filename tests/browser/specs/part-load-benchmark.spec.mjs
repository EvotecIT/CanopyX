import { test, expect } from '@playwright/test';
import { openUi } from './ui-support.mjs';

// A report page: a large document mounting a view per section in one task. Each mount loads its parts, so each part
// load must not search the whole document again. Measures the mount time at normal speed and at 4x CPU slowdown.
const VIEWS = 200, FILLER = 20000;
const strip = n => `<div id="s${n}" class="cx-tabs"><div role="tablist" aria-label="Strip ${n}">
  <button class="cx-tab" role="tab" data-tab-id="a" aria-controls="p${n}a" aria-selected="true"><span class="cx-tab-label">Overview</span></button>
  <button class="cx-tab" role="tab" data-tab-id="b" aria-controls="p${n}b" aria-selected="false"><span class="cx-tab-label">Details</span></button></div>
  <section id="p${n}a" role="tabpanel">One</section><section id="p${n}b" role="tabpanel">Two</section></div>`;

for (const rate of [1, 4]) test(`mounting ${VIEWS} views in a large document at ${rate}x CPU @benchmark`, async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU throttling needs Chromium');
  await openUi(page, `<div id="filler">${'<div><span>row</span><span>cell</span></div>'.repeat(FILLER)}</div>${Array.from({ length: VIEWS }, (_, n) => strip(n)).join('')}`);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const result = await page.evaluate(async views => {
    let searches = 0;
    const native = Document.prototype.querySelectorAll;
    Document.prototype.querySelectorAll = function (selector) { if (String(selector).includes('canopyx-part')) searches++; return native.call(this, selector); };
    const started = performance.now();
    const mounted = Array.from({ length: views }, (_, n) => CanopyX.tabs(document.getElementById('s' + n)));
    await Promise.all(mounted.map(view => view.ready));
    const ms = performance.now() - started;
    Document.prototype.querySelectorAll = native;
    return { ms, searches, nodes: document.getElementsByTagName('*').length };
  }, VIEWS);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log(`part-load-benchmark ${rate}x ${JSON.stringify(result)}`);
  // One search per part per task: a search per view (200 or more) means every part load walks the document again.
  expect(result.searches).toBeLessThan(VIEWS / 10);
});
