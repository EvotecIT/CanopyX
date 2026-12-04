// A records field fits the width it is given: inputs fill their columns, a row's summary wraps under its buttons, and the
// table scrolls only when its columns' minimums do not fit, with a shaded edge on the side that has more.
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const shares = { id: 'shares', type: 'records', label: 'Share pairs', columns: [
  { id: 'name', title: 'Name', width: 130 }, { id: 'source', title: 'Source folder', width: 150 },
  { id: 'destination', title: 'Destination folder', width: 150 },
  { id: 'permissions', title: 'Folder permissions', type: 'records', detail: true, columns: [{ id: 'identity', title: 'Identity' }] }
] };
const members = count => Array.from({ length: count }, (_, index) => ({ identity: 'EXAMPLE\\Group ' + index }));
const stored = [
  { name: 'Finance', source: '\\\\files\\finance\\incoming', destination: '\\\\archive\\finance\\incoming', permissions: members(12) },
  { name: 'Human resources', source: '\\\\files\\hr\\incoming', destination: '\\\\archive\\hr\\incoming', permissions: members(1) }
];

/** Opens the field inside a page column of the given width, as a settings editor places it. */
async function openAt(page, width) {
  await page.setViewportSize({ width, height: 800 });
  await openFieldFlow(page, [shares], { parts: ['flow-records'], startValues: { shares: stored } });
}

const measure = page => page.locator('.cx-flow-records-scroll').evaluate(scroll => {
  const box = scroll.getBoundingClientRect(), frame = scroll.parentElement;
  const visible = element => { const rect = element.getBoundingClientRect(); return rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5; };
  const edge = side => { const element = frame.querySelector('.cx-flow-records-edge-' + side); return !element.hidden && getComputedStyle(element).display !== 'none'; };
  return {
    width: scroll.clientWidth, overflow: scroll.scrollWidth - scroll.clientWidth,
    actionsVisible: [...scroll.querySelectorAll('tbody .cx-flow-records-actions')].map(cell => [...cell.querySelectorAll('button:not([hidden])')].every(visible)),
    // Text inputs take their cell's width, less the cell's end padding.
    inputsFill: [...scroll.querySelectorAll('tbody input.cx-flow-input')].every(input => {
      const cell = input.closest('td'), padding = parseFloat(getComputedStyle(cell).paddingInlineEnd);
      return Math.abs(input.getBoundingClientRect().width - (cell.getBoundingClientRect().width - padding)) < 1;
    }),
    summaries: [...scroll.querySelectorAll('.cx-flow-records-summary:not([hidden])')].map(summary => summary.textContent),
    focusable: scroll.tabIndex === 0 && scroll.getAttribute('role') === 'region' && !!scroll.getAttribute('aria-label'),
    edges: { start: edge('start'), end: edge('end') }
  };
});

test('a records field with three text columns and row actions fits about 570 pixels without scrolling', async ({ page }) => {
  await openAt(page, 640);
  // Narrow the page column until the field's scroll box is 570 pixels wide.
  await page.locator('main').evaluate(main => {
    const scroll = main.querySelector('.cx-flow-records-scroll');
    main.style.maxWidth = main.getBoundingClientRect().width - scroll.getBoundingClientRect().width + 570 + 'px';
  });
  const layout = await measure(page);
  expect(layout.width).toBe(570);
  expect(layout.overflow).toBe(0);
  expect(layout.actionsVisible).toEqual([true, true]);
  expect(layout.inputsFill).toBe(true);
  expect(layout.summaries).toEqual(['Folder permissions: 12 rows', 'Folder permissions: 1 row']);
  expect(layout.edges).toEqual({ start: false, end: false });
});

test('on a 390 pixel phone the records table scrolls in a labelled region with a shaded edge on the side that has more', async ({ page }) => {
  await openAt(page, 390);
  const scroll = page.locator('.cx-flow-records-scroll');
  const layout = await measure(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  // The three columns' minimums alone are wider than the phone.
  expect(layout.overflow).toBeGreaterThan(0);
  expect(layout.focusable).toBe(true);
  await expect.poll(async () => (await measure(page)).edges).toEqual({ start: false, end: true });
  await scroll.evaluate(element => { element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2; });
  await expect.poll(async () => (await measure(page)).edges).toEqual({ start: true, end: true });
  await scroll.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await expect.poll(async () => (await measure(page)).edges).toEqual({ start: true, end: false });
  expect((await measure(page)).actionsVisible).toEqual([true, true]);
});

test('the edge follows the scroll direction in a right-to-left page', async ({ page }) => {
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.dir = 'rtl'; }, { once: true }));
  await openAt(page, 390);
  const scroll = page.locator('.cx-flow-records-scroll');
  expect((await measure(page)).overflow).toBeGreaterThan(0);
  await expect.poll(async () => (await measure(page)).edges).toEqual({ start: false, end: true });
  await scroll.evaluate(element => { element.scrollLeft = -element.scrollWidth; });
  await expect.poll(async () => (await measure(page)).edges).toEqual({ start: true, end: false });
});
