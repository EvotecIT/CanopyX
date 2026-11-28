// Tab badge tones and menu item descriptions: a toned tab badge takes the theme's status colours in light and dark and the
// default badge keeps its accent, and a menu item's description is a muted second line that assistive technology reads
// as the item's description, not as part of its name.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { openUi } from './ui-support.mjs';

// Matches CanopyTabs.ToHtmlFragment() with a plain badge and a danger badge.
const tabs = `<div id="jobs" class="cx-tabs cx-tabs--underline" data-cx-tabs data-cx-part="tabs" data-print="all">
  <div class="cx-tablist" role="tablist" aria-label="Jobs" aria-orientation="horizontal">
    <button type="button" class="cx-tab" role="tab" data-cx-part="tab" id="jobs-tab-running" data-tab-id="running" aria-controls="jobs-panel-running" aria-selected="true" tabindex="0"><span class="cx-tab-label">Running</span> <span class="cx-tab-badge" data-cx-part="badge">3</span></button>
    <button type="button" class="cx-tab" role="tab" data-cx-part="tab" id="jobs-tab-failed" data-tab-id="failed" aria-controls="jobs-panel-failed" aria-selected="false" tabindex="-1"><span class="cx-tab-label">Failed</span> <span class="cx-tab-badge" data-cx-part="badge" data-tone="danger">2</span></button>
  </div>
  <section class="cx-tabpanel" role="tabpanel" data-cx-part="tabpanel" id="jobs-panel-running" aria-labelledby="jobs-tab-running" data-state="selected" tabindex="0"><h3 class="cx-tabpanel-heading" data-cx-part="title">Running <span class="cx-tab-badge" data-cx-part="badge">3</span></h3><p>Running jobs</p></section>
  <section class="cx-tabpanel" role="tabpanel" data-cx-part="tabpanel" id="jobs-panel-failed" aria-labelledby="jobs-tab-failed" tabindex="0"><h3 class="cx-tabpanel-heading" data-cx-part="title">Failed <span class="cx-tab-badge" data-cx-part="badge" data-tone="danger">2</span></h3><p>Failed jobs</p></section>
</div>`;

// Matches CanopyMenu.ToHtmlFragment() for an item with a description and one without.
const menu = `<button id="actions-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="actions">Actions</button>
<div id="actions" class="cx-menu" data-cx-menu role="menu" aria-labelledby="actions-trigger" data-cx-trigger="actions-trigger" data-placement="bottom-start" data-state="closed" popover="manual" hidden>
  <button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="actions-item-plain" data-item-id="plain" role="menuitem" data-danger="false"><span class="cx-menu-label">Refresh</span></button>
  <button type="button" class="cx-menu-item" data-cx-part="menu-item" tabindex="-1" id="actions-item-export" data-item-id="export" role="menuitem" data-danger="false" aria-describedby="actions-item-export-description"><span class="cx-menu-text"><span class="cx-menu-label">Export</span><span class="cx-menu-description" data-cx-part="description" aria-hidden="true" id="actions-item-export-description">Save the visible rows</span></span></button>
</div>`;

const colours = locator => locator.evaluate(element => { const style = getComputedStyle(element); return style.color + ' on ' + style.backgroundColor; });

for (const scheme of ['light', 'dark']) {
  test(`a toned tab badge takes the status colours in ${scheme}, and setBadge sets and clears the tone`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openUi(page, `<style>html{color-scheme:light dark}body{background:Canvas}</style>${tabs}`, `window.tabs = CanopyX.tabs(document.querySelector('#jobs'));`);
    const plain = page.locator('#jobs-tab-running .cx-tab-badge'), danger = page.locator('#jobs-tab-failed .cx-tab-badge');
    const accent = await colours(plain), toned = await colours(danger);
    expect(toned).not.toBe(accent);
    // The tone follows the color scheme: the same badge reads differently in the other scheme.
    await page.evaluate(other => { document.documentElement.style.colorScheme = other; }, scheme === 'dark' ? 'light' : 'dark');
    expect(await colours(danger)).not.toBe(toned);
    await page.evaluate(() => document.documentElement.style.removeProperty('color-scheme'));

    expect(await page.evaluate(() => tabs.setBadge('running', 4, 'success'))).toBe(true);
    await expect(plain).toHaveAttribute('data-tone', 'success');
    await expect(page.locator('#jobs-panel-running .cx-tab-badge')).toHaveAttribute('data-tone', 'success');
    expect(await colours(plain)).not.toBe(accent);
    expect(await page.evaluate(() => tabs.setBadge('running', 5))).toBe(true);
    await expect(plain).toHaveAttribute('data-tone', 'success');
    await expect(plain).toHaveText('5');
    expect(await page.evaluate(() => tabs.setBadge('running', 6, null))).toBe(true);
    await expect(plain).not.toHaveAttribute('data-tone', /.*/);
    expect(await colours(plain)).toBe(accent);
    expect(await page.evaluate(() => { try { tabs.setBadge('running', 1, 'Bad tone'); return 'accepted'; } catch (error) { return error.name; } })).toBe('TypeError');
    await expect(page.getByRole('tab', { name: 'Failed 2' })).toBeVisible();
    expect(await new AxeBuilder({ page }).include('#jobs').analyze().then(result => result.violations.map(item => item.id))).toEqual([]);
  });
}

test('a menu item description is a muted second line and the accessible description, not part of the name', async ({ page }) => {
  await openUi(page, menu, `window.menu = CanopyX.menu(document.querySelector('#actions'));`);
  await page.getByRole('button', { name: 'Actions' }).click();
  const item = page.getByRole('menuitem', { name: 'Export', exact: true });
  await expect(item).toBeVisible();
  await expect(item).toHaveAccessibleDescription('Save the visible rows');
  await expect(page.getByRole('menuitem', { name: 'Refresh', exact: true })).toHaveAccessibleDescription('');
  const description = item.locator('.cx-menu-description');
  await expect(description).toBeVisible();
  const [label, line] = await Promise.all([item.locator('.cx-menu-label'), description].map(locator => locator.evaluate(element => {
    const box = element.getBoundingClientRect(), style = getComputedStyle(element);
    return { top: box.top, bottom: box.bottom, left: box.left, color: style.color };
  })));
  expect(line.top).toBeGreaterThanOrEqual(label.bottom - 1);
  expect(Math.abs(line.left - label.left)).toBeLessThan(1);
  expect(line.color).not.toBe(label.color);
  expect(await new AxeBuilder({ page }).include('#actions').analyze().then(result => result.violations.map(entry => entry.id))).toEqual([]);
});

test('a generated context menu draws the same description', async ({ page }) => {
  await openUi(page, '<div id="target" tabindex="0">Row</div>', `CanopyX.contextMenu(document.querySelector('#target'), [
    { id: 'copy', label: 'Copy' }, { id: 'share', label: 'Share', description: 'Send a link to the team' }]);`);
  await page.locator('#target').click({ button: 'right' });
  const item = page.getByRole('menuitem', { name: 'Share', exact: true });
  await expect(item).toBeVisible();
  await expect(item).toHaveAccessibleDescription('Send a link to the team');
  await expect(item.locator('.cx-menu-description')).toHaveText('Send a link to the team');
  await expect(page.getByRole('menuitem', { name: 'Copy', exact: true }).locator('.cx-menu-description')).toHaveCount(0);
});

test('generated menu decorations reject descriptions without leaving a partial menu', async ({ page }) => {
  await openUi(page, '<div id="target" tabindex="0">Row</div>', `
    window.items = [];
    window.binding = CanopyX.contextMenu(document.querySelector('#target'), () => window.items);
  `);
  const errors = await page.evaluate(async () => {
    await window.binding.ready;
    const target = document.querySelector('#target');
    const errors = [];
    for (const items of [
      [{ kind: 'separator', description: 'Invalid' }],
      [{ id: 'more', label: 'More', items: [{ kind: 'groupLabel', label: 'Actions', description: 'Invalid' }] }]
    ]) {
      window.items = items;
      try {
        window.binding.open(null, target);
      } catch (error) {
        errors.push(error.name);
      }
    }
    window.items = [{ kind: 'groupLabel', label: 'Actions' }, { id: 'copy', label: 'Copy' }];
    return errors;
  });
  expect(errors).toEqual(['TypeError', 'TypeError']);
  await expect(page.locator('[data-context-menu]')).toHaveCount(0);
  await page.locator('#target').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();
});
