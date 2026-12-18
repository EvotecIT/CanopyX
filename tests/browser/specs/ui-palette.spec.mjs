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
  await expect(page.locator('.cx-palette-key')).toBeVisible();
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

// A host searching as the reader types sends results it has ranked, each with the query as a keyword, and a link to every
// result that has to stay last. The groups echo the host's answer: Groups, GPOs, Users, then Search.
const answer = [
  { id: 'g', label: 'Domain Admins', group: 'Groups', keywords: ['admin'], order: 'supplied' },
  { id: 'p', label: 'Default Domain Policy', group: 'GPOs', keywords: ['admin'], order: 'supplied' },
  { id: 'u', label: 'Administrator', group: 'Users', keywords: ['admin'], order: 'supplied' },
  { id: 'all', label: 'All results for admin', group: 'Search', keywords: ['admin'], order: 'last' }
];

test('host-ranked items keep their supplied order after the ranked items, and a last item stays last', async ({ page }) => {
  await openUi(page, palette());
  const api = 'CanopyX.palette(document.getElementById("find"))';
  const own = [...items, { id: 'admin', label: 'Admin center', group: 'Pages' }];
  await page.evaluate(list => CanopyX.palette(document.getElementById('find')).setItems(list), own.concat(answer));
  await page.evaluate(`${api}.open("admin")`);
  // Administrator and the last item start with the query, yet the host's order holds and the palette's own match leads.
  expect(await shown(page)).toEqual(['admin', 'g', 'p', 'u', 'all']);
  expect(await page.locator('.cx-palette-heading').allTextContents()).toEqual(['Pages', 'Groups', 'GPOs', 'Users', 'Search']);
  // A last item in a group that an earlier result opened takes its group to the end, and the limit never drops it.
  const shared = answer.map(item => ({ ...item, group: item.id === 'g' || item.id === 'all' ? 'Directory' : item.group }));
  await page.evaluate(list => CanopyX.palette(document.getElementById('find')).setItems(list), shared);
  expect(await shown(page)).toEqual(['p', 'u', 'g', 'all']);
});

test('a last item stays last and listed under the limit, and the palette still ranks its own items', async ({ page }) => {
  const list = [...items, { id: 'all', label: 'MFA everywhere', order: 'last' }];
  await openUi(page, palette(list).replace('data-limit="50"', 'data-limit="2"'));
  await page.getByRole('button', { name: /Search tests/ }).click();
  // Before the reader types, the last item still ends the list.
  expect(await shown(page)).toEqual(['overview', 'all']);
  await box(page).fill('mfa');
  // The last item's label starts with the query, the best match here, but it stays last; ranked items keep their ranking.
  expect(await shown(page)).toEqual(['t1', 'all']);
  await openUi(page, palette(list));
  await page.getByRole('button', { name: /Search tests/ }).click();
  await box(page).fill('mfa');
  expect(await shown(page)).toEqual(['t1', 't2', 'all']);
});

test('without a query a label with no words keeps its place', async ({ page }) => {
  const list = [{ id: 'overview', label: 'Overview' }, { id: 'find', label: '🔎' }];
  await openUi(page, palette(list).replace('data-limit="50"', 'data-limit="1"'));
  await page.getByRole('button', { name: /Search tests/ }).click();
  expect(await shown(page)).toEqual(['overview']);
});

// A touch screen has no keyboard to press the shortcut with, so the trigger keeps its room for the placeholder.
test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('the trigger leaves out the shortcut hint', async ({ page }) => {
    await openUi(page, palette());
    await expect(page.locator('.cx-palette-placeholder')).toBeVisible();
    await expect(page.locator('.cx-palette-key')).toBeHidden();
  });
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
