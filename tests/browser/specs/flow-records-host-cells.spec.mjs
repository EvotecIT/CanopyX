// A host's message for one records cell (docs/flow.md#messages-for-one-cell) and hidden columns that travel with their
// rows (docs/flow.md#hidden-columns).
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const probes = {
  id: 'probes', type: 'records', label: 'Probes', columns: [
    { id: 'name', title: 'Name', key: true, required: true },
    { id: 'interval', title: 'Interval', type: 'number' },
    { id: 'zone', title: 'Zone', detail: true },
    { id: 'parameters', title: 'Parameters', hidden: true, required: false }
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

test('a key finds the row with that very key before a row whose key only reads the same', async ({ page }) => {
  const levels = { id: 'levels', type: 'records', label: 'Levels', columns: [
    { id: 'level', title: 'Level', type: 'select', key: true, options: [{ value: '1', label: 'Text one' }, { value: 1, label: 'Number one' }] },
    { id: 'note', title: 'Note' }] };
  await openFieldFlow(page, [levels], { parts: ['flow-records'], extra: { initial: { levels: [{ level: '1', note: 'a' }, { level: 1, note: 'b' }] } } });
  const levelMessage = page.locator('[data-cx-field="levels"] .cx-flow-error');
  await page.evaluate(() => window.flow.setFieldError('levels', 'The number.', { row: { key: 1 }, column: 'note' }));
  await expect(levelMessage).toHaveText('Row 2: The number.');
  await page.evaluate(() => window.flow.setFieldError('levels', 'The text.', { row: { key: '1' }, column: 'note' }));
  await expect(levelMessage).toHaveText('Row 1: The text.');
});

test('a check takes down only the cell message it put up', async ({ page }) => {
  await page.addInitScript(() => {
    window.checkAnswer = { status: 'fail', message: 'A probe failed.', cellErrors: [{ field: 'probes', row: { index: 0 }, column: 'interval', message: 'Too short.' }] };
    window.flowOptions = { hooks: { check: async () => window.checkAnswer } };
  });
  await openFieldFlow(page, [probes], { parts: ['flow-host', 'flow-records', 'flow-checks'], extra: { initial: { probes: stored }, steps: [
    { id: 'answers', title: 'Answers', fields: [probes], checks: [{ id: 'probe', label: 'Test probes', fields: ['probes'] }] }, { id: 'review', type: 'review' }] } });
  await page.evaluate(() => window.flow.runCheck('probe'));
  await expect(message(page)).toHaveText('Row 1: Too short.');
  await page.evaluate(() => window.flow.setFieldError('probes', 'Unknown zone.', { row: { index: 1 }, column: 'zone' }));
  await page.evaluate(() => { window.checkAnswer = { status: 'pass', message: 'Every probe answered.' }; return window.flow.runCheck('probe'); });
  await expect(message(page)).toHaveText('Row 2: Unknown zone.');

  await page.evaluate(() => { window.checkAnswer = { status: 'fail', message: 'A probe failed.', cellErrors: [{ field: 'probes', row: { index: 0 }, column: 'interval', message: 'Too short.' }] }; return window.flow.runCheck('probe'); });
  await expect(message(page)).toHaveText('Row 1: Too short.');
  await page.evaluate(() => { window.checkAnswer = { status: 'pass', message: 'Every probe answered.' }; return window.flow.runCheck('probe'); });
  await expect(message(page)).toBeHidden();

  // The host puts up the same text for another cell of the same row; the check's next pass leaves it.
  await page.evaluate(() => { window.checkAnswer = { status: 'fail', message: 'A probe failed.', cellErrors: [{ field: 'probes', row: { index: 0 }, column: 'interval', message: 'Too short.' }] }; return window.flow.runCheck('probe'); });
  await page.evaluate(() => window.flow.setFieldError('probes', 'Too short.', { row: { index: 0 }, column: 'name' }));
  await page.evaluate(() => { window.checkAnswer = { status: 'pass', message: 'Every probe answered.' }; return window.flow.runCheck('probe'); });
  await expect(message(page)).toHaveText('Row 1: Too short.');
  await expect(cell(page, 'Name', 1)).toHaveAttribute('aria-invalid', 'true');
});

test('a host message for a cell of a row whose dialog is open shows in the dialog and leaves with it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Edit row 2' }).click();
  const dialog = page.getByRole('dialog');
  await page.evaluate(() => window.flow.setFieldError('probes', 'Unknown zone.', { row: { index: 1 }, column: 'zone' }));
  await expect(dialog.getByLabel('Zone')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.locator('.cx-flow-error:visible')).toHaveText('Unknown zone.');
  await page.evaluate(() => window.flow.setFieldError('probes', 'Row 1 only.', { row: { index: 0 }, column: 'zone' }));
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
  await expect(dialog.locator('.cx-flow-error:visible')).toHaveCount(0);
  await page.evaluate(() => window.flow.setFieldError('probes', 'Unknown zone.', { row: { index: 1 }, column: 'zone' }));
  await page.evaluate(() => window.flow.setFieldError('probes', null));
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
});

test('a check whose cell message hides a secret past its display length is refused whole', async ({ page }) => {
  await page.addInitScript(() => {
    window.flowOptions = { hooks: { check: async (id, values, context) => ({ status: 'fail', message: 'A probe failed.',
      cellErrors: [{ field: 'probes', row: { index: 0 }, column: 'interval', message: 'x'.repeat(995) + context.secret('token') }] }) } };
  });
  const token = { id: 'token', type: 'secret', label: 'Token' };
  await openFieldFlow(page, [probes, token], { parts: ['flow-host', 'flow-records', 'flow-checks'], extra: { initial: { probes: stored }, steps: [
    { id: 'answers', title: 'Answers', fields: [probes, token], checks: [{ id: 'probe', label: 'Test probes', fields: ['probes', 'token'] }] }, { id: 'review', type: 'review' }] } });
  await page.locator('[data-cx-field="token"] input').fill('pA55word!');
  const result = await page.evaluate(() => window.flow.runCheck('probe'));
  expect(result).toMatchObject({ status: 'fail' });
  expect(result.message).not.toBe('A probe failed.');
  await expect(page.locator('#host')).not.toContainText('pA55w');
});

test('a hidden cell keeps an empty text a host set, when the rest of the row goes back to the stored one', async ({ page }) => {
  const field = { id: 'probes', type: 'records', label: 'Probes', columns: [
    { id: 'name', title: 'Name', key: true },
    { id: 'targets', title: 'Targets', type: 'records', detail: true, columns: [{ id: 'host', title: 'Host' }] },
    { id: 'parameters', title: 'Parameters', hidden: true }] };
  await openFieldFlow(page, [field], { parts: ['flow-records'], extra: { initial: { probes: [{ name: 'a', targets: [], parameters: null }] } } });
  await page.evaluate(() => window.flow.setValues({ probes: [{ name: 'b', targets: [], parameters: '' }] }));
  await cell(page, 'Name', 1).fill('a');
  expect((await page.evaluate(() => window.flow.getValues())).probes[0].parameters).toBe('');
});

test('a row dialog shows the reader\'s own message again when a host message on the same cell leaves', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Edit row 2' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  const local = await dialog.locator('.cx-flow-error:visible').textContent();
  await page.evaluate(() => window.flow.setFieldError('probes', 'Taken.', { row: { index: 1 }, column: 'name' }));
  await expect(dialog.locator('.cx-flow-error:visible')).toHaveText('Taken.');
  await page.evaluate(() => window.flow.setFieldError('probes', null));
  await expect(dialog.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.locator('.cx-flow-error:visible')).toHaveText(local);
});

test('a hidden cell set to null stays apart from one the stored row leaves out', async ({ page }) => {
  const field = { id: 'probes', type: 'records', label: 'Probes', columns: [
    { id: 'name', title: 'Name', key: true },
    { id: 'targets', title: 'Targets', type: 'records', detail: true, columns: [{ id: 'host', title: 'Host' }] },
    { id: 'parameters', title: 'Parameters', hidden: true }] };
  await openFieldFlow(page, [field], { parts: ['flow-records'], extra: { initial: { probes: [{ name: 'a', targets: [] }] } } });
  await page.evaluate(() => window.flow.setValues({ probes: [{ name: 'b', targets: [], parameters: null }] }));
  await cell(page, 'Name', 1).fill('a');
  expect(Object.hasOwn((await page.evaluate(() => window.flow.getValues())).probes[0], 'parameters')).toBe(true);
});

test('a host message keeps its cell in a row dialog through a Done the reader\'s own issue stops', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Edit row 2' }).click();
  const dialog = page.getByRole('dialog');
  await page.evaluate(() => window.flow.setFieldError('probes', 'Unknown zone.', { row: { index: 1 }, column: 'zone' }));
  await dialog.getByLabel('Name').fill('');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByLabel('Zone')).toHaveAttribute('aria-invalid', 'true');
});

test('a host message marks its cell while another cell holds input it can\'t read', async ({ page }) => {
  const field = { id: 'stores', type: 'records', label: 'Stores', columns: [
    { id: 'name', title: 'Name', key: true }, { id: 'quota', title: 'Quota', type: 'byteSize' }] };
  await openFieldFlow(page, [field], { parts: ['flow-records'], extra: { initial: { stores: [{ name: 'a', quota: 1024 }, { name: 'b', quota: 2048 }] } } });
  const quota = page.getByRole('group', { name: 'Quota, row 1' });
  await quota.getByRole('textbox').fill('0.5');
  await quota.getByRole('combobox', { name: 'Unit' }).selectOption({ index: 0 });
  await quota.getByRole('textbox').press('Tab');
  await page.evaluate(() => window.flow.setFieldError('stores', 'Taken.', { row: { index: 1 }, column: 'name' }));
  await expect(page.getByRole('group', { name: 'Stores' }).locator('[aria-label="Name, row 2"]')).toHaveAttribute('aria-invalid', 'true');
});
