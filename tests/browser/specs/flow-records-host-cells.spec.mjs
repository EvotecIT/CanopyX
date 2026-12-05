// A host's message for one records cell (docs/flow.md#messages-for-one-cell) and hidden columns that travel with their
// rows (docs/flow.md#hidden-columns).
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const probes = {
  id: 'probes', type: 'records', label: 'Probes', columns: [
    { id: 'name', title: 'Name', key: true, required: true },
    { id: 'interval', title: 'Interval', type: 'number' },
    { id: 'zone', title: 'Zone', detail: true },
    { id: 'parameters', title: 'Parameters', hidden: true }
  ]
};
const stored = [
  { name: 'dns-a', interval: 30, zone: 'corp', parameters: { retries: [1, 2], type: 'Dns' } },
  { name: 'dns-forest', interval: 60, zone: 'forest', parameters: { retries: [], type: 'Dns' } }
];
const open = page => openFieldFlow(page, [probes], { parts: ['flow-records'], extra: { initial: { probes: stored } } });
const cell = (page, column, row) => page.getByRole('group', { name: 'Probes' }).locator('[aria-label="' + column + ', row ' + row + '"]');
const message = page => page.locator('[data-cx-field="probes"] .cx-flow-error');

test('an answer addresses a cell by its row key; the cell carries the message until the reader edits the field', async ({ page }) => {
  await page.addInitScript(() => {
    window.flowOptions = { onSubmit: () => ({ status: 'error', message: 'The settings were not applied.',
      cellErrors: [{ field: 'probes', row: { key: 'dns-forest' }, column: 'interval', message: 'Use at least 120 seconds.' },
        { field: 'probes', row: { key: 'dns-a' }, column: 'interval', message: 'Shown only after the first is fixed.' }] }) };
  });
  await open(page);
  await cell(page, 'Interval', 2).fill('90');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await page.getByRole('button', { name: 'Back' }).click();

  await expect(message(page)).toHaveText('Row 2: Use at least 120 seconds.');
  await expect(cell(page, 'Interval', 2)).toHaveAttribute('aria-invalid', 'true');
  await expect(cell(page, 'Interval', 1)).not.toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('group', { name: 'Probes' })).not.toHaveAttribute('aria-invalid', 'true');

  await cell(page, 'Interval', 2).fill('120');
  await expect(message(page)).toBeHidden();
  await expect(cell(page, 'Interval', 2)).not.toHaveAttribute('aria-invalid', 'true');
});

test('setFieldError puts a message on a detail cell by position, and on the whole field when the row is gone', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.flow.setFieldError('probes', 'Unknown zone.', { row: { index: 1 }, column: 'zone' }));
  await expect(message(page)).toHaveText('Row 2: Unknown zone.');
  const edit = page.getByRole('button', { name: 'Edit row 2' });
  await expect(edit).toHaveAttribute('aria-invalid', 'true');
  await edit.click();
  await expect(page.getByRole('dialog').getByLabel('Zone')).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  await page.evaluate(() => window.flow.setFieldError('probes', 'No such probe.', { row: { key: 'dns-gone' }, column: 'interval' }));
  await expect(message(page)).toHaveText('No such probe.');
  await expect(page.locator('[data-cx-field="probes"] [aria-invalid="true"]')).toHaveCount(1);
});

test('hidden cells travel with their rows through a new key and a move, never show, and a new row has none', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('group', { name: 'Probes' }).getByRole('columnheader')).toHaveText(['Name', 'Interval', 'Actions']);
  await cell(page, 'Name', 2).fill('dns-forest-root');
  await page.getByRole('button', { name: 'Remove row 1' }).click();
  await page.getByRole('button', { name: 'Add to Probes' }).click();
  await cell(page, 'Name', 2).fill('dns-new');
  const rows = (await page.evaluate(() => window.flow.getValues())).probes;
  expect(rows.map(row => [row.name, row.parameters])).toEqual([['dns-forest-root', { retries: [], type: 'Dns' }], ['dns-new', null]]);

  await page.getByRole('button', { name: 'Edit row 1' }).click();
  await expect(page.getByRole('dialog').getByText('Parameters')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.cx-flow-record-review')).not.toContainText('Parameters');
});
