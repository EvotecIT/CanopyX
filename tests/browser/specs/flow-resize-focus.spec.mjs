import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

// Crossing the phone width moves the whole form between layouts. The control with focus stays focused, its field is not
// treated as left, and nothing fails or loses a value.
const detail = { id: 'note', title: 'Note', detail: true };
const rows = { id: 'rows', type: 'records', label: 'Rows', columns: [...['a', 'b', 'c', 'd', 'e'].map(id => ({ id, title: 'Column ' + id.toUpperCase(), required: id === 'a' })), detail] };
const initial = { rows: [{ a: 'one', b: 'b', c: 'c', d: 'd', e: 'e', note: 'n' }, { a: 'two', b: 'b', c: 'c', d: 'd', e: 'e', note: 'n' }], name: 'Anna' };
const fields = [{ id: 'name', type: 'text', label: 'Name', required: true }, { id: 'kind', type: 'select', label: 'Kind', options: [{ value: 'x' }, { value: 'y' }] }, rows];
const controls = {
  "a row's Edit button after its dialog": async page => {
    await page.getByRole('button', { name: 'Edit row 1', exact: true }).click();
    await page.keyboard.press('Escape');
    return page.getByRole('button', { name: 'Edit row 1', exact: true });
  },
  'a text field': async page => { const input = page.getByRole('textbox', { name: 'Name', exact: true }); await input.focus(); return input; },
  'a record cell': async page => { const input = page.getByRole('textbox', { name: 'Column B, row 2' }); await input.focus(); return input; },
  'a select': async page => { const input = page.getByRole('combobox', { name: 'Kind' }); await input.focus(); return input; },
  'Next': async page => { const next = page.getByRole('button', { name: 'Next' }); await next.focus(); return next; }
};
for (const [name, focus] of Object.entries(controls)) test(`resizing across the phone width keeps focus on ${name}`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => { if (!/ResizeObserver loop/.test(error.message)) errors.push(error.message); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFieldFlow(page, fields, { parts: ['flow-records'], extra: { initial } });
  const control = await focus(page);
  await expect(control).toBeFocused();
  const before = await page.evaluate(() => JSON.stringify(window.flow.getValues()));
  for (const width of [390, 1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.cx-flow-layout')).toHaveClass(width < 640 ? /cx-flow-stack/ : /cx-flow-horizontal/);
    expect(errors).toEqual([]);
    await expect(control).toBeFocused();
    await expect(page.locator('.cx-flow-main')).toHaveCount(1);
  }
  expect(await page.evaluate(() => JSON.stringify(window.flow.getValues()))).toBe(before);
  expect(await page.evaluate(() => window.flow.isDirty())).toBe(false);
  await expect(page.locator('.cx-flow-error:not([hidden])')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('resizing with an emptied required field in focus checks it only when the reader leaves it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => { if (!/ResizeObserver loop/.test(error.message)) errors.push(error.message); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFieldFlow(page, fields, { parts: ['flow-records'], extra: { initial } });
  const input = page.getByRole('textbox', { name: 'Name', exact: true });
  await input.fill('');
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.locator('.cx-flow-layout')).toHaveClass(/cx-flow-stack/);
  await expect(input).toBeFocused();
  await expect(page.locator('.cx-flow-error:not([hidden])')).toHaveCount(0);
  await input.press('Tab');
  await expect(page.locator('.cx-flow-error:not([hidden])')).toHaveText(['Name is required.']);
  expect(await page.evaluate(() => window.flow.getValues().name)).toBeNull();
  expect(errors).toEqual([]);
});
