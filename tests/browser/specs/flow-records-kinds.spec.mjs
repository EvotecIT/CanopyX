// Records fields for settings editors (docs/flow.md#records-fields): list, duration and byte-size cells, a row's details dialog,
// a table that scrolls inside its field on a phone, durations with parts of a second, and stored values outside the limits.
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const stores = {
  id: 'stores', type: 'records', label: 'Stores', columns: [
    { id: 'name', title: 'Name', required: true },
    { id: 'hosts', title: 'Hosts', type: 'list' },
    { id: 'wait', title: 'Wait', type: 'duration' },
    { id: 'quota', title: 'Quota', type: 'byteSize', validation: { max: 1099511627776 } },
    { id: 'owner', title: 'Owner' },
    { id: 'path', title: 'Path' },
    { id: 'notes', title: 'Notes', detail: true },
    { id: 'tier', title: 'Tier', type: 'select', detail: true, options: [{ value: 'hot', label: 'Hot' }, { value: 'cold', label: 'Cold' }] }
  ]
};
const stored = [{ name: 'Primary', hosts: ['a.example.com', 'b.example.com'], wait: 'PT1.5S', quota: 1572864, owner: 'Ops', path: '/srv/primary', notes: 'Fast disks', tier: 'hot' }];
const openStores = page => openFieldFlow(page, [stores], { parts: ['flow-records'], extra: { initial: { stores: stored } } });
const values = page => page.evaluate(() => window.flow.getValues());
const cell = (page, column, row = 1) => page.getByRole('group', { name: 'Stores' }).locator('[aria-label="' + column + ', row ' + row + '"]');

for (const width of [390, 1440]) test(`the records table scrolls inside its field at ${width} pixels, never widening the page`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await openStores(page);
  const sizes = await page.evaluate(() => {
    const scroller = document.querySelector('.cx-flow-records-scroll');
    return { page: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth, inner: scroller.scrollWidth, outer: scroller.clientWidth };
  });
  expect(sizes.page).toBe(sizes.viewport);
  if (width === 390) expect(sizes.inner).toBeGreaterThan(sizes.outer);
});

test('list, duration and byte-size cells show stored values and edit them', async ({ page }) => {
  await openStores(page);
  await expect(cell(page, 'Hosts')).toHaveValue('a.example.com\nb.example.com');
  const wait = page.getByRole('group', { name: 'Wait, row 1' });
  await expect(wait.getByRole('textbox')).toHaveValue('1.5');
  await expect(wait.getByRole('combobox', { name: 'Unit' })).toHaveValue('seconds');
  const quota = page.getByRole('group', { name: 'Quota, row 1' });
  await expect(quota.getByRole('textbox')).toHaveValue('1.5');
  await expect(quota.getByRole('combobox', { name: 'Unit' }).locator('option:checked')).toHaveText('MB');
  // Untouched cells come back exactly as stored.
  expect((await values(page)).stores).toEqual(stored);

  await cell(page, 'Hosts').fill('c.example.com\n\n d.example.com ');
  await wait.getByRole('textbox').fill('2.25');
  await quota.getByRole('textbox').fill('2');
  await quota.getByRole('combobox', { name: 'Unit' }).selectOption({ label: 'GB' });
  await quota.getByRole('textbox').press('Tab');
  const row = (await values(page)).stores[0];
  expect(row).toMatchObject({ hosts: ['c.example.com', 'd.example.com'], wait: 'PT2.25S', quota: 2147483648, notes: 'Fast disks', tier: 'hot' });

  await cell(page, 'Hosts').fill('');
  await wait.getByRole('textbox').fill('');
  await quota.getByRole('textbox').fill('');
  await quota.getByRole('textbox').press('Tab');
  expect((await values(page)).stores[0]).toMatchObject({ hosts: null, wait: null, quota: null });
});

test('a row\'s details open, edit and close from the keyboard and return focus to the row', async ({ page }) => {
  await openStores(page);
  await expect(page.locator('.cx-flow-records-table th')).toHaveText(['Name', 'Hosts', 'Wait', 'Quota', 'Owner', 'Path', 'Actions']);
  const edit = page.getByRole('button', { name: 'Edit row 1' });
  await edit.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Row 1' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await expect(dialog.getByLabel('Notes')).toHaveValue('Fast disks');
  await expect(dialog.getByLabel('Tier').locator('option:checked')).toHaveText('Hot');
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('Hosts')).toBeFocused();
  await dialog.getByLabel('Notes').fill('Slow disks');
  await dialog.getByLabel('Name').fill('Secondary');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  expect((await values(page)).stores[0]).toMatchObject({ name: 'Secondary', notes: 'Slow disks', tier: 'hot', quota: 1572864 });
  await expect(cell(page, 'Name')).toHaveValue('Secondary');

  // Escape discards what changed in the dialog.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Notes').fill('Discarded');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  expect((await values(page)).stores[0].notes).toBe('Slow disks');

  // A detail that is not a value yet keeps the dialog open and says why.
  await page.keyboard.press('Enter');
  await dialog.getByRole('group', { name: 'Quota' }).getByRole('textbox').fill('lots');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.cx-flow-error').filter({ hasText: 'Quota must be a number.' })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Quota' }).getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
});

test('a duration with part of a second shows in seconds and submits as stored', async ({ page }) => {
  await openFieldFlow(page, [{ id: 'timeout', type: 'duration', label: 'Timeout' }, { id: 'name', type: 'text', label: 'Name' }], { extra: { initial: { timeout: 'PT1.5S', name: 'relay' } } });
  const timeout = page.getByRole('group', { name: 'Timeout' });
  await expect(timeout.getByRole('textbox')).toHaveValue('1.5');
  await expect(timeout.getByRole('combobox', { name: 'Unit' })).toHaveValue('seconds');
  await page.getByLabel('Name').fill('relay-2');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted)).toEqual([{ timeout: 'PT1.5S', name: 'relay-2' }]);
  await openFieldFlow(page, [{ id: 'timeout', type: 'duration', label: 'Timeout', units: ['seconds', 'minutes'] }]);
  await page.getByRole('group', { name: 'Timeout' }).getByRole('combobox', { name: 'Unit' }).selectOption('seconds');
  await page.getByRole('group', { name: 'Timeout' }).getByRole('textbox').fill('0.25');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.cx-flow-review')).toContainText('0.25 seconds');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted)).toEqual([{ timeout: 'PT0.25S' }]);
});

test('a stored value outside its limits shows read-only with a note while the rest of the form works', async ({ page }) => {
  await openFieldFlow(page, [
    { id: 'retries', type: 'number', label: 'Retries', validation: { max: 10 } },
    { id: 'wait', type: 'duration', label: 'Wait', validation: { max: 'PT5M' } },
    { id: 'name', type: 'text', label: 'Name' }
  ], { extra: { initial: { retries: 25, wait: 'PT30M', name: 'relay' } } });
  const retries = page.getByLabel('Retries');
  await expect(retries).toHaveAttribute('readonly', '');
  const note = page.locator('[data-cx-field="retries"] .cx-flow-held');
  await expect(note).toContainText('This saved value is outside the field\'s limits, so it is kept as it is. Retries must be at most 10.');
  await expect(retries).toHaveAccessibleDescription(/Retries must be at most 10\./);
  await expect(page.locator('[data-cx-field="wait"] .cx-flow-held')).toContainText('Wait must be at most 5 minutes.');
  await page.getByLabel('Name').fill('relay-2');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted)).toEqual([{ retries: 25, wait: 'PT30M', name: 'relay-2' }]);

  // Changing the value makes it editable and checks it as usual.
  await openFieldFlow(page, [{ id: 'retries', type: 'number', label: 'Retries', validation: { max: 10 } }], { extra: { initial: { retries: 25 } } });
  await expect(page.getByRole('button', { name: 'Change value' })).toHaveAccessibleDescription(/Retries must be at most 10\./);
  await page.getByRole('button', { name: 'Change value' }).click();
  await expect(page.getByLabel('Retries')).toBeFocused();
  await expect(page.getByLabel('Retries')).not.toHaveAttribute('readonly', '');
  await expect(page.locator('.cx-flow-held')).toBeHidden();
  await page.getByLabel('Retries').fill('30');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="retries"] .cx-flow-error')).toHaveText('Retries must be at most 10.');
  await page.getByLabel('Retries').fill('4');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted)).toEqual([{ retries: 4 }]);
});
