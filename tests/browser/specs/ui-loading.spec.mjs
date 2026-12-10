import { test, expect } from '@playwright/test';
import path from 'node:path';
import { openUi } from './ui-support.mjs';
import { repo } from './support.mjs';

const tabs = `<div id="late" data-cx-tabs><div role="tablist" aria-label="Late sections">
  <button id="late-a" role="tab" data-tab-id="a" aria-controls="late-panel-a" aria-selected="true">First</button>
  <button id="late-b" role="tab" data-tab-id="b" aria-controls="late-panel-b" aria-selected="false">Second</button></div>
  <section id="late-panel-a" role="tabpanel" aria-labelledby="late-a"><h3>First</h3><p>First content</p></section>
  <section id="late-panel-b" role="tabpanel" aria-labelledby="late-b"><h3>Second</h3><p>Second content</p></section></div>`;

test('UI parts the page carries install only when a component is requested, and the runtime adds no style or script', async ({ page }) => {
  await openUi(page, '<h1>Report</h1><p>No interactive controls yet.</p>');
  expect(await page.evaluate(() => CanopyX.mountUi(document).length)).toBe(0);
  expect(await page.locator('head style:not([data-canopyx-part])').count()).toBe(1);
  expect(await page.locator('script[data-canopyx-part="ui-tabs"]').count()).toBe(1);
  await page.evaluate(markup => {
    document.querySelector('main').insertAdjacentHTML('beforeend', markup);
    window.late = CanopyX.tabs('#late');
  }, tabs);
  await page.evaluate(() => window.late.ready);
  await page.getByRole('tab', { name: 'Second', exact: true }).click();
  await expect(page.getByRole('tabpanel', { name: 'Second', exact: true })).toBeVisible();
  expect(await page.locator('head style:not([data-canopyx-part])').count()).toBe(1);
  expect(await page.locator('head link, head script[src]').count()).toBe(0);
});

test('destroying a controller before lazy initialization releases its marker and permits a fresh instance', async ({ page }) => {
  await openUi(page, '<h1>Report</h1>');
  const result = await page.evaluate(async markup => {
    document.querySelector('main').insertAdjacentHTML('beforeend', markup);
    const first = CanopyX.tabs('#late'); first.destroy();
    const error = await first.ready.then(() => null, error => error.name);
    const marker = document.querySelector('#late').getAttribute('data-cx-fallback-mode');
    const second = CanopyX.tabs('#late'); await second.ready; await second.select('b');
    return { error, marker, reused: second === first, selected: second.getSelected() };
  }, tabs);
  expect(result).toEqual({ error: 'AbortError', marker: null, reused: false, selected: 'b' });
  await expect(page.getByRole('tabpanel', { name: 'Second', exact: true })).toBeVisible();
});

test('a component whose part failed to load is not kept, so a later call loads the part again', async ({ page }) => {
  const attempts = new Map();
  let releaseScript;
  const scriptResponse = new Promise(resolve => { releaseScript = resolve; });
  await page.route('http://canopyx.test/canopyx-ui-tabs.*', async route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    const attempt = (attempts.get(file) ?? 0) + 1;
    attempts.set(file, attempt);
    if (attempt === 1) {
      if (file.endsWith('.js')) await scriptResponse;
      return route.fulfill({ status: 404, headers: { 'cache-control': 'no-store' }, body: '' });
    }
    return route.fulfill({ path: path.join(repo, 'CanopyX.Html/Assets', file) });
  });
  await openUi(page, '<h1>Report</h1>', '', { without: ['ui-tabs'] });
  const missingSheet = page.waitForResponse(response => response.url().endsWith('canopyx-ui-tabs.css') && response.status() === 404);
  try {
    await page.evaluate(markup => {
      document.querySelector('main').insertAdjacentHTML('beforeend', markup);
      window.first = CanopyX.tabs('#late');
      window.firstError = null;
      window.first.ready.catch(error => { window.firstError = error.message; });
    }, tabs);
    await missingSheet;
    await expect(page.locator('link[data-canopyx-part="ui-tabs"]')).toHaveCount(0);
    expect(await page.evaluate(() => window.firstError)).toBeNull();
    await page.evaluate(markup => {
      document.querySelector('main').insertAdjacentHTML('beforeend', markup);
      window.peer = CanopyX.tabs('#peer').ready.then(() => 'ready', error => error.message);
    }, tabs.replaceAll('late', 'peer'));
    await expect(page.locator('link[data-canopyx-part="ui-tabs"]')).toHaveCount(0);
  } finally { releaseScript(); }
  const first = await page.evaluate(() => window.first.ready.then(() => 'ready', error => error.message));
  expect(first).toContain('stylesheet unavailable');
  expect(await page.evaluate(() => window.peer)).toBe(first);
  expect(await page.evaluate(async () => {
    const second = CanopyX.tabs('#late'); await second.ready; await second.select('b');
    return [second === window.first, second.getSelected()];
  })).toEqual([false, 'b']);
  expect([...attempts.values()]).toEqual([2, 2]);
});

test('component destruction restores readable panels and removes only its own interaction state', async ({ page }) => {
  await openUi(page, tabs, `window.late=CanopyX.tabs('#late');`);
  await page.evaluate(async () => { await window.late.select('b'); window.late.destroy(); window.late.destroy(); });
  await expect(page.locator('#late-panel-a')).toBeVisible();
  await expect(page.locator('#late-panel-b')).toBeVisible();
  expect(await page.locator('#late').getAttribute('data-cx-fallback-mode')).toBeNull();
  await page.locator('#late-a').click();
  await expect(page.locator('#late-panel-b')).toBeVisible();
});

test('a phone picker clones the rendered tab icon without moving it out of its wide tab', async ({ page }) => {
  const markup = tabs.replace('>First</button>', '><span data-icon="folder" aria-hidden="true"></span>First</button>')
    .replaceAll('<button ', '<button style="min-inline-size:220px" ');
  await page.setViewportSize({ width: 1440, height: 900 });
  await openUi(page, markup, `window.late=CanopyX.tabs('#late',{renderIcon(name){const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.dataset.name=name;icon.setAttribute('width','16');icon.setAttribute('height','16');return icon;}});`);
  await expect(page.locator('#late-a svg[data-name="folder"]')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('tablist')).toBeHidden();
  await expect(page.locator('#late > .cx-tabs-phone-picker .cx-picker-icon svg[data-name="folder"]')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('#late-a svg[data-name="folder"]')).toBeVisible();
});
