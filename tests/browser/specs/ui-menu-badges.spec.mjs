// Menu badge tones and setBadge: a toned menu badge takes the theme's status colours in light and dark while the default
// badge keeps its accent, and setBadge changes or clears an item's badge in a closed or open menu and its submenus, with
// the item's accessible name following and keyboard navigation unchanged.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { repo } from './support.mjs';
import { openUi } from './ui-support.mjs';

// The .NET contract test compares this fixture with CanopyMenu's output.
const contracts = fs.readFileSync(path.join(repo, 'CanopyX.Tests/Html/UiRuntimeContractTests.cs'), 'utf8');
const markup = (() => {
  const match = contracts.match(/private const string BadgeToneMenuMarkup = """\r?\n([\s\S]*?)\r?\n\s*""";/);
  if (!match) throw new Error('Missing menu badge fixture.');
  return match[1].trim();
})();
const page = `<style>html{color-scheme:light dark}body{background:Canvas}</style>${markup}`;
const colours = locator => locator.evaluate(element => { const style = getComputedStyle(element); return style.color + ' on ' + style.backgroundColor; });
const violations = target => new AxeBuilder({ page: target }).include('.cx-menu').analyze().then(result => result.violations.map(item => item.id));
const item = (target, name) => target.getByRole('menuitem', { name });
const open = async target => {
  await target.getByRole('button', { name: 'Reports' }).click();
  await expect(target.locator('#reports')).toHaveAttribute('data-state', 'open');
};

test.use({ viewport: { width: 1000, height: 800 } });

for (const scheme of ['light', 'dark']) {
  test(`toned menu badges take the status colours in ${scheme}`, async ({ page: target }) => {
    await target.emulateMedia({ colorScheme: scheme });
    await openUi(target, page, `window.reports = CanopyX.menu('#reports');`);
    await open(target);
    const plain = target.locator('#reports-item-all .cx-menu-badge'), danger = target.locator('#reports-item-failed .cx-menu-badge');
    await expect(danger).toHaveAttribute('data-tone', 'danger');
    const accent = await colours(plain), toned = await colours(danger);
    expect(toned).not.toBe(accent);
    await expect(item(target, /^Failed ?2$/)).toBeVisible();
    expect(await violations(target)).toEqual([]);
    // The tone follows the colour scheme: the same badge reads differently in the other scheme.
    await target.evaluate(other => { document.documentElement.style.colorScheme = other; }, scheme === 'dark' ? 'light' : 'dark');
    expect(await colours(danger)).not.toBe(toned);
    await target.evaluate(() => document.documentElement.style.removeProperty('color-scheme'));

    expect(await target.evaluate(() => reports.setBadge('all', 14, 'success'))).toBe(true);
    await expect(plain).toHaveAttribute('data-tone', 'success');
    expect(await colours(plain)).not.toBe(accent);
    expect(await target.evaluate(() => reports.setBadge('all', 15, null))).toBe(true);
    await expect(plain).not.toHaveAttribute('data-tone', /.*/);
    expect(await colours(plain)).toBe(accent);
  });
}

test('setBadge changes a closed menu, and the open menu shows it', async ({ page: target }) => {
  await openUi(target, page, `window.reports = CanopyX.menu('#reports');`);
  await expect(target.locator('#reports')).toBeHidden();
  expect(await target.evaluate(() => reports.setBadge('failed', 1200, 'warning'))).toBe(true);
  // A badge on an item without one goes right after the label, before the shortcut.
  expect(await target.evaluate(() => reports.setBadge('drafts', '3 new'))).toBe(true);
  // An item in a closed submenu.
  expect(await target.evaluate(() => reports.setBadge('held', 5, 'danger'))).toBe(true);
  // Left out, the tone stays; an unknown item is false.
  expect(await target.evaluate(() => reports.setBadge('failed', 1201))).toBe(true);
  expect(await target.evaluate(() => reports.setBadge('missing', 1))).toBe(false);
  const fallbackCount = await target.evaluate(() => {
    document.documentElement.lang = 'i-default';
    reports.setBadge('all', 1234);
    return new Intl.NumberFormat().format(1234);
  });
  await expect(target.locator('#reports-item-all .cx-menu-badge')).toHaveText(fallbackCount);

  await open(target);
  const failed = target.locator('#reports-item-failed .cx-menu-badge');
  await expect(failed).toHaveText('1,201');
  await expect(failed).toHaveAttribute('data-tone', 'warning');
  await expect(item(target, /^Failed ?1,201$/)).toBeVisible();
  await expect(target.locator('#reports-item-drafts > *').evaluateAll(nodes => nodes.map(node => node.className || node.localName)))
    .resolves.toEqual(['cx-menu-label', 'cx-menu-badge', 'kbd']);
  await expect(target.locator('#reports-item-drafts .cx-menu-badge')).not.toHaveAttribute('data-tone', /.*/);
  await item(target, /^More/).press('ArrowRight');
  const held = target.locator('#reports-item-held .cx-menu-badge');
  await expect(item(target, /^Held ?5$/)).toBeFocused();
  await expect(held).toHaveAttribute('data-tone', 'danger');
  expect(await violations(target)).toEqual([]);
});

test('setBadge changes and clears badges in an open menu and submenu, and the accessible name follows', async ({ page: target }) => {
  await openUi(target, page, `window.reports = CanopyX.menu('#reports');`);
  await open(target);
  await expect(item(target, /^All reports ?12$/)).toBeFocused();
  expect(await target.evaluate(() => reports.setBadge('all', 7, 'info'))).toBe(true);
  await expect(item(target, /^All reports ?7$/)).toBeFocused();
  await expect(target.locator('#reports-item-all .cx-menu-badge')).toHaveAttribute('data-tone', 'info');

  // Clearing removes the badge, so the name is the label alone.
  expect(await target.evaluate(() => reports.setBadge('failed', null))).toBe(true);
  await expect(target.locator('#reports-item-failed .cx-menu-badge')).toHaveCount(0);
  await expect(item(target, 'Failed')).toHaveAccessibleName('Failed');
  expect(await target.evaluate(() => reports.setBadge('failed', '', 'danger'))).toBe(true);
  await expect(target.locator('#reports-item-failed .cx-menu-badge')).toHaveCount(0);

  // Keyboard navigation and typeahead are unchanged.
  await target.keyboard.press('ArrowDown');
  await expect(item(target, 'Failed')).toBeFocused();
  await target.keyboard.press('End');
  await expect(item(target, /^More/)).toBeFocused();
  await target.keyboard.press('Home');
  await expect(item(target, /^All reports/)).toBeFocused();
  await target.keyboard.press('d');
  await expect(item(target, /^Drafts/)).toBeFocused();
  await target.keyboard.press('End');
  await target.keyboard.press('ArrowRight');
  await expect(item(target, /^Held ?1$/)).toBeFocused();

  expect(await target.evaluate(() => reports.setBadge('held', 9, 'none'))).toBe(true);
  await expect(item(target, /^Held ?9$/)).toBeFocused();
  await expect(target.locator('#reports-item-held .cx-menu-badge')).not.toHaveAttribute('data-tone', /.*/);
  expect(await target.evaluate(() => reports.setBadge('held', null))).toBe(true);
  await expect(item(target, 'Held')).toHaveAccessibleName('Held');
  await target.keyboard.press('ArrowDown');
  await expect(item(target, 'Archived')).toBeFocused();
  await target.keyboard.press('ArrowLeft');
  await expect(item(target, /^More/)).toBeFocused();
  expect(await violations(target)).toEqual([]);

  const errors = await target.evaluate(() => [[{}, undefined], [1, 'Bad tone'], [1, 'status-bg'], [NaN, undefined]].map(([badge, tone]) => {
    try { reports.setBadge('all', badge, tone); return 'accepted'; } catch (error) { return error.name; }
  }));
  expect(errors).toEqual(['TypeError', 'TypeError', 'TypeError', 'TypeError']);
  await expect(item(target, /^All reports ?7$/)).toBeVisible();
});

test('a growing badge keeps an open menu inside the viewport', async ({ page: target }) => {
  await target.setViewportSize({ width: 390, height: 844 });
  await target.emulateMedia({ reducedMotion: 'reduce' });
  await openUi(target, `
    <button type="button" id="reports-trigger" style="position:fixed;right:8px;bottom:42px">Reports</button>
    <div id="reports" data-cx-menu data-cx-trigger="reports-trigger" hidden>
      <button type="button" data-item-id="all" role="menuitem">
        <span class="cx-menu-label">Quarterly reports awaiting publication</span>
      </button>
    </div>`, `window.reports = CanopyX.menu('#reports');`);
  await open(target);
  const bounds = () => target.locator('#reports').evaluate(menu => {
    const { right, bottom } = menu.getBoundingClientRect();
    return { right: innerWidth - right, bottom: innerHeight - bottom };
  });
  const initial = await bounds();
  expect(initial.right).toBeGreaterThanOrEqual(7);
  expect(initial.bottom).toBeGreaterThanOrEqual(7);
  expect(await target.evaluate(() => reports.setBadge('all', '50 reports require review', 'danger'))).toBe(true);
  const updated = await bounds();
  expect(updated.right).toBeGreaterThanOrEqual(7);
  expect(updated.bottom).toBeGreaterThanOrEqual(7);
  await expect(item(target, /Quarterly reports awaiting publication.*50 reports require review/)).toBeFocused();
});

test('generated context menu items take a badge tone', async ({ page: target }) => {
  await openUi(target, '<div id="row" tabindex="0">Row</div>', `
    window.dispose = CanopyX.contextMenu('#row', [{ id: 'retry', label: 'Retry', badge: 2, badgeTone: 'danger' }, { id: 'skip', label: 'Skip', badge: 1 }]);
  `);
  await target.locator('#row').click({ button: 'right' });
  await expect(item(target, /^Retry ?2$/)).toBeVisible();
  await expect(item(target, /^Retry/).locator('.cx-menu-badge')).toHaveAttribute('data-tone', 'danger');
  await expect(item(target, /^Skip/).locator('.cx-menu-badge')).not.toHaveAttribute('data-tone', /.*/);
  expect(await violations(target)).toEqual([]);
  await target.keyboard.press('Escape');
  const error = await target.evaluate(async () => {
    window.dispose();
    const bad = CanopyX.contextMenu('#row', [{ id: 'retry', label: 'Retry', badge: 2, badgeTone: 'Bad tone' }]);
    await bad.ready;
    try { bad.open(null, document.querySelector('#row')); return 'accepted'; } catch (error) { return error.name; } finally { bad(); }
  });
  expect(error).toBe('TypeError');
  await expect(target.locator('[data-context-menu]')).toHaveCount(0);
});
