// The action bar stays in view only while the form is taller than the area it scrolls in, and it never covers the form's first
// lines or lets fields show below it.
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';
import { nextFrames } from './support.mjs';

const description = 'Choose how the service signs in and which mailbox it reads.';
const fields = count => Array.from({ length: count }, (_, i) => ({ id: 'field' + i, type: 'text', label: 'Setting ' + (i + 1) }));
const bar = page => page.locator('.cx-flow-actions');
const open = async (page, count, extra = {}) => {
  await openFieldFlow(page, [], { extra: { ...extra, steps: [{ id: 'settings', title: 'Settings', description, fields: fields(count) }] } });
};
const box = async locator => { const { y, height } = await locator.boundingBox(); return { top: y, bottom: y + height }; };

test.use({ viewport: { width: 1440, height: 900 } });

for (const count of [6, 30]) test(`a form of ${count} fields that is partly scrolled into view shows its description above the buttons`, async ({ page }) => {
  await open(page, count);
  await page.evaluate(() => { document.querySelector('main').style.paddingTop = '800px'; document.body.style.paddingBottom = '600px'; });
  await page.evaluate(() => scrollTo(0, document.querySelector('.cx-flow-step-desc').getBoundingClientRect().bottom + scrollY - innerHeight + 6));
  await nextFrames(page);
  const text = await box(page.locator('.cx-flow-step-desc'));
  expect(text.bottom).toBeLessThanOrEqual(900);
  expect((await box(bar(page))).top).toBeGreaterThanOrEqual(text.bottom);
});

test('the bar follows the fields while the form fits the window and stays in view once it does not', async ({ page }) => {
  await open(page, 6);
  await page.evaluate(() => { document.querySelector('main').style.paddingTop = '700px'; });
  const last = page.getByRole('textbox', { name: /^Setting 6\b/ });
  await expect.poll(async () => (await box(bar(page))).top - (await box(last)).bottom).toBeGreaterThan(0);
  await page.setViewportSize({ width: 1440, height: 420 });
  await page.evaluate(() => scrollTo(0, 700));
  await expect.poll(async () => (await box(bar(page))).bottom).toBeCloseTo(420, 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await box(bar(page))).top - (await box(last)).bottom).toBeGreaterThan(0);
});

test('fields never show below the bar in a padded scroll area', async ({ page }) => {
  await open(page, 30);
  await page.evaluate(() => Object.assign(document.querySelector('main').style, { height: '600px', padding: '24px', overflowY: 'auto' }));
  // The page changed after the start, so the form measures again when it is scrolled to a new size.
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.evaluate(() => { document.querySelector('main').scrollTop = 500; });
  const area = await box(page.locator('main'));
  await expect.poll(async () => (await box(bar(page))).bottom).toBeCloseTo(area.bottom, 0);
});

test('a step with a hidden heading starts at its first field', async ({ page }) => {
  const gap = () => page.evaluate(() => document.querySelector('.cx-flow-field').getBoundingClientRect().top - document.querySelector('.cx-flow-stage').getBoundingClientRect().top -
    parseFloat(getComputedStyle(document.querySelector('.cx-flow-stage')).paddingTop));
  await openFieldFlow(page, [], { extra: { layout: { hideSingleStepTitle: true }, steps: [{ id: 'settings', title: 'Settings', fields: fields(2) }] } });
  expect(await gap()).toBeLessThanOrEqual(1);
  await openFieldFlow(page, fields(2), { extra: { layout: { hideStepTitlesWithRail: true } } });
  expect(await gap()).toBeLessThanOrEqual(1);
});

test('an edit flow starts with the steps open that have nothing saved', async ({ page }) => {
  const steps = [{ id: 'one', title: 'One', fields: fields(1) }, { id: 'two', title: 'Two', fields: [{ id: 'note', type: 'text', label: 'Note' }] }];
  const second = page.locator('.cx-flow-mark').nth(1);
  await openFieldFlow(page, [], { extra: { mode: 'free', initial: {}, steps } });
  await expect(second).toHaveAttribute('data-cx-state', 'incomplete');
  await openFieldFlow(page, [], { extra: { mode: 'free', initial: { field0: 'Saved' }, steps } });
  await expect(second).toHaveAttribute('data-cx-state', 'incomplete');
  await openFieldFlow(page, [], { extra: { mode: 'free', initial: { field0: 'Saved', note: 'Also saved' }, steps } });
  await expect(second).toHaveAttribute('data-cx-state', 'complete');
});
