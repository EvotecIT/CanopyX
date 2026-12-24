// A select with more than 1,000 options is a combobox that searches them (docs/flow.md#fields). Apart from how it is drawn it
// works as the browser's own list does for a short one.
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';
import { serveGrid, assetView, cell } from './editing-support.mjs';

const options = Array.from({ length: 1500 }, (_, i) => ({ value: i, label: 'Server ' + String(i).padStart(4, '0') }));
const note = page => page.locator('.cx-editor-note'), rows = page => page.getByRole('listbox').getByRole('option');
const answer = page => page.evaluate(() => window.flow.getValues().server ?? null);
const openSelect = async (page, field = {}, settings) => {
  await openFieldFlow(page, [{ id: 'server', type: 'select', label: 'Server', options, ...field }, { id: 'after', type: 'text', label: 'After' }], settings);
  return page.getByRole('combobox', { name: /^Server/ });
};

test('a select with 1,500 options opens on every choice, searches them and opens again at the chosen one', async ({ page }) => {
  const input = await openSelect(page);
  await input.click();
  await expect(rows(page)).toHaveCount(101);
  await expect(rows(page).first()).toHaveText('(none)');
  await expect(note(page)).toHaveText('Showing 100 of 1,500. Type to search.');
  await input.fill('1444');
  await expect(rows(page)).toHaveText(['Server 1444']);
  await expect(note(page)).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('Server 1444');
  expect(await answer(page)).toBe(1444);
  await input.click();
  await expect(page.locator('[role=option][aria-selected=true]')).toHaveText('Server 1444');
  await expect(page.locator('[role=option][aria-selected=true]')).toBeInViewport();
  await expect(page.locator('[role=option][aria-selected=true]')).toHaveAttribute('aria-posinset', '1446');
});

test('every match can be reached by scrolling and with the arrow keys', async ({ page }) => {
  const input = await openSelect(page, { options: [...options, ...Array.from({ length: 150 }, (_, i) => ({ value: 'same' + i, label: 'Worker' }))] });
  await input.click();
  const list = page.locator('.cx-editor-list');
  await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(rows(page)).toHaveCount(201);
  await expect(note(page)).toHaveText('Showing 200 of 1,650. Type to search.');
  for (let more = 0; more < 20; more++) await list.evaluate(element => new Promise(resolve => { element.scrollTop = element.scrollHeight; requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await expect(rows(page)).toHaveCount(1651);
  await expect(note(page)).toBeHidden();
  // Labels can repeat, so only moving through the list tells these apart.
  await input.fill('worker');
  await expect(rows(page)).toHaveCount(100);
  for (let step = 0; step < 120; step++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  expect(await answer(page)).toBe('same120');
  // Opened at a choice far down, the list goes up as well.
  await input.click();
  for (let step = 0; step < 121; step++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  expect(await answer(page)).toBe(1499);
});

test('an exact label comes before the longer labels that contain it', async ({ page }) => {
  const input = await openSelect(page, { options: [...options, { value: 'exact', label: 'Server' }] });
  await input.fill('server');
  await page.keyboard.press('Tab');
  expect(await answer(page)).toBe('exact');
});

test('a value outside the list stays choosable after another was picked', async ({ page }) => {
  await serveGrid(page, { view: assetView({}, { status: { editor: { type: 'select', options } } }) });
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.beginEdit('a0', 'status'));
  const input = cell(page, 'a0', 5).getByRole('combobox');
  await expect(input).toHaveValue('In use');
  await input.fill('0042');
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('Server 0042');
  await input.fill('in use');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'a0', 5)).toContainText('In use');
});

test('a grid cell shows the label of its option and Escape brings it back', async ({ page }) => {
  await serveGrid(page, { view: assetView({}, { status: { editor: { type: 'select', options: [{ value: 'In use', label: 'Handed out' }, ...options] } } }) });
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.beginEdit('a0', 'status'));
  const input = cell(page, 'a0', 5).getByRole('combobox');
  await expect(input).toHaveValue('Handed out');
  await input.fill('Server');
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('Handed out');
  await expect(page.locator('.cx-editor-list')).toBeHidden();
});

test('a grid choice with a blank label keeps its value', async ({ page }) => {
  await serveGrid(page, { view: assetView({}, { status: { editor: { type: 'select', options: [{ value: 'blank', label: ' ' }, ...options] } } }) });
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.beginEdit('a0', 'status'));
  const input = cell(page, 'a0', 5).getByRole('combobox');
  // The stored value and the choice without one come first.
  await input.click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(input).toHaveAttribute('placeholder', '');
  await page.keyboard.press('Enter');
  await expect(input).toHaveCount(0);
  expect(await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.getChanges().find(change => change.id === 'a0').values.status)).toBe('blank');
});

test('Escape brings back the answer from before a search that typed another whole label', async ({ page }) => {
  const input = await openSelect(page, { default: 7 });
  await input.fill('Server 0042');
  await expect.poll(() => answer(page)).toBe(42);
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('Server 0007');
  await expect.poll(() => answer(page)).toBe(7);
  // Leaving the box or Enter takes the typed choice, so a later Escape goes back to that one.
  for (const [value, commit] of [[42, () => page.getByRole('textbox', { name: /^After/ }).click()], [43, () => page.keyboard.press('Enter')]]) {
    await input.fill('Server 00' + value);
    await commit();
    await input.fill('Server 0099');
    await page.keyboard.press('Escape');
    await expect(input).toHaveValue('Server 00' + value);
    await expect.poll(() => answer(page)).toBe(value);
  }
});

test('an emptied box has no value and later opens without the old one', async ({ page }) => {
  const input = await openSelect(page, { default: 7 });
  await input.fill('');
  await page.keyboard.press('Tab');
  await expect.poll(() => answer(page)).toBe(null);
  await input.click();
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('');
  expect(await answer(page)).toBe(null);
});

test('a disabled choice shows its reason and cannot be taken', async ({ page }) => {
  const input = await openSelect(page, { required: true, options: [{ value: 'off', label: 'Server off', disabledReason: 'Being replaced' }, ...options] });
  await input.fill('server');
  const off = rows(page).first();
  await expect(off).toHaveText('Server offBeing replaced');
  await expect(off).toHaveAttribute('aria-disabled', 'true');
  await off.click({ force: true });
  await expect(input).toHaveValue('server');
  await page.keyboard.press('Enter');
  expect(await answer(page)).toBe(0);
  // A required select that has a value offers no choice without one.
  await openSelect(page, { required: true, default: 3 });
  await input.click();
  await expect(rows(page).first()).toHaveText('Server 0000');
});

test('the list opens above a box at the bottom of the window', async ({ page }) => {
  await openFieldFlow(page, [...Array.from({ length: 6 }, (_, i) => ({ id: 'f' + i, type: 'text', label: 'Before ' + i })), { id: 'server', type: 'select', label: 'Server', options }]);
  const input = page.getByRole('combobox', { name: /^Server/ });
  const at = await input.boundingBox();
  await page.setViewportSize({ width: 1000, height: Math.ceil(at.y + at.height + 90) });
  await input.click();
  const box = await input.boundingBox(), list = await page.locator('.cx-editor-list').boundingBox();
  expect(list.y + list.height).toBeLessThanOrEqual(box.y);
});

test('a records column takes the same long list', async ({ page }) => {
  await openFieldFlow(page, [{ id: 'rows', type: 'records', label: 'Rows', columns: [{ id: 'server', title: 'Server', type: 'select', options }], default: [{ server: 7 }] }], { parts: ['flow-records'] });
  const input = page.getByRole('combobox', { name: /^Server/ });
  await expect(input).toHaveValue('Server 0007');
  await input.fill('0042');
  await expect(page.getByRole('option')).toHaveText(['Server 0042']);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.flow.getValues().rows)).toEqual([{ server: 42 }]);
});
