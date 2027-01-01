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
const openStores = (page, rows = stored) => openFieldFlow(page, [stores], { parts: ['flow-records'], extra: { initial: { stores: rows } } });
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

test('record toggles distinguish an untouched empty cell from explicit true and false', async ({ page }) => {
  const toggles = { ...stores, columns: [
    { id: 'active', title: 'Active', type: 'toggle', required: true },
    { id: 'backup', title: 'Backup', type: 'toggle' }
  ] };
  await openFieldFlow(page, [toggles], { parts: ['flow-records'] });
  await page.getByRole('button', { name: 'Add to Stores' }).click();
  await expect(cell(page, 'Active')).toHaveJSProperty('indeterminate', true);
  expect((await values(page)).stores).toEqual([{ active: null, backup: null }]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="stores"] .cx-flow-error')).toHaveText('Row 1: Active is required.');

  await cell(page, 'Active').focus();
  await page.keyboard.press('Space');
  expect((await values(page)).stores).toEqual([{ active: true, backup: null }]);
  await page.keyboard.press('Space');
  expect((await values(page)).stores).toEqual([{ active: false, backup: null }]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="stores"] .cx-flow-error')).toBeHidden();
});

test('a row\'s details open, edit and close from the keyboard and return focus to the row', async ({ page }) => {
  const originalHosts = [' x ', '', 'a\nb'];
  await openStores(page, [{ ...stored[0], hosts: originalHosts }]);
  await expect(page.locator('.cx-flow-records-table th')).toHaveText(['Name', 'Hosts', 'Wait', 'Quota', 'Owner', 'Path', 'Actions']);
  const edit = page.getByRole('button', { name: 'Edit row 1' });
  await edit.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Row 1' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await expect(dialog.getByLabel('Notes')).toHaveValue('Fast disks');
  await expect(dialog.getByRole('textbox', { name: 'Quota' })).toHaveValue('1.5');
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

  // Escape asks before discarding what changed in the dialog.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Notes').fill('Discarded');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  expect((await values(page)).stores[0]).toMatchObject({ notes: 'Slow disks', hosts: originalHosts });

  // A detail that is not a value yet keeps the dialog open and says why.
  await page.keyboard.press('Enter');
  await dialog.getByRole('group', { name: 'Quota' }).getByRole('textbox').fill('lots');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.cx-flow-error').filter({ hasText: 'Quota must be a number.' })).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Quota' }).getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).press('Enter');
  await expect(edit).toBeFocused();
});

test('row details keep untouched cells and check the shape of changed values', async ({ page }) => {
  const hosts = [' x ', '', 'a\nb'];
  const fields = [{ id: 'stores', type: 'records', label: 'Stores', columns: [
    { id: 'title', title: 'Name' },
    { id: 'title-label', title: 'Hosts', type: 'list', detail: true, required: true },
    { id: 'quota', title: 'Quota', type: 'byteSize', detail: true }
  ] }];
  await openFieldFlow(page, fields, { parts: ['flow-records'] });
  const setRows = hosts => page.evaluate(hosts => window.flow.setValues({ stores: [{ title: 'Primary', 'title-label': hosts, quota: 1 }] }), hosts);
  await setRows([]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="stores"] .cx-flow-error')).toHaveText('Row 1: Hosts is required.');
  await setRows(hosts);

  const edit = page.getByRole('button', { name: 'Edit row 1' });
  await edit.click();
  const dialog = page.getByRole('dialog', { name: 'Row 1' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await dialog.getByRole('textbox', { name: 'Hosts' }).fill('discarded');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).press('Enter');
  expect((await values(page)).stores[0]['title-label']).toEqual(hosts);
  await edit.click();
  const quota = dialog.getByRole('textbox', { name: 'Quota' });
  await quota.fill('1.5');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(quota).toBeFocused();
  await expect(quota).toHaveAttribute('aria-invalid', 'true');
  await quota.fill('2');
  const hostList = dialog.getByRole('textbox', { name: 'Hosts' });
  await hostList.fill('');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(hostList).toHaveAccessibleDescription('Hosts is required.');
  await hostList.fill('x'.repeat(4097));
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(hostList).toBeFocused();
  await expect(hostList).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).press('Enter');
  await edit.click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Secondary');
  await dialog.getByRole('button', { name: 'Done' }).click();
  expect((await values(page)).stores).toEqual([{ title: 'Secondary', 'title-label': hosts, quota: 1 }]);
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

test('duration limits distinguish adjacent ticks for long intervals', async ({ page }) => {
  await openFieldFlow(page, [{ id: 'timeout', type: 'duration', label: 'Timeout', validation: { max: 'P20000D' } }]);
  await page.evaluate(() => window.flow.setValues({ timeout: 'P20000DT0.0000001S' }));
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="timeout"] .cx-flow-error')).toContainText('must be at most');
  await page.evaluate(() => window.flow.setValues({ timeout: 'P20000D' }));
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
});

test('host value and state updates can restore a held stored value', async ({ page }) => {
  await openFieldFlow(page, [{ id: 'retries', type: 'number', label: 'Retries', validation: { max: 10 } }], {
    extra: { initial: { retries: 25 } }, startValues: { retries: 4 }
  });
  const retries = page.getByLabel('Retries');
  await expect(retries).toHaveValue('4');
  await page.evaluate(() => window.flow.setValues({ retries: 25 }));
  await expect(retries).toHaveAttribute('readonly', '');
  await page.evaluate(async () => {
    window.flow.setValues({ retries: 5 });
    await window.flow.setState({ step: 'answers', values: { retries: 25 } });
  });
  await expect(retries).toHaveValue('25');
  await expect(retries).toHaveAttribute('readonly', '');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
});

test('a stored value outside its limits shows read-only with a note while the rest of the form works', async ({ page }) => {
  await openFieldFlow(page, [
    { id: 'retries', type: 'number', label: 'Retries', validation: { max: 10 } },
    { id: 'wait', type: 'duration', label: 'Wait', validation: { max: 'PT5M' } },
    { id: 'contacts', type: 'list', label: 'Contacts', validation: { item: 'email' } },
    { id: 'name', type: 'text', label: 'Name' }
  ], { extra: { initial: { retries: 25, wait: 'PT30M', contacts: [' a@example.com '], name: 'relay' } } });
  const retries = page.getByLabel('Retries');
  await expect(retries).toHaveAttribute('readonly', '');
  const note = page.locator('[data-cx-field="retries"] .cx-flow-held');
  await expect(note).toContainText('This saved value is outside the field\'s limits, so it is kept as it is. Retries must be at most 10.');
  await expect(retries).toHaveAccessibleDescription(/Retries must be at most 10\./);
  await expect(page.locator('[data-cx-field="wait"] .cx-flow-held')).toContainText('Wait must be at most 5 minutes.');
  const contact = page.locator('[data-cx-field="contacts"]').getByRole('textbox');
  await expect(contact).toHaveAttribute('readonly', '');
  await contact.press('Tab');
  await page.getByLabel('Name').fill('relay-2');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted)).toEqual([{ retries: 25, wait: 'PT30M', contacts: [' a@example.com '], name: 'relay-2' }]);

  // Changing the value makes it editable and checks it as usual.
  await openFieldFlow(page, [{ id: 'retries', type: 'number', label: 'Retries', validation: { max: 10 } }], { extra: { initial: { retries: 25 } } });
  await expect(page.getByRole('button', { name: 'Change value' })).toHaveAccessibleDescription(/Retries must be at most 10\./);
  await page.getByRole('button', { name: 'Change value' }).click();
  await expect(page.getByLabel('Retries')).toBeFocused();
  await expect(page.getByLabel('Retries')).not.toHaveAttribute('readonly', '');
  await expect(page.locator('.cx-flow-held')).toBeHidden();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByLabel('Retries').fill('30');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="retries"] .cx-flow-error')).toHaveText('Retries must be at most 10.');
  await page.getByLabel('Retries').fill('4');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted)).toEqual([{ retries: 4 }]);
});

test('a list with options is chosen with check boxes and shows a stored item outside them', async ({ page }) => {
  const field = { id: 'windows', type: 'records', label: 'Windows', columns: [{ id: 'name', title: 'Name' },
    { id: 'days', title: 'Days', type: 'list', detail: true, options: [{ value: 'Monday', label: 'Mon' }, { value: 'Tuesday', label: 'Tue' }, { value: 'Long', label: 'Maintenance'.repeat(12) }] }] };
  const days = page.getByRole('dialog').getByRole('group', { name: 'Days' });
  await openFieldFlow(page, [field], { parts: ['flow-records'], extra: { initial: { windows: [{ name: 'Patching', days: ['Tuesday'] }] } } });
  await page.getByRole('button', { name: /^Edit/ }).click();
  await expect(days.getByRole('checkbox')).toHaveCount(3);
  // A label without a place to break wraps inside the dialog, and its box keeps its size.
  expect(await page.getByRole('dialog').evaluate(dialog => dialog.scrollWidth - dialog.clientWidth)).toBe(0);
  expect(await days.getByRole('checkbox').evaluateAll(boxes => new Set(boxes.map(box => box.offsetWidth)).size)).toBe(1);
  await days.getByLabel('Mon').check();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  expect((await values(page)).windows[0].days).toEqual(['Monday', 'Tuesday']);

  const rows = [{ name: 'Patching', days: ['Someday', 'Monday'] }];
  await openFieldFlow(page, [field], { parts: ['flow-records'], extra: { initial: { windows: rows }, held: ['windows'] } });
  await page.locator('[data-cx-field="windows"] .cx-flow-records-edit').click();
  await expect(days.getByLabel('Someday')).toBeChecked();
  expect((await values(page)).windows).toEqual(rows);
});
