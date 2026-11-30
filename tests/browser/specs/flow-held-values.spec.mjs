// Held stored values (docs/flow.md#stored-values-outside-the-limits): an edit-mode value outside the value rules (a choice that is
// not an option, a list over 1,000 items or with null items, records cells like those) shows read-only with the held note and
// Change value, an unchanged one submits as stored, and a page whose document lists it in held renders instead of failing.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';
import { nextFrames } from './support.mjs';
import { mountRuntime, documentOf, reviewStep } from './flow-host-regression-support.mjs';

const AXE = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const long = 'x'.repeat(5000);
const hosts = Array.from({ length: 1001 }, (_, index) => 'host' + index + '.example.com');
const fields = [
  { id: 'mode', type: 'select', label: 'Mode', options: [{ value: 'fast', label: 'Fast' }, { value: 'safe', label: 'Safe' }] },
  { id: 'level', type: 'choice', label: 'Level', options: [{ value: 1, label: 'One' }, { value: 2, label: 'Two' }] },
  { id: 'hosts', type: 'list', label: 'Hosts' },
  { id: 'tags', type: 'list', label: 'Tags' },
  { id: 'stores', type: 'records', label: 'Stores', columns: [
    { id: 'name', title: 'Name' },
    { id: 'kind', title: 'Kind', type: 'select', options: [{ value: 'disk', label: 'Disk' }, { value: 'cloud', label: 'Cloud' }] },
    { id: 'paths', title: 'Paths', type: 'list', detail: true }
  ] },
  { id: 'owner', type: 'text', label: 'Owner' }
];
const initial = { mode: 'none', level: 0, hosts, tags: ['a', null], stores: [{ name: long, kind: 'tape', paths: ['/srv'] }], owner: 'Ops' };
const held = ['mode', 'level', 'hosts', 'tags', 'stores'];
const openHeld = (page, extra = {}) => openFieldFlow(page, fields, { parts: ['flow-records'], extra: { initial, held, ...extra } });
const note = (page, id) => page.locator(`[data-cx-field="${id}"] .cx-flow-held`);
const change = (page, id) => page.locator(`[data-cx-field="${id}"]`).getByRole('button', { name: 'Change value' });
const submit = async page => {
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted.length)).toBe(1);
  return page.evaluate(() => window.submitted[0]);
};

async function seriousViolations(page) {
  if (!await page.evaluate(() => typeof window.axe === 'object')) await page.addScriptTag({ content: AXE });
  await nextFrames(page);
  const violations = await page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }, resultTypes: ['violations'] })
    .then(result => result.violations.map(violation => ({ id: violation.id, impact: violation.impact, targets: violation.nodes.slice(0, 3).map(node => node.target.join(' ')) }))));
  return violations.filter(violation => violation.impact === 'serious' || violation.impact === 'critical');
}

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) test(`held values show read-only with the note at ${width} pixels (${theme})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: theme });
  await openHeld(page);
  const mode = page.getByLabel('Mode');
  await expect(mode).toBeDisabled();
  await expect(mode.locator('option:checked')).toHaveText('none');
  await expect(note(page, 'mode')).toContainText('This saved value is outside the field\'s limits, so it is kept as it is. Choose Mode from the list.');
  await expect(mode).toHaveAccessibleDescription(/Choose Mode from the list\./);
  await expect(page.getByRole('radio', { name: '0' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '0' })).toBeDisabled();
  await expect(note(page, 'level')).toContainText('Choose Level from the list.');
  await expect(note(page, 'hosts')).toContainText('Hosts allows at most 1000.');
  await expect(page.locator('[data-cx-field="hosts"] input')).toHaveCount(1001);
  await expect(note(page, 'tags')).toContainText('Tags does not have the expected format.');
  await expect(note(page, 'stores')).toContainText('Row 1: Name allows at most 4096 characters.');
  await expect(page.getByRole('group', { name: 'Stores' }).locator('[aria-label="Kind, row 1"]')).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Stores' }).locator('[aria-label="Kind, row 1"] option:checked')).toHaveText('tape');
  await expect(page.getByLabel('Owner')).toBeEditable();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  expect(await seriousViolations(page)).toEqual([]);
});

test('held values submit unchanged while the rest of the form saves', async ({ page }) => {
  await openHeld(page);
  // Tabbing through the held fields never rewrites them.
  await page.getByLabel('Mode').evaluate(element => element.closest('[data-cx-field]').querySelector('button').focus());
  for (let index = 0; index < 6; index++) await page.keyboard.press('Tab');
  await page.getByLabel('Owner').fill('Platform');
  const values = await submit(page);
  expect(values).toMatchObject({ ...initial, owner: 'Platform' });
});

test('Change value lets the reader pick an option, with the keyboard', async ({ page }) => {
  await openHeld(page);
  await change(page, 'mode').focus();
  await page.keyboard.press('Enter');
  const mode = page.getByLabel('Mode');
  await expect(mode).toBeFocused();
  await expect(mode).toBeEnabled();
  await expect(note(page, 'mode')).toBeHidden();
  // Opened but left as it was, the stored value still submits unchanged.
  await mode.press('Tab');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByLabel('Mode').selectOption({ label: 'Safe' });
  await change(page, 'level').press('Enter');
  await expect(page.getByRole('radio', { name: '0' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Two' })).toBeChecked();
  const values = await submit(page);
  expect(values).toMatchObject({ mode: 'safe', level: 2, hosts, tags: ['a', null] });
});

test('Change value on held records and lists checks a changed answer as usual', async ({ page }) => {
  await openHeld(page);
  await change(page, 'stores').click();
  const stores = page.getByRole('group', { name: 'Stores' });
  await stores.locator('[aria-label="Kind, row 1"]').selectOption({ label: 'Disk' });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="stores"] .cx-flow-error')).toHaveText('Row 1: Name allows at most 4096 characters.');
  await stores.locator('[aria-label="Name, row 1"]').fill('Archive');
  await change(page, 'tags').click();
  await page.locator('[data-cx-field="tags"] input').first().fill('b');
  await page.locator('[data-cx-field="tags"] input').first().press('Tab');
  const values = await submit(page);
  expect(values).toMatchObject({ stores: [{ name: 'Archive', kind: 'disk', paths: ['/srv'] }], tags: ['b'], mode: 'none', hosts });
});

test('undoing a records edit keeps the original held value', async ({ page }) => {
  await openHeld(page);
  await change(page, 'stores').click();
  const kind = page.getByLabel('Kind, row 1');
  await kind.selectOption({ label: 'Disk' });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('[data-cx-field="stores"] .cx-flow-error')).toHaveText('Row 1: Name allows at most 4096 characters.');
  await kind.selectOption({ label: 'tape' });
  const values = await submit(page);
  expect(values.stores).toEqual(initial.stores);
});

test('undoing a row details edit keeps the original held value', async ({ page }) => {
  await openHeld(page);
  await change(page, 'stores').click();
  await page.getByRole('button', { name: 'Edit row 1' }).click();
  const dialog = page.getByRole('dialog');
  const kind = dialog.getByLabel('Kind');
  await kind.selectOption({ label: 'Disk' });
  await kind.selectOption({ label: 'tape' });
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  const values = await submit(page);
  expect(values.stores).toEqual(initial.stores);
});

test('a saved preset keeps valid answers and leaves held values with the settings', async ({ page }, testInfo) => {
  const flow = documentOf([{ id: 'answers', title: 'Answers', fields: [fields[3], fields[5]] }, reviewStep],
    { initial: { tags: ['a', null], owner: 'Ops' }, held: ['tags'] });
  expect(await mountRuntime(page, testInfo, flow, `({ hooks: { presetStore: {
    list: () => window.savedPreset ? [window.savedPreset] : [],
    save: (id, preset) => { window.savedPreset = preset; }
  } } })`)).toBeNull();
  await page.getByRole('button', { name: 'Save as preset' }).click();
  await page.getByRole('textbox', { name: 'Preset name' }).fill('Operations');
  await page.locator('.cx-flow-preset-name').getByRole('button', { name: 'Save as preset' }).click();
  await expect(page.getByRole('combobox', { name: 'Start from' }).locator('option:checked')).toHaveText('Operations');
  expect(await page.evaluate(() => window.savedPreset.values)).toEqual({ owner: 'Ops' });
  expect(await page.evaluate(() => window.__api.getValues().tags)).toEqual(['a', null]);
});

test('a value outside the value rules needs held, and held only names such values', async ({ page }) => {
  await expect(openHeld(page, { held: ['level', 'hosts', 'tags', 'stores'] })).rejects.toThrow(/initial value does not fit field mode/);
  await expect(openHeld(page, { held: [...held, 'owner'] })).rejects.toThrow(/initial value does not fit field owner/);
  await expect(openHeld(page, { held: ['mode', 'mode'] })).rejects.toThrow(/held lists fields/);
  await expect(openHeld(page, { initial: { ...initial, hosts: Array.from({ length: 10001 }, () => 'h') } })).rejects.toThrow(/initial value does not fit field hosts/);
});
