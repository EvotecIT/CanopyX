import { test, expect } from '@playwright/test';
import { openUi } from './ui-support.mjs';

// A report with a tab strip per section: switching pages hides one set of strips and shows another. Measures the main-thread
// time and the frames each switch costs, at normal speed and at 4x CPU slowdown.
const STRIPS = 300, SWITCHES = 10;
const strip = n => `<div class="cx-tabs" data-cx-tabs><div role="tablist" aria-label="Strip ${n}">
  <button class="cx-tab" id="t${n}a" role="tab" data-tab-id="a" aria-controls="p${n}a" aria-selected="true"><span class="cx-tab-label">Overview</span></button>
  <button class="cx-tab" id="t${n}b" role="tab" data-tab-id="b" aria-controls="p${n}b" aria-selected="false"><span class="cx-tab-label">Details</span></button></div>
  <section id="p${n}a" role="tabpanel" aria-labelledby="t${n}a">One</section><section id="p${n}b" role="tabpanel" aria-labelledby="t${n}b">Two</section></div>`;

for (const rate of [1, 4]) test(`page switches with ${STRIPS} tab strips at ${rate}x CPU @benchmark`, async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CPU throttling needs Chromium');
  const half = STRIPS / 2;
  await openUi(page, `<div id="one">${Array.from({ length: half }, (_, n) => strip(n)).join('')}</div>
    <div id="two" hidden>${Array.from({ length: half }, (_, n) => strip(half + n)).join('')}</div>`);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const result = await page.evaluate(async switches => {
    const native = requestAnimationFrame.bind(window);
    const settle = () => new Promise(resolve => native(() => native(() => setTimeout(resolve, 100))));
    await settle();
    let frames = 0;
    window.requestAnimationFrame = callback => { frames++; return native(callback); };
    const one = document.getElementById('one'), two = document.getElementById('two');
    let busy = 0;
    const observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) busy += entry.duration; });
    observer.observe({ type: 'long-animation-frame', buffered: false });
    const started = performance.now();
    for (let n = 0; n < switches; n++) { one.hidden = !one.hidden; two.hidden = !two.hidden; await settle(); }
    const elapsed = performance.now() - started - switches * 100;
    observer.disconnect();
    window.requestAnimationFrame = native;
    return { framesPerSwitch: frames / switches, msPerSwitch: elapsed / switches, longFrameMsPerSwitch: busy / switches };
  }, SWITCHES);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log(`resize-benchmark ${rate}x ${JSON.stringify(result)}`);
  // One shared frame reads every strip: a frame per strip (600 per switch before) means each strip watches on its own again.
  expect(result.framesPerSwitch).toBeLessThan(STRIPS / 10);
});
