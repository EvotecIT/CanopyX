import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const text = (id, label, required = false) => ({ id, type: 'text', label, required });
const longFields = Array.from({ length: 30 }, (_, i) => text('field' + i, 'Setting ' + (i + 1), i === 14));
const secret = id => ({ id, type: 'secret', label: 'API key', reveal: true });
const open = (page, step, extra = {}) => openFieldFlow(page, [], {
  strictCsp: true, extra: { ...extra, steps: [{ id: 'settings', title: 'Settings', ...step }] }
});
const actionBar = page => page.locator('.cx-flow-actions');
const bottom = async locator => {
  const box = await locator.boundingBox();
  return box.y + box.height;
};

for (const colorScheme of ['light', 'dark']) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    test.describe(`${colorScheme} settings at ${viewport.width}`, () => {
      test.use({ viewport, colorScheme });

      test.beforeEach(async ({ page }) => {
        await page.addInitScript(() => {
          window.cspViolations = [];
          document.addEventListener('securitypolicyviolation', event => window.cspViolations.push(event.effectiveDirective));
        });
      });

      test.afterEach(async ({ page }) => {
        expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
      });

      test('a non-sticky footer follows the last field', async ({ page, browserName }) => {
        await open(page, { fields: longFields }, { layout: { stickyFooter: false } });
        const last = page.getByRole('textbox', { name: /^Setting 30\b/ });
        const submit = page.getByRole('button', { name: 'Submit', exact: true });
        expect((await actionBar(page).boundingBox()).y).toBeGreaterThanOrEqual(await bottom(last));
        await expect(submit).not.toBeInViewport();
        await last.focus();
        const tab = process.platform === 'darwin' && browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
        await page.keyboard.press(tab);
        await expect(submit).toBeFocused();
        await expect(submit).toBeInViewport();
      });

      test('the default sticky footer leaves keyboard and invalid focus visible', async ({ page }) => {
        await open(page, { fields: longFields });
        const before = page.getByRole('textbox', { name: /^Setting 14\b/ });
        const required = page.getByRole('textbox', { name: 'Setting 15', exact: true });
        const footer = actionBar(page);
        // Exercise the viewport and a scrolling host without changing the runtime or its focus path.
        if (viewport.width === 1440) await page.locator('main').evaluate(main => {
          main.style.height = '520px';
          main.style.overflowY = 'auto';
        });
        await before.focus();
        await required.evaluate((input, nested) => {
          const scroller = nested ? input.closest('main') : document.scrollingElement;
          const footer = input.closest('.cx-flow').querySelector('.cx-flow-actions');
          scroller.scrollTop += input.getBoundingClientRect().bottom - footer.getBoundingClientRect().top - 16;
        }, viewport.width === 1440);
        await expect(footer).toHaveCSS('position', 'sticky');
        expect(await bottom(required)).toBeGreaterThan((await footer.boundingBox()).y);
        await page.keyboard.press('Tab');
        await expect(required).toBeFocused();
        const aboveFooter = async () => (await footer.boundingBox()).y - await bottom(required);
        await expect.poll(aboveFooter).toBeGreaterThanOrEqual(0);
        await page.keyboard.press('Enter');
        const error = page.getByRole('button', { name: 'Setting 15 is required.' });
        await expect(error).toBeVisible();
        await error.press('Enter');
        await expect(required).toBeFocused();
        await expect(required).toHaveAccessibleDescription('Setting 15 is required.');
        await expect.poll(aboveFooter).toBeGreaterThanOrEqual(0);
      });

      test('a visually omitted step heading still labels the region and receives navigation focus', async ({ page }) => {
        await open(page, { fields: [text('name', 'Name')] }, { layout: { hideSingleStepTitle: true } });
        const region = page.getByRole('region', { name: 'Settings', exact: true });
        const heading = region.getByRole('heading', { name: 'Settings', level: 3 });
        await expect(page.getByRole('heading', { name: 'Fields', level: 2 })).toBeInViewport();
        expect((await heading.boundingBox()).height).toBeLessThanOrEqual(1);
        await page.evaluate(() => window.flow.goTo('settings'));
        await expect(heading).toBeFocused();
        await expect(page.locator('[aria-live="polite"]')).toHaveText('Step 1 of 1, Settings');
        await page.keyboard.press('Tab');
        await expect(region.getByRole('textbox', { name: /^Name\b/ })).toBeFocused();
      });

      test('a step the rail already names shows its title once and its heading still takes focus', async ({ page }) => {
        await openFieldFlow(page, [], { strictCsp: true, extra: { layout: { hideStepTitlesWithRail: true }, steps: [
          { id: 'settings', title: 'Choose settings', fields: [text('name', 'Name')] },
          { id: 'apply', title: 'Apply the changes', fields: [text('reason', 'Reason')] }
        ] } });
        const heading = page.getByRole('heading', { name: 'Choose settings', level: 3 });
        expect((await heading.boundingBox()).height).toBeLessThanOrEqual(1);
        await expect(page.locator('.cx-flow-mark-title', { hasText: 'Choose settings' })).toBeVisible();
        await page.evaluate(() => window.flow.goTo('settings'));
        await expect(heading).toBeFocused();
      });

      test('a flow its page already titles names itself for screen readers and keeps its description', async ({ page }) => {
        await open(page, { fields: [text('name', 'Name')] }, { description: 'Four short steps.', layout: { hideTitle: true } });
        const title = page.getByRole('heading', { name: 'Fields', level: 2 });
        expect((await title.boundingBox()).height).toBeLessThanOrEqual(1);
        await expect(page.getByRole('group', { name: 'Fields', exact: true })).toBeVisible();
        await expect(page.locator('.cx-flow-desc')).toBeVisible();
      });

      test('an empty optional answer reads as the field words it on the review page', async ({ page }) => {
        await openFieldFlow(page, [{ ...text('licence', 'Licence'), emptyText: 'Free edition' }, text('note', 'Note')]);
        await page.getByRole('button', { name: 'Next' }).click();
        const answer = name => page.locator('.cx-flow-answer').filter({ has: page.locator('dt', { hasText: name }) }).locator('.cx-flow-now');
        await expect(answer('Licence')).toHaveText('Free edition');
        await expect(answer('Note')).toHaveText('Not provided');
      });

      test('reveal and conceal names distinguish equal secret labels by section', async ({ page }) => {
        await open(page, { sections: [
          { id: 'primary', label: 'Primary', fields: [secret('primaryKey')] },
          { id: 'backup', label: 'Backup', fields: [secret('backupKey')] }
        ] });
        const primary = page.getByRole('button', { name: 'Show API key (Primary)', exact: true });
        const backup = page.getByRole('button', { name: 'Show API key (Backup)', exact: true });
        await expect(primary).toHaveText('Show');
        await expect(backup).toHaveText('Show');
        await primary.press('Enter');
        const hide = page.getByRole('button', { name: 'Hide API key (Primary)', exact: true });
        await expect(hide).toHaveText('Hide');
        await expect(hide).toBeFocused();
        await expect(page.locator('[data-cx-field="primaryKey"] input')).toHaveAttribute('type', 'text');
        await hide.press('Space');
        await expect(primary).toBeFocused();
        await expect(page.locator('[data-cx-field="primaryKey"] input')).toHaveAttribute('type', 'password');
      });
    });
  }
}

test('custom reveal, conceal and context labels are used together', async ({ page }) => {
  await open(page, { sections: [{ id: 'service', label: 'Service', fields: [secret('key')] }] }, { labels: {
    flowSecretShow: 'Display', flowSecretReveal: 'Display {field}', flowSecretHide: 'Mask',
    flowSecretConceal: '{action} {field}', flowSecretContext: '{context}: {name}'
  } });
  await page.getByRole('button', { name: 'Service: Display API key' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Service: Mask API key' })).toHaveText('Mask');
});
