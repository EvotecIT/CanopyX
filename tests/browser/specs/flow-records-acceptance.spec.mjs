import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const key = { id: 'name', title: 'Name', required: true, width: 240 };
const location = { id: 'location', title: 'Location', required: true, width: 240 };
const records = { id: 'records', label: 'Locations', type: 'records', columns: [
  key, location, { id: 'city', title: 'City' }, { id: 'zone', title: 'Zone' }, { id: 'code', title: 'Code' }
] };
const rows = [
  { name: 'North', location: 'Depot', city: 'York' },
  { name: 'South', location: null, city: 'Bath' },
  { name: 'East', location: 'Office' }
];
const next = page => page.getByRole('button', { name: 'Next', exact: true }).press('Enter');
const open = (page, field, initial = rows, startValues = null) =>
  openFieldFlow(page, [field], { parts: ['flow-records'], extra: { initial: { records: initial } }, startValues, strictCsp: true });

const layouts = ['light', 'dark'].flatMap(theme => [[theme, 1440, 900], [theme, 390, 844]]);

for (const [theme, width, height] of layouts) {
  test.describe(theme + ' records at ' + width, () => {
    test.use({ viewport: { width, height }, colorScheme: theme });

    test('Next focuses and describes the one invalid cell', async ({ page }) => {
      await openFieldFlow(page, [records], { parts: ['flow-records'], startValues: { records: rows }, strictCsp: true });
      await next(page);
      const invalid = page.getByRole('textbox', { name: 'Location, row 2' });
      await expect(invalid).toBeFocused();
      await expect(invalid).toHaveAccessibleDescription('Row 2: Location is required.');
      await expect(page.locator('[aria-invalid="true"]')).toHaveCount(1);
      const good = page.getByRole('textbox', { name: 'Location, row 1' });
      expect(await invalid.evaluate(el => getComputedStyle(el).borderColor)).not.toBe(await good.evaluate(el => getComputedStyle(el).borderColor));
      await invalid.fill('Warehouse');
      await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
      await next(page);
      await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
    });

    test('wide columns scroll inside a full-width step and record icons ignore host padding', async ({ page }) => {
      await openFieldFlow(page, [records], { parts: ['flow-records'], startValues: { records: rows }, strictCsp: true });
      await page.getByRole('button', { name: 'Remove row 1' }).evaluate(el => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('button { padding: 20px 30px; }');
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        document.querySelector('main').style.maxWidth = '780px';
      });
      for (const name of ['Name', 'Location']) {
        expect((await page.getByRole('textbox', { name: name + ', row 1' }).boundingBox()).width).toBeGreaterThanOrEqual(240);
      }
      const layout = await page.locator('.cx-flow-step').evaluate(step => {
        const stage = step.parentElement, scroll = step.querySelector('.cx-flow-records-scroll');
        const css = getComputedStyle(stage);
        return { step: step.clientWidth, available: stage.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight),
          tableOverflow: scroll.scrollWidth - scroll.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth };
      });
      expect(layout.step).toBeCloseTo(layout.available, 0);
      expect(layout.tableOverflow).toBeGreaterThan(0);
      expect(layout.pageOverflow).toBe(0);
      await expect(page.getByRole('button', { name: 'Remove row 1' })).toHaveCSS('padding', '0px');
    });

    test('row dialogs confirm changed edits and size the checkbox to its control', async ({ page }) => {
      const field = { ...records, columns: [key, { id: 'active', title: 'Active', type: 'toggle', detail: true }] };
      await open(page, field, [{ name: 'North', active: true }]);
      const edit = page.getByRole('button', { name: 'Edit row 1' });
      const dialog = page.getByRole('dialog', { name: 'Row 1', exact: true });
      await edit.press('Enter');
      const active = dialog.getByRole('checkbox', { name: 'Active' });
      expect((await active.boundingBox()).width).toBeLessThan(25);
      await active.press('Space');
      await page.keyboard.press('Escape');
      const confirm = page.getByRole('alertdialog', { name: 'Discard changes to this row?' });
      await expect(confirm.getByRole('button', { name: 'Keep editing' })).toBeFocused();
      expect((await confirm.boundingBox()).height).toBeLessThan(height / 2);
      await page.keyboard.press('Escape');
      await expect(active).toBeFocused();
      await expect(active).not.toBeChecked();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
      await confirm.getByRole('button', { name: 'Discard', exact: true }).press('Enter');
      await expect(edit).toBeFocused();
      await edit.press('Enter');
      await expect(active).toBeChecked();
      await active.press('Space');
      await active.press('Space');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
      await expect(confirm).toHaveCount(0);
      await expect(edit).toBeFocused();
    });
  });
}

const nested = { id: 'contacts', title: 'Contacts', type: 'records', detail: true, columns: [
  { id: 'person', title: 'Person', key: true }, { id: 'phone', title: 'Phone', required: true }
] };
const keyed = { ...records, columns: [{ ...key, key: true }, location, nested] };
const contact = (person, phone) => ({ person, phone });
const record = (name, location = 'Office', contacts = []) => ({ name, location, contacts });

test('nested validation follows Edit controls to the field, while row counts mark the group', async ({ page }) => {
  await openFieldFlow(page, [{ ...keyed, validation: { minItems: 2 } }], { parts: ['flow-records'], strictCsp: true,
    startValues: { records: [record('North', 'Depot', [contact('Casey', null)])] } });
  await next(page);
  const field = page.locator('[data-cx-field="records"]');
  await expect(field.locator('.cx-flow-records[aria-invalid="true"]')).toHaveAccessibleDescription('Locations needs at least 2.');
  await field.getByRole('button', { name: 'Add row', exact: true }).press('Enter');
  await field.getByRole('textbox', { name: 'Name, row 2' }).fill('South');
  await field.getByRole('textbox', { name: 'Location, row 2' }).fill('Office');
  await next(page);
  const parentEdit = field.getByRole('button', { name: 'Edit row 1' });
  await expect(parentEdit).toBeFocused();
  await expect(parentEdit).toHaveAccessibleDescription('Row 1: Contacts: Row 1: Phone is required.');
  await expect(field.locator('[aria-invalid="true"]')).toHaveCount(1);
  await parentEdit.press('Enter');
  const parent = page.getByRole('dialog', { name: 'North', exact: true });
  const childEdit = parent.getByRole('button', { name: 'Edit row 1' });
  await expect(childEdit).toBeFocused();
  await expect(childEdit).toHaveAccessibleDescription('Contacts: Row 1: Phone is required.');
  await childEdit.press('Enter');
  const child = page.getByRole('dialog', { name: 'Casey', exact: true });
  const phone = child.getByRole('textbox', { name: 'Phone' });
  await expect(phone).toBeFocused();
  await expect(phone).toHaveAccessibleDescription('Phone is required.');
  await phone.fill('555-0100');
  await phone.press('Enter');
  await expect(childEdit).toBeFocused();
  await expect(childEdit).not.toHaveAttribute('aria-invalid');
  await parent.getByRole('button', { name: 'Done' }).press('Enter');
  await expect(parentEdit).toBeFocused();
  await next(page);
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
});

const before = [
  record('North', 'Depot', [contact('Alex', '101'), contact('Blair', '102'), contact('Casey', '103')]),
  record('South'), record('West')
];
const after = [
  record('South'),
  record('North', 'Warehouse', [contact('Blair', '202'), contact('Alex', '101'), contact('Dana', '104')]),
  record('East')
];

for (const [theme, width, height] of layouts) {
  test.describe(theme + ' settings at ' + width, () => {
    test.use({ viewport: { width, height }, colorScheme: theme });

    test('review names changed, moved, added and removed rows while omitting secret values', async ({ page }) => {
      await page.addInitScript(() => {
        window.violations = [];
        document.addEventListener('securitypolicyviolation', event => window.violations.push(event.effectiveDirective));
      });
      await openFieldFlow(page, [keyed, { id: 'secret', label: 'Password', type: 'secret' }], {
        parts: ['flow-records'], strictCsp: true, extra: { initial: { records: before }, storedSecrets: ['secret'] },
        startValues: { records: after }
      });
      await page.getByLabel('Password (optional)', { exact: true }).fill('an-unpublished-value');
      await next(page);
      await expect(page.getByRole('status').filter({ hasText: 'Ready to submit' })).toBeVisible();
      const answer = page.locator('.cx-flow-answer').filter({ has: page.getByText('Locations', { exact: true }) });
      await expect(answer).toContainText('NorthMoved from row 1 to 2');
      await expect(answer).toContainText('LocationWas: DepotNow: Warehouse');
      await expect(answer).toContainText('BlairMoved from row 2 to 1');
      await expect(answer).toContainText('PhoneWas: 102Now: 202');
      for (const text of ['CaseyRemoved', 'DanaAdded', 'WestRemoved', 'EastAdded']) await expect(answer).toContainText(text);
      await expect(page.locator('.cx-flow-review')).not.toContainText('an-unpublished-value');
      await expect(page.locator('.cx-flow-answer').filter({ hasText: 'Password' })).toContainText('Set');
      expect(await page.evaluate(() => ({ violations: window.violations, overflow: document.documentElement.scrollWidth - innerWidth })))
        .toEqual({ violations: [], overflow: 0 });
    });

    test('neutral tones style launcher and submit like a plain button', async ({ page }) => {
      await openFieldFlow(page, [{ id: 'reason', label: 'Reason', type: 'text' }], {
        parts: ['flow-host', 'flow-dialog'], strictCsp: true,
        extra: { layout: { container: 'dialog', launch: 'Keep in quarantine', launchTone: 'neutral' }, submit: { label: 'Keep', tone: 'neutral' } }
      });
      const launch = page.getByRole('button', { name: 'Keep in quarantine' });
      const background = await launch.evaluate(button => getComputedStyle(button).backgroundColor);
      await launch.hover();
      await expect(launch).not.toHaveCSS('background-color', background);
      await page.mouse.move(0, 0);
      await launch.press('Enter');
      await expect(page.getByRole('button', { name: 'Next' })).not.toHaveCSS('background-color', background);
      await next(page);
      const back = page.getByRole('button', { name: 'Back' }), submit = page.getByRole('button', { name: 'Keep', exact: true });
      await expect(submit).toHaveCSS('background-color', background);
      for (const property of ['background-color', 'border-top-color', 'color', 'font-weight'])
        await expect(submit).toHaveCSS(property, await back.evaluate((button, name) => getComputedStyle(button).getPropertyValue(name), property));
      await submit.hover();
      await expect(submit).not.toHaveCSS('background-color', background);
      await page.mouse.move(0, 0);
      await page.emulateMedia({ forcedColors: 'active' });
      for (const property of ['background-color', 'border-top-color', 'border-top-style', 'color'])
        await expect(submit).toHaveCSS(property, await back.evaluate((button, name) => getComputedStyle(button).getPropertyValue(name), property));
      await submit.press('Enter');
      await expect(page.getByText('Thanks.')).toBeVisible();
    });

    test('destructive tones style launcher and submit and can hide optional labels', async ({ page, browserName }) => {
      const danger = { layout: { container: 'dialog', launch: 'Delete configuration', launchTone: 'danger' },
        hideOptionalMarks: true, submit: { label: 'Delete', tone: 'danger' } };
      await openFieldFlow(page, [{ id: 'reason', label: 'Reason', type: 'text' }], {
        parts: ['flow-host', 'flow-dialog'], strictCsp: true, extra: danger
      });
      const launch = page.getByRole('button', { name: 'Delete configuration' });
      const colors = await launch.evaluate(button => {
        const css = getComputedStyle(button);
        const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        function luminance(color) {
          canvas.fillStyle = color;
          canvas.fillRect(0, 0, 1, 1);
          const rgb = Array.from(canvas.getImageData(0, 0, 1, 1).data).slice(0, 3).map(byte => {
            const channel = byte / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        }
        const values = [luminance(css.color), luminance(css.backgroundColor)].sort((a, b) => b - a);
        return { text: css.color, background: css.backgroundColor, contrast: (values[0] + 0.05) / (values[1] + 0.05) };
      });
      expect(colors.contrast).toBeGreaterThanOrEqual(4.5);
      await launch.press('Enter');
      await expect(page.getByRole('textbox', { name: 'Reason', exact: true })).toBeVisible();
      expect(await page.getByRole('button', { name: 'Next' }).evaluate(button => getComputedStyle(button).backgroundColor)).not.toBe(colors.background);
      await next(page);
      const submit = page.getByRole('button', { name: 'Delete', exact: true });
      await expect(submit).toHaveCSS('color', colors.text);
      await expect(submit).toHaveCSS('background-color', colors.background);
      if (browserName === 'chromium') {
        await page.emulateMedia({ forcedColors: 'active' });
        await expect(submit).toHaveCSS('border-top-style', 'double');
        await submit.focus();
        await expect(submit).toBeFocused();
      }
      await submit.press('Enter');
      await expect(page.getByText('Thanks.')).toBeVisible();
    });
  });
}

test('neutral action labels fit a phone without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const label = 'Keep this device in quarantine and notify its owner';
  await openFieldFlow(page, [{ id: 'reason', label: 'Reason', type: 'text' }], {
    parts: ['flow-host', 'flow-dialog'],
    extra: { layout: { container: 'dialog', launch: label, launchTone: 'neutral' }, submit: { label, tone: 'neutral' } }
  });
  const launch = page.getByRole('button', { name: label, exact: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await launch.press('Enter');
  await next(page);
  const dialog = page.getByRole('dialog'), submit = dialog.getByRole('button', { name: label, exact: true });
  await expect(submit).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate(box => box.scrollWidth)).toBe(320);
  expect((await submit.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await submit.press('Enter');
  await expect(page.getByText('Thanks.')).toBeVisible();
});

for (const declareKey of [false, true]) test(`large lists report omitted positional changes (${declareKey ? 'duplicate keys' : 'no key'})`, async ({ page }) => {
  const field = { ...records, columns: [{ ...key, ...(declareKey ? { key: true } : {}) }, location] };
  const initial = Array.from({ length: 50 }, () => ({ name: 'Duplicate', location: 'Depot' }));
  const changed = initial.map(row => ({ ...row, location: 'Warehouse' }));
  await open(page, field, initial, { records: changed });
  await next(page);
  const answer = page.locator('.cx-flow-answer');
  await expect(answer).toContainText('Row 1LocationWas: DepotNow: Warehouse');
  await expect(answer).toContainText('30 more changed rows omitted');
  await expect(answer).not.toContainText('Row 21Location');
});

test('host closing a dialog flow releases a pending row discard prompt', async ({ page }) => {
  await openFieldFlow(page, [keyed], {
    parts: ['flow-records', 'flow-host', 'flow-dialog'], strictCsp: true,
    extra: { layout: { container: 'dialog', launch: 'Edit locations' } },
    startValues: { records: [record('North')] }
  });
  const launch = page.getByRole('button', { name: 'Edit locations' });
  await launch.press('Enter');
  await page.getByRole('button', { name: 'Edit row 1' }).press('Enter');
  await page.getByRole('dialog', { name: 'North', exact: true }).getByRole('textbox', { name: 'Location' }).fill('Depot');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  expect(await page.evaluate(() => window.flow.close())).toBe(true);
  await expect(page.locator('.cx-flow-record-dialog')).toHaveCount(0);
  await expect(launch).toBeFocused();
  await launch.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Location, row 1' })).toHaveValue('Office');
});

test('host navigation releases pending row modals before showing another step', async ({ page }) => {
  await openFieldFlow(page, [keyed], {
    parts: ['flow-records'], strictCsp: true, extra: { mode: 'free', steps: [
      { id: 'answers', title: 'Answers', fields: [keyed] }, { id: 'other', title: 'Other', type: 'info' }, { id: 'review', type: 'review' }
    ] },
    startValues: { records: [record('North')] }
  });
  const edit = page.getByRole('button', { name: 'Edit row 1' });
  await edit.press('Enter');
  await page.getByRole('dialog', { name: 'North', exact: true }).getByRole('textbox', { name: 'Location' }).fill('Depot');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  expect(await page.evaluate(() => window.flow.goTo('other'))).toBe(true);
  await expect(page.getByRole('heading', { name: 'Other' })).toBeFocused();
  await page.evaluate(() => window.flow.goTo('answers'));
  await expect(page.locator('.cx-flow-record-dialog')).toHaveCount(0);
  await edit.press('Enter');
  await expect(page.getByRole('dialog', { name: 'North', exact: true })).toHaveCount(1);
});

test('held records focus Change value for an invalid disabled cell', async ({ page }) => {
  const field = { ...keyed, columns: [key, { id: 'location', title: 'Location', type: 'select',
    options: [{ value: 'Office' }, { value: 'Retired', disabledReason: 'Closed' }] }, { ...nested, maxItems: 1 }] };
  await openFieldFlow(page, [field], { parts: ['flow-records'], strictCsp: true,
    extra: { initial: { records: [record('North', 'Retired', [contact('Alex', '101'), contact('Blair', '102')])] }, held: ['records'] } });
  await next(page);
  const unlock = page.getByRole('button', { name: 'Change value', exact: true });
  await expect(unlock).toBeFocused();
  await expect(unlock).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Row 1: Choose Location from the list.' }).press('Enter');
  await expect(unlock).toBeFocused();
  await unlock.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Location, row 1' })).toBeEnabled();
});

test('review shows stored-value changes that leave the nested row count unchanged', async ({ page }) => {
  const field = { ...keyed, path: 'settings.locations' };
  const initial = [{ name: 'North', location: 'Office', contacts: null }, { name: 'South', location: 'Office' }];
  const updated = [{ name: 'North', location: 'Office', contacts: [] }, { name: 'South', location: 'Office', contacts: null }];
  await open(page, field, initial, { records: updated });
  await next(page);
  const answer = page.locator('.cx-flow-answer');
  await expect(answer).toContainText('ContactsWas: Not providedNow: 0 rows');
  await expect(answer).toContainText('SouthContactsStored value changed');
  expect(await page.evaluate(async () => (await window.flow.proposal()).patch))
    .toEqual([{ op: 'replace', path: '/settings/locations', value: updated }]);
});

test('a host can hide a conditional records field with a discard prompt open', async ({ page }) => {
  const when = { operator: 'and', filters: [{ field: 'enabled', operator: 'eq', values: [true] }] };
  await openFieldFlow(page, [{ id: 'enabled', type: 'toggle', label: 'Edit locations', default: true }, { ...keyed, when }], {
    parts: ['flow-records'], strictCsp: true, startValues: { records: [record('North')] }
  });
  await page.getByRole('button', { name: 'Edit row 1' }).press('Enter');
  await page.getByRole('dialog', { name: 'North', exact: true }).getByRole('textbox', { name: 'Location' }).fill('Depot');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.evaluate(() => window.flow.setValues({ enabled: false }));
  await expect(page.locator('.cx-flow-record-dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Answers' })).toBeFocused();
  await next(page);
  await expect(page.getByRole('button', { name: 'Submit' })).toBeVisible();
});
