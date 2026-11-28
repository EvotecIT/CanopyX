// Accordion and step badge tones: a toned badge takes the theme's status colours in light and dark while the default badge
// keeps its accent, and a step's badge sits beside its label and is part of the step's accessible name, as on a tab.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { repo } from './support.mjs';
import { openUi } from './ui-support.mjs';

// The .NET contract test compares these fixtures with the builders' output.
const contracts = fs.readFileSync(path.join(repo, 'CanopyX.Tests/Html/UiRuntimeContractTests.cs'), 'utf8');
function fixture(name) {
  const match = contracts.match(new RegExp(`private const string ${name} = """\\r?\\n([\\s\\S]*?)\\r?\\n\\s*""";`));
  if (!match) throw new Error('Missing badge tone fixture: ' + name);
  return match[1].trim();
}
const page = markup => `<style>html{color-scheme:light dark}body{background:Canvas}</style>${markup}`;
const colours = locator => locator.evaluate(element => { const style = getComputedStyle(element); return style.color + ' on ' + style.backgroundColor; });
const flip = (target, scheme) => target.evaluate(other => { document.documentElement.style.colorScheme = other; }, scheme === 'dark' ? 'light' : 'dark');
const violations = (target, selector) => new AxeBuilder({ page: target }).include(selector).analyze().then(result => result.violations.map(item => item.id));

test.use({ viewport: { width: 1000, height: 800 } });

for (const scheme of ['light', 'dark']) {
  test(`toned accordion badges take the status colours in ${scheme} and stay in the section's name`, async ({ page: target }) => {
    await target.emulateMedia({ colorScheme: scheme });
    await openUi(target, page(fixture('BadgeToneAccordionMarkup')));
    const plain = target.locator('#checks-trigger-passed .cx-accordion-badge');
    const danger = target.locator('#checks-trigger-failed .cx-accordion-badge'), warning = target.locator('#checks-trigger-held .cx-accordion-badge');
    await expect(danger).toHaveAttribute('data-tone', 'danger');
    const accent = await colours(plain), toned = await colours(danger);
    expect(toned).not.toBe(accent);
    expect(await colours(warning)).not.toBe(accent);
    expect(await colours(warning)).not.toBe(toned);
    await expect(target.getByRole('button', { name: 'Failed 2', exact: true })).toBeVisible();
    await expect(target.getByRole('button', { name: 'Passed 12', exact: true })).toHaveAttribute('aria-expanded', 'true');
    expect(await violations(target, '#checks')).toEqual([]);
    // The tone follows the colour scheme: the same badge reads differently in the other scheme.
    await flip(target, scheme);
    expect(await colours(danger)).not.toBe(toned);
  });

  test(`a step badge sits beside its label, is in the step's name and takes its tone in ${scheme}`, async ({ page: target }) => {
    await target.emulateMedia({ colorScheme: scheme });
    await openUi(target, page(fixture('BadgeToneStepperMarkup')), `window.wizard = CanopyX.stepper('#setup');`);
    const review = target.locator('#setup-step-review'), badge = review.locator('.cx-step-badge'), plain = target.locator('#setup-step-send .cx-step-badge');
    await expect(badge).toHaveAttribute('data-tone', 'warning');
    const accent = await colours(plain), toned = await colours(badge);
    expect(toned).not.toBe(accent);
    // The runtime keeps the badge inside the step's button, on the label's line.
    const button = target.getByRole('button', { name: /^Review 3 ?, Step 2 of 3/ });
    await expect(button).toBeVisible();
    await expect(target.getByRole('button', { name: /^Send New ?, Step 3 of 3/ })).toBeVisible();
    const [label, mark] = await Promise.all([review.locator('.cx-step-label'), badge].map(locator => locator.evaluate(element => {
      const box = element.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
    })));
    expect(mark.left).toBeGreaterThanOrEqual(label.right);
    expect(mark.top).toBeLessThan(label.bottom);
    expect(mark.bottom).toBeGreaterThan(label.top);
    expect(await violations(target, '#setup')).toEqual([]);

    // The panel heading repeats the toned badge, so the selected step's region is named with it too.
    await button.click();
    await expect(target.getByRole('region', { name: 'Review 3', exact: true })).toBeVisible();
    await expect(target.locator('#setup-heading-review .cx-step-badge')).toHaveAttribute('data-tone', 'warning');
    expect(await violations(target, '#setup')).toEqual([]);
    await flip(target, scheme);
    expect(await colours(badge)).not.toBe(toned);
  });
}

test('the phone picker shows a step badge when the step has no status', async ({ page: target }) => {
  await target.setViewportSize({ width: 420, height: 800 });
  await openUi(target, fixture('BadgeToneStepperMarkup'), `window.wizard = CanopyX.stepper('#setup');`);
  await expect(target.locator('#setup')).toHaveAttribute('data-phone', 'true');
  expect(await target.evaluate(() => wizard.select('review'))).toBe(true);
  await expect(target.locator('#setup .cx-picker-badge')).toHaveText('3');
});

test('refreshing inline steps keeps panel badges out of the phone picker', async ({ page: target }) => {
  const markup = fixture('BadgeToneStepperMarkup').replace('<p>Account details</p>', fixture('BadgeToneAccordionMarkup'));
  await openUi(target, markup, "window.wizard = CanopyX.stepper('#setup', { vertical: 'inline' });");
  await expect(target.locator('#setup-step-account > #setup-panel-account .cx-accordion-badge').first()).toHaveText('12');
  await target.evaluate(() => wizard.refresh());

  await target.setViewportSize({ width: 420, height: 800 });
  await expect(target.locator('#setup')).toHaveAttribute('data-phone', 'true');
  await expect(target.locator('#setup .cx-picker-trigger')).toBeVisible();
  await expect(target.locator('#setup .cx-picker-badge')).toBeHidden();
});

test('a long badge wraps within its step in a narrow desktop header', async ({ page: target }) => {
  await target.setViewportSize({ width: 675, height: 800 });
  const markup = fixture('BadgeToneStepperMarkup').replaceAll('>New</span>', '>AwaitingExternalIdentityProviderConfirmation</span>');
  await openUi(target, markup);
  await expect(target.locator('#setup')).toHaveAttribute('data-phone', 'false');
  const step = target.locator('#setup-step-send');
  const [column, badge] = await Promise.all([step.boundingBox(), step.locator('.cx-step-badge').boundingBox()]);
  expect(badge.x + badge.width).toBeLessThanOrEqual(column.x + column.width + 1);
  const badgeFits = await step.locator('.cx-step-badge').evaluate(element => element.scrollWidth <= element.clientWidth + 1);
  expect(badgeFits).toBe(true);
});
