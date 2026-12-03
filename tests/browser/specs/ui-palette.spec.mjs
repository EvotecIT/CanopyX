// The command palette (CanopyCommandPalette, docs/ui-command-palette.md): Ctrl+K opens it, the search folds and ranks like
// tree search with label matches first, keys move through the grouped results, and a pick opens its address unless the host
// answers the select event itself.
import { test, expect } from '@playwright/test';
import { openUi } from './ui-support.mjs';

const items = [
  { id: 'overview', label: 'Overview', target: '#overview', group: 'Pages' },
  { id: 'plan', label: 'Action plan', target: '#plan', group: 'Pages' },
  { id: 't1', label: 'Phishing-resistant MFA is enforced', target: '#t1', group: 'Tests', detail: 'MT.1001', badge: 'Failed', tone: 'danger' },
  { id: 't2', label: 'Guest access is restricted', target: '#t2', group: 'Tests', detail: 'MT.1002', keywords: ['mfa'] },
  { id: 't3', label: 'Ünicode café policy', target: '#t3', group: 'Tests' }
];
// Mirrors CanopyCommandPalette.ToHtmlFragment.
const palette = (list = items, attributes = '') => `<div class="cx-palette" data-cx-palette data-cx-part="palette" id="find" data-limit="50"${attributes}>
  <button type="button" class="cx-palette-trigger" data-cx-part="trigger" aria-haspopup="dialog" aria-expanded="false" id="find-trigger" aria-controls="find-dialog"><span class="cx-palette-glass" aria-hidden="true"></span><span class="cx-palette-placeholder" data-cx-part="placeholder">Search tests</span><kbd class="cx-palette-key" data-cx-part="shortcut" aria-hidden="true" hidden></kbd></button>
  <dialog class="cx-palette-dialog" data-cx-part="dialog" data-state="closed" hidden id="find-dialog" aria-label="Search the report" data-cx-trigger="find-trigger"><div class="cx-palette-search" data-cx-part="search"><span class="cx-palette-glass" aria-hidden="true"></span><input type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" autocomplete="off" spellcheck="false" id="find-input" aria-controls="find-list" aria-label="Search the report" placeholder="Search tests"></div><div class="cx-palette-list" role="listbox" data-cx-part="list" id="find-list" aria-label="Search the report"></div><p class="cx-palette-status" role="status" data-cx-part="status" id="find-status"></p></dialog>
  <script type="application/json" data-cx-part="items">${JSON.stringify(list)}</script></div>
  <p id="overview">Overview</p><p id="t1">Test</p>`;
const box = page => page.getByRole('combobox', { name: 'Search the report' });
const shown = page => page.getByRole('option').evaluateAll(options => options.map(option => option.dataset.cxItem));

test('the shortcut opens the palette, label matches rank first and Enter opens the pick', async ({ page }) => {
  await openUi(page, palette());
  await expect(page.locator('.cx-palette-key')).toHaveText(/K$/);
  await page.keyboard.press('Control+k');
  await expect(box(page)).toBeFocused();
  expect(await shown(page)).toEqual(['overview', 'plan', 't1', 't2', 't3']);
  await box(page).fill('mfa');
  // The label match ranks above the item that matches only by keyword; the status reads the count.
  expect(await shown(page)).toEqual(['t1', 't2']);
  await expect(page.locator('#find-status')).toHaveText('Results: 2');
  await expect(page.getByRole('option', { selected: true })).toContainText('Failed');
  await box(page).press('ArrowDown');
  await expect(box(page)).toHaveAttribute('aria-activedescendant', 'find-option-1');
  await box(page).press('ArrowUp');
  await box(page).press('Enter');
  await expect(page.getByRole('dialog', { name: 'Search the report' })).toBeHidden();
  expect(new URL(page.url()).hash).toBe('#t1');
});

test('folding matches accents and word prefixes, and nothing found says so', async ({ page }) => {
  await openUi(page, palette());
  await page.getByRole('button', { name: /Search tests/ }).click();
  await box(page).fill('UNICODE CAF');
  expect(await shown(page)).toEqual(['t3']);
  await expect(page.locator('#find-status')).toHaveText('Results: 1');
  await box(page).fill('zzz');
  expect(await shown(page)).toEqual([]);
  await expect(page.locator('.cx-palette-empty')).toHaveText('No matches');
  await box(page).press('Escape');
  await expect(page.getByRole('dialog', { name: 'Search the report' })).toBeHidden();
  await expect(page.getByRole('button', { name: /Search tests/ })).toBeFocused();
});

test('a host that cancels the select event opens the item itself, and new items replace the list', async ({ page }) => {
  await openUi(page, palette() + '<button id="destination">Destination</button>');
  await page.evaluate(() => {
    window.picked = [];
    window.answer = event => {
      window.picked.push(event.detail.id); event.preventDefault();
      document.getElementById('destination').focus();
    };
    document.addEventListener('cx-palette:select', window.answer);
  });
  await expect(page.evaluate(() => CanopyX.palette('#find', { items: [] }))).rejects.toThrow('palette options apply at mount');
  const api = 'CanopyX.palette(document.getElementById("find"))';
  await page.evaluate(`${api}.open("plan")`);
  await page.getByRole('option', { name: /Action plan/ }).click();
  expect(await page.evaluate(() => window.picked)).toEqual(['plan']);
  await expect(page.getByRole('button', { name: 'Destination' })).toBeFocused();
  expect(new URL(page.url()).hash).toBe('');
  // An address no link could open is never followed.
  await page.evaluate(() => document.removeEventListener('cx-palette:select', window.answer));
  await page.evaluate(`${api}.setItems([{ id: 'only', label: 'Only item', target: 'javascript:window.ran = true' }])`);
  await page.evaluate(`${api}.open()`);
  expect(await page.evaluate(`${api}.getState()`)).toEqual({ open: true, query: '', results: ['only'] });
  await box(page).press('Enter');
  expect(await page.evaluate(() => window.ran)).toBeUndefined();
});

test('a palette without the shortcut leaves Ctrl+K to the page', async ({ page }) => {
  await openUi(page, palette(items, ' data-shortcut="false"'));
  await expect(page.locator('.cx-palette-key')).toBeHidden();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog', { name: 'Search the report' })).toBeHidden();
});

test('destroying the shortcut owner hands its shortcut to the next eligible palette', async ({ page }) => {
  const another = (id, attributes) => palette(items, attributes).split('<p id="overview">')[0].replaceAll('id="find', 'id="' + id)
    .replaceAll('controls="find', 'controls="' + id).replace('data-cx-trigger="find', 'data-cx-trigger="' + id);
  await openUi(page, another('first') + another('quiet', ' data-shortcut="false"') + another('next'));
  await expect(page.locator('#first-trigger')).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  await expect(page.locator('#next-trigger')).not.toHaveAttribute('aria-keyshortcuts', /./);
  await page.evaluate(() => CanopyX.palette('#first').destroy());
  await expect(page.locator('#first-trigger')).not.toHaveAttribute('aria-keyshortcuts', /./);
  await expect(page.locator('#quiet-trigger')).not.toHaveAttribute('aria-keyshortcuts', /./);
  await expect(page.locator('#next-trigger')).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K');
  await page.keyboard.press('Control+k');
  await expect(page.locator('#next-input')).toBeFocused();
});

// Mirrors CanopyDrawer with Expandable and HeaderHtml.
const drawer = `<button type="button" id="finding-trigger" data-cx-open="finding" aria-haspopup="dialog" aria-expanded="false" aria-controls="finding">Open finding</button>
  <dialog id="finding" class="cx-drawer" data-cx-drawer data-cx-part="drawer" data-state="closed" data-cx-trigger="finding-trigger" role="dialog" aria-labelledby="finding-title" aria-describedby="finding-body" data-size="md" data-side="end" data-modal="true" data-phone-modal="true" data-dismissible="true" data-expandable="true">
    <header class="cx-drawer-header" data-cx-part="header"><h2 data-cx-part="title" id="finding-title">Finding</h2><button type="button" class="cx-overlay-close" data-cx-close="finding" aria-label="Close">Close</button></header>
    <div class="cx-drawer-subheader" data-cx-part="subheader"><span>High</span></div>
    <div class="cx-drawer-body" data-cx-part="body" id="finding-body"><p>Body</p></div></dialog>`;

test('an expandable drawer widens to the window, and the next opening keeps the reader\'s choice', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openUi(page, drawer);
  await page.getByRole('button', { name: 'Open finding' }).click();
  const overlay = page.getByRole('dialog', { name: 'Finding' });
  const narrow = (await overlay.boundingBox()).width;
  expect(narrow).toBeLessThan(1000);
  await page.getByRole('button', { name: 'Expand' }).click();
  await expect(page.getByRole('button', { name: 'Restore size' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await overlay.boundingBox()).width).toBeGreaterThan(1150);
  // The pinned header stays between the title and the scrolling body.
  expect(await overlay.evaluate(element => [...element.children].map(child => child.dataset.cxPart))).toEqual(['header', 'subheader', 'body']);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open finding' }).click();
  await expect(page.getByRole('button', { name: 'Restore size' })).toBeVisible();
});

test('a bottom drawer has no expand control at desktop size', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openUi(page, drawer.replace('data-side="end"', 'data-side="bottom"'));
  await page.getByRole('button', { name: 'Open finding' }).click();
  await expect(page.getByRole('dialog', { name: 'Finding' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand' })).toBeHidden();
});
