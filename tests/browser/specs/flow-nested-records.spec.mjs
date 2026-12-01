import { test, expect } from '@playwright/test';
import { documentOf, mountRuntime } from './flow-host-regression-support.mjs';
import { openFieldFlow } from './flow-page-support.mjs';

const permissions = {
  id: 'permissions', title: 'Permissions', type: 'records', detail: true, maxItems: 3,
  columns: [
    { id: 'identity', title: 'Identity', required: true },
    { id: 'rights', title: 'Rights' },
    { id: 'type', title: 'Type', type: 'select', options: [{ value: 'allow', label: 'Allow' }, { value: 'deny', label: 'Deny' }] }
  ]
};
const shares = { id: 'shares', type: 'records', label: 'Share pairs', path: 'folders.shares',
  columns: [{ id: 'share', title: 'Share' }, permissions] };
const finance = { identity: 'Finance', rights: 'Read', type: 'allow' };
const guests = { identity: 'Guests', rights: 'Write', type: 'deny' };
const rows = items => [{ share: 'Reports', permissions: items }];
const values = page => page.evaluate(() => window.flow.getValues());
const outer = page => page.getByRole('dialog', { name: 'Row 1', exact: true });
const child = (page, row) => page.getByRole('dialog', { name: 'Permissions, row ' + row });
const edit = host => host.getByRole('button', { name: 'Edit row 1', exact: true });
const done = host => host.getByRole('button', { name: 'Done', exact: true });
const add = host => host.getByRole('button', { name: 'Add row', exact: true });
const submit = async page => {
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.proposals.length)).toBe(1);
  return page.evaluate(() => window.proposals[0]);
};
async function open(page, initialRows, { held = false, field = shares } = {}) {
  await page.addInitScript(() => {
    window.proposals = []; window.cspViolations = [];
    document.addEventListener('canopyx:flowSubmit', event => window.proposals.push(event.detail));
    document.addEventListener('securitypolicyviolation', event => window.cspViolations.push(event.effectiveDirective));
  });
  await openFieldFlow(page, [field], { parts: ['flow-records'], strictCsp: true,
    extra: { initial: { shares: initialRows }, ...(held ? { held: ['shares'] } : {}) } });
}

for (const [theme, width] of [['light', 1440], ['dark', 390]]) {
  test(`nested rows edit and reorder from the keyboard under strict CSP (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width, height: 844 });
    await page.context().route('**/*', route => route.request().url().startsWith('https://canopyx.test/') ? route.fallback() : route.abort());
    await open(page, rows([finance, guests]));
    await expect(page.getByText('Permissions: 2 rows')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Permissions' })).toHaveCount(0);
    const parentEdit = edit(page);
    await parentEdit.press('Enter');
    const dialog = outer(page), nested = dialog.getByRole('group', { name: 'Permissions' });
    await expect(dialog.getByRole('textbox', { name: 'Share' })).toBeFocused();
    await expect(nested.getByRole('cell', { name: 'Finance' })).toBeVisible();
    await expect(add(nested)).toHaveText('+ Add row');
    await expect(nested.getByRole('button', { name: 'Move row 1 up' })).toBeDisabled();

    await edit(nested).press('Enter');
    const first = child(page, 1);
    await expect(first.getByRole('textbox', { name: 'Identity' })).toBeFocused();
    await first.getByRole('textbox', { name: 'Rights' }).fill('Discarded');
    await page.keyboard.press('Escape');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).press('Enter');
    await expect(first).toHaveCount(0);
    await expect(edit(nested)).toBeFocused();
    await expect(nested.getByRole('cell', { name: 'Read', exact: true })).toBeVisible();

    await add(nested).press('Enter');
    await child(page, 3).getByRole('button', { name: 'Cancel' }).click();
    await expect(add(nested)).toBeFocused();

    await add(nested).press('Enter');
    const third = child(page, 3), identity = third.getByRole('textbox', { name: 'Identity' });
    await identity.press('Enter');
    await expect(identity).toHaveAccessibleDescription('Identity is required.');
    await expect(identity).toBeFocused();
    await identity.fill('x'.repeat(4097));
    await identity.press('Enter');
    await expect(identity).toHaveAccessibleDescription('Identity allows at most 4096 characters.');
    await identity.fill('Operations');
    await third.getByRole('textbox', { name: 'Rights' }).fill('Modify');
    await third.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Allow' });
    await done(third).press('Enter');
    await expect(third).toHaveCount(0);
    await expect(add(nested)).toBeDisabled();
    await expect(nested.getByRole('button', { name: 'Edit row 3' })).toBeFocused();
    await nested.getByRole('button', { name: 'Move row 3 up' }).press('Enter');
    await expect(nested.getByRole('status').filter({ hasText: 'Moved to row 2.' })).toHaveCount(1);
    await expect(nested.getByRole('button', { name: 'Move row 2 up' })).toBeFocused();
    await page.keyboard.press('Enter');
    await nested.getByRole('button', { name: 'Move row 2 down' }).press('Space');
    await nested.getByRole('button', { name: 'Remove row 3' }).press('Enter');
    await expect(nested.getByRole('button', { name: 'Edit row 2' })).toBeFocused();
    expect((await values(page)).shares).toEqual(rows([finance, guests]));

    await done(dialog).press('Enter');
    await expect(parentEdit).toBeFocused();
    const expected = rows([{ identity: 'Operations', rights: 'Modify', type: 'allow' }, guests]);
    expect((await values(page)).shares).toEqual(expected);
    await parentEdit.press('Enter');
    await nested.getByRole('button', { name: 'Remove row 2' }).press('Enter');
    await page.keyboard.press('Escape');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).press('Enter');
    await expect(parentEdit).toBeFocused();
    expect((await values(page)).shares).toEqual(expected);
    const proposal = await submit(page);
    expect(proposal.values.shares).toEqual(expected);
    expect(proposal.changes).toEqual([{ field: 'shares', path: 'folders.shares', from: rows([finance, guests]), to: expected }]);
    expect(proposal.patch).toEqual([{ op: 'replace', path: '/folders/shares', value: expected }]);
    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
  });
}

test('an over-limit nested list stays read-only until Change value and can be corrected', async ({ page }) => {
  const retired = { identity: 'Legacy', rights: 'Read', type: 'retired' };
  const initial = [finance, guests, finance, retired];
  await open(page, rows(initial), { held: true });
  await expect(page.getByText(/This saved value.*Row 1: Permissions allows at most 3/)).toBeVisible();
  await expect(page.getByText('Permissions: 4 rows')).toBeVisible();
  await edit(page).click();
  const dialog = outer(page), nested = dialog.getByRole('group', { name: 'Permissions' });
  await expect(nested.getByRole('cell', { name: 'retired' })).toBeVisible();
  await expect(nested.getByRole('button')).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Share' }).press('Tab');
  await expect(nested.getByRole('region', { name: 'Permissions' })).toBeFocused();
  await done(dialog).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Change value' }).click();
  await edit(page).click();
  await expect(add(nested)).toBeDisabled();
  await nested.getByRole('button', { name: 'Edit row 4' }).click();
  const fourth = child(page, 4), type = fourth.getByRole('combobox', { name: 'Type' });
  await done(fourth).click();
  await expect(type).toHaveAccessibleDescription('Choose Type from the list.');
  await type.selectOption({ label: 'Deny' });
  await done(fourth).click();
  await done(dialog).click();
  await expect(nested).toHaveAccessibleDescription('Permissions allows at most 3.');
  await expect(nested).toBeFocused();
  await nested.getByRole('button', { name: 'Remove row 4' }).click();
  await done(dialog).click();
  await expect(page.getByText('Permissions: 3 rows')).toBeVisible();
  expect((await submit(page)).values.shares).toEqual(rows([finance, guests, finance]));
});

test('undoing a nested reorder preserves omitted and empty parent cells', async ({ page }) => {
  const field = { ...shares, columns: [...shares.columns, { id: 'path', title: 'Path' }, { id: 'notes', title: 'Notes' }] };
  const permissions = [finance, guests, finance, guests], initial = [{ ...rows(permissions)[0], path: '' }];
  await open(page, initial, { held: true, field });
  await page.getByRole('button', { name: 'Change value' }).click();
  await edit(page).click();
  const dialog = outer(page), nested = dialog.getByRole('group', { name: 'Permissions' });
  await nested.getByRole('button', { name: 'Move row 1 down' }).click();
  await nested.getByRole('button', { name: 'Move row 2 up' }).click();
  await done(dialog).click();
  await expect(dialog).toHaveCount(0);
  const proposal = await submit(page);
  expect(proposal.values.shares).toEqual(initial);
  expect(proposal.changes).toEqual([]);
  expect(proposal.patch).toEqual([]);
});

test('numeric stepping and explicitly empty select options survive nested row editing', async ({ page }) => {
  const type = { ...permissions.columns[2], options: [...permissions.columns[2].options, { value: '', label: 'Inherit' }] };
  const column = { ...permissions, columns: [...permissions.columns.slice(0, 2), type, { id: 'priority', title: 'Priority', type: 'number' }] };
  const field = { ...shares, columns: [shares.columns[0], column] };
  await open(page, rows([{ ...finance, priority: 4 }]), { field });
  await edit(page).click();
  const dialog = outer(page);
  await edit(dialog).click();
  const item = child(page, 1), priority = item.getByRole('textbox', { name: 'Priority' });
  await priority.press('ArrowUp');
  await expect(priority).toHaveValue('5');
  await item.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Inherit' });
  await done(item).click();
  await expect(dialog.getByRole('cell', { name: 'Inherit' })).toBeVisible();
  await done(dialog).click();
  const proposal = await submit(page);
  expect(proposal.values.shares).toEqual(rows([{ ...finance, priority: 5, type: '' }]));
});

test('a disabled nested option must be replaced even when it was stored', async ({ page }) => {
  const retired = { value: 'retired', label: 'Retired', disabledReason: 'Unavailable' };
  const type = { ...permissions.columns[2], options: [...permissions.columns[2].options, retired] };
  const column = { ...permissions, columns: [...permissions.columns.slice(0, 2), type] };
  const field = { ...shares, columns: [shares.columns[0], column] };
  await open(page, rows([{ ...finance, type: 'retired' }]), { field });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="shares"] .cx-flow-error')).toHaveText('Row 1: Permissions: Row 1: Choose Type from the list.');
  await expect(page.getByRole('button', { name: 'Submit' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Change value' }).click();
  await edit(page).click();
  const dialog = outer(page);
  await edit(dialog).click();
  const item = child(page, 1);
  await item.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Allow' });
  await done(item).click();
  await done(dialog).click();
  expect((await submit(page)).values.shares).toEqual(rows([finance]));
});

test('a held nested list still checks a disabled option beside it', async ({ page }) => {
  const mode = { id: 'mode', title: 'Mode', type: 'select', options: [{ value: 'retired', label: 'Retired', disabledReason: 'Unavailable' }] };
  const field = { ...shares, columns: [...shares.columns, mode] };
  const initial = [{ ...rows([finance, guests, finance, guests])[0], mode: 'retired' }];
  await open(page, initial, { held: true, field });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="shares"] .cx-flow-error')).toHaveText('Row 1: Choose Mode from the list.');
  await expect(page.getByRole('button', { name: 'Submit' })).toHaveCount(0);
});

test('adding and removing a child preserves the stored empty cell', async ({ page }) => {
  const initial = [
    { share: 'Reports' },
    { share: 'Archive', permissions: null },
    { share: 'Private', permissions: [] }
  ];
  await open(page, initial);
  for (const index of [1, 2, 3]) {
    await page.getByRole('button', { name: 'Edit row ' + index, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Row ' + index, exact: true });
    const nested = dialog.getByRole('group', { name: 'Permissions' });
    await add(nested).click();
    const item = child(page, 1);
    await item.getByRole('textbox', { name: 'Identity' }).fill('Finance');
    await done(item).click();
    await nested.getByRole('button', { name: 'Remove row 1' }).click();
    await done(dialog).click();
  }
  const proposal = await submit(page);
  expect(proposal.values.shares).toEqual(initial);
  expect(proposal.changes).toEqual([]);
  expect(proposal.patch).toEqual([]);
});

test('undoing a nested text edit preserves a stored empty string', async ({ page }) => {
  const initial = rows([{ ...finance, rights: '' }]);
  await open(page, initial);
  await edit(page).click();
  const dialog = outer(page);
  await edit(dialog).click();
  const item = child(page, 1);
  const rights = item.getByRole('textbox', { name: 'Rights' });
  await rights.fill('Read');
  await rights.fill('');
  await done(item).click();
  await done(dialog).click();

  const proposal = await submit(page);
  expect(proposal.values.shares).toEqual(initial);
  expect(proposal.changes).toEqual([]);
  expect(proposal.patch).toEqual([]);
});

for (const invalid of [
  { ...permissions, detail: false },
  { ...permissions, columns: [permissions] }
]) {
  test(`the browser rejects a records column ${invalid.detail ? 'nested inside another' : 'outside the details dialog'}`, async ({ page }, testInfo) => {
    const field = { ...shares, columns: [shares.columns[0], invalid] };
    const error = await mountRuntime(page, testInfo, documentOf([{ id: 'shares', title: 'Shares', fields: [field] }]));
    expect(error).toContain('needs records columns as details and cannot nest records again');
  });
}

test('the nested table words toggles, dates and durations as the review page does', async ({ page }) => {
  const column = { ...permissions, columns: [{ id: 'on', title: 'Inherited', type: 'toggle' }, { id: 'until', title: 'Until', type: 'date' }, { id: 'every', title: 'Every', type: 'duration' }] };
  await open(page, rows([{ on: true, until: '2026-11-29', every: 'PT15M' }, { on: false, until: null, every: 'PT2H' }]), { field: { ...shares, columns: [shares.columns[0], column] } });
  await edit(page).click();
  const cells = outer(page).getByRole('group', { name: 'Permissions' }).getByRole('row');
  await expect(cells.nth(1).getByRole('cell')).toContainText(['On', 'Nov 29, 2026', '15 minutes']);
  await expect(cells.nth(2).getByRole('cell')).toContainText(['Off', '', '2 hours']);
});

test('undoing an edit in a later opening restores the stored row, with its omitted and empty cells', async ({ page }) => {
  const initial = rows([{ identity: 'Finance', rights: '' }, { identity: 'Guests' }]);
  await open(page, initial);
  const setRights = async (row, text) => {
    await edit(page).click();
    const dialog = outer(page);
    await dialog.getByRole('button', { name: 'Edit row ' + row, exact: true }).click();
    await child(page, row).getByRole('textbox', { name: 'Rights' }).fill(text);
    await done(child(page, row)).click();
    await done(dialog).click();
  };
  for (const row of [1, 2]) await setRights(row, 'Read');
  expect(await page.evaluate(() => window.flow.isDirty())).toBe(true);
  for (const row of [1, 2]) await setRights(row, '');
  expect(await page.evaluate(() => window.flow.isDirty())).toBe(false);
  const proposal = await submit(page);
  expect(proposal.values.shares).toEqual(initial);
  expect(proposal.changes).toEqual([]);
  expect(proposal.patch).toEqual([]);
});

test('an undefined column option counts as left out', async ({ page }, testInfo) => {
  await mountRuntime(page, testInfo, documentOf([{ id: 'shares', title: 'Shares', fields: [shares] }]));
  const error = await page.evaluate(async flow => {
    const columns = flow.steps[0].fields[0].columns;
    columns[0].columns = undefined; columns[0].maxItems = undefined; columns[1].maxItems = undefined;
    const host = document.createElement('div'); document.body.append(host);
    try { await CanopyX.createFlow(host, { flow: { ...flow, id: 'again' } }).ready; return null; } catch (problem) { return problem.message; }
  }, documentOf([{ id: 'shares', title: 'Shares', fields: [shares] }]));
  expect(error).toBeNull();
});

test('one answer holds at most 20,000 nested items, and a stored one over that is held', async ({ page }, testInfo) => {
  const column = { ...permissions, maxItems: 1000 }, items = count => Array.from({ length: count }, () => ({ identity: 'A' }));
  const parents = count => Array.from({ length: 21 }, (_, index) => ({ share: 'S' + index, permissions: items(index < 20 ? 1000 : count) }));
  const doc = (count, extra = {}) => documentOf([{ id: 'shares', title: 'Shares', fields: [{ ...shares, columns: [shares.columns[0], column] }] }], { initial: { shares: parents(count) }, ...extra });
  expect(await mountRuntime(page, testInfo, doc(0))).toBeNull();
  expect(await mountRuntime(page, testInfo, doc(1))).toContain('shares');
  expect(await mountRuntime(page, testInfo, doc(1, { held: ['shares'] }))).toBeNull();
  await expect(page.locator('[data-cx-field="shares"]')).toContainText('Share pairs allows at most 20,000.');
  await expect(page.getByRole('button', { name: 'Change value' })).toBeVisible();
});

test('a value the host set keeps its shape when the reader undoes an edit', async ({ page }) => {
  await open(page, rows([{ ...finance, rights: null }]));
  const set = rows([{ ...finance, rights: '' }]);
  await page.evaluate(value => window.flow.setValues({ shares: value }), set);
  const share = page.getByRole('textbox', { name: 'Share, row 1' });
  for (const text of ['Other', 'Reports']) { await share.fill(text); await share.press('Tab'); }
  expect((await values(page)).shares).toEqual(set);
});
