// A select with more than 1,000 options is a combobox that searches them (docs/flow.md#fields).
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const options = Array.from({ length: 1500 }, (_, i) => ({ value: i, label: 'Server ' + String(i).padStart(4, '0') }));

test('a select with 1,500 options opens on the first ones, searches the rest and keeps its number value', async ({ page }) => {
  await openFieldFlow(page, [{ id: 'server', type: 'select', label: 'Server', options }]);
  const input = page.getByRole('combobox', { name: /^Server/ }), list = page.getByRole('listbox');
  await input.click();
  await expect(list.getByRole('option')).toHaveCount(100);
  await expect(page.locator('.cx-editor-note')).toHaveText('Showing 100 of 1,500. Type to search.');
  await input.fill('1444');
  await expect(list.getByRole('option')).toHaveText(['Server 1444']);
  await expect(page.locator('.cx-editor-note')).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(input).toHaveValue('Server 1444');
  expect(await page.evaluate(() => window.flow.getValues().server)).toBe(1444);
  // The chosen option does not narrow the list the next time it opens.
  await input.click();
  await expect(list.getByRole('option')).toHaveCount(100);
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
