import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const review = { id: 'review', type: 'review' };
const name = { id: 'name', type: 'text', label: 'Name', default: 'Original' };
const secret = { id: 'key', type: 'secret', label: 'API key', reveal: false };
const parts = ['flow-host', 'flow-checks', 'flow-consent'];
const next = page => page.getByRole('button', { name: 'Next', exact: true });
const submit = page => page.getByRole('button', { name: 'Submit', exact: true });
const rerun = (page, label) => page.getByRole('button', { name: 'Run again, Run “' + label + '” again', exact: true });

async function open(page, fields, checks, reviewOptions = {}, extra = {}) {
  await openFieldFlow(page, fields, {
    parts: extra.draft ? [...parts, 'flow-drafts'] : parts, strictCsp: true, extra: {
      mode: 'free', steps: [{ id: 'inputs', title: 'Inputs', fields, checks }, { ...review, ...reviewOptions }], ...extra
    }
  });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', event => window.violations.push(event.effectiveDirective));
  });
});

test.afterEach(async ({ page }) => {
  expect(await page.evaluate(() => window.violations)).toEqual([]);
});

for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    test.describe(`${theme} at ${width}`, () => {
      test.use({ colorScheme: theme, viewport: { width, height: width === 1440 ? 900 : 844 } });

      test('review details span the check row and all 200 rows are reachable by keyboard', async ({ page }) => {
        await page.addInitScript(() => {
          window.rowCount = 200;
          window.flowOptions = { hooks: { check: () => ({
            status: 'pass', details: Array.from({ length: window.rowCount }, (_, index) =>
              ({ label: 'Policy ' + (index + 1), value: 'Received approval for the requested policy change.' }))
          }) } };
        });
        await open(page, [name], [{ id: 'impact', label: 'Preview impact', fields: ['name'] }]);
        const form = page.getByRole('group', { name: 'Checks', exact: true });
        await form.getByRole('button', { name: 'Preview impact' }).press('Enter');
        await expect(form.getByRole('status').filter({ hasText: /^Details/ })).toHaveText('Details 1–25 of 200');
        await next(page).press('Enter');

        const result = page.getByRole('region', { name: 'Checks', exact: true });
        const row = result.locator('.cx-flow-answer');
        const detailList = result.locator('.cx-flow-check-details');
        const range = result.getByRole('status');
        const following = result.getByRole('button', { name: 'Preview impact: Next details' });
        const previous = result.getByRole('button', { name: 'Preview impact: Previous details' });
        await expect(range).toHaveText('Details 1–25 of 200');
        await expect(previous).toBeDisabled();
        const [rowBox, listBox] = await Promise.all([row.boundingBox(), detailList.boundingBox()]);
        expect(listBox.width / rowBox.width).toBeGreaterThan(0.95);
        if (width === 1440) expect(listBox.width).toBeGreaterThan(1200);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        for (let first = 26; first <= 176; first += 25) {
          await following.press('Enter');
          await expect(following).toBeFocused();
          await expect(range).toHaveText(`Details ${first}–${first + 24} of 200`);
          await expect(detailList.getByText('Policy ' + first, { exact: true })).toBeVisible();
        }
        await expect(following).toBeDisabled();
        await expect(detailList.getByText('Policy 200', { exact: true })).toBeVisible();
        await previous.press('Space');
        await expect(range).toHaveText('Details 151–175 of 200');

        await page.evaluate(() => { window.rowCount = 201; });
        await rerun(page, 'Preview impact').press('Enter');
        await expect(row).toContainText('The check returned 201 details. The limit is 200.');
        await expect(range).not.toBeVisible();
      });
    });
  }
}

test('linked acknowledgement follows changed check evidence and leaves independent confirmation alone', async ({ page }) => {
  await page.addInitScript(() => {
    window.version = 1;
    window.submissions = [];
    window.flowOptions = {
      hooks: { check: id => ({ status: 'pass', details: [{ label: 'Approval', value: id === 'impact' ? window.version : 'Other' }] }) },
      onSubmit: detail => {
        window.submissions.push(detail);
        return new Promise(resolve => { window.answerSubmit = resolve; });
      }
    };
  });
  await open(page, [name, { ...name, id: 'other', label: 'Other input' }], [
    { id: 'impact', label: 'Preview impact', heading: 'Change impact', fields: ['name'] },
    { id: 'other', label: 'Other check', fields: ['other'] }
  ], {
    confirm: { label: 'Type APPLY', text: 'APPLY' },
    acknowledge: { label: 'I reviewed the impact', dependsOnChecks: ['impact'] }
  });
  const form = page.getByRole('group', { name: 'Change impact', exact: true });
  await expect(form.getByRole('button', { name: 'Preview impact' })).toBeVisible();
  await next(page).press('Enter');
  const result = page.getByRole('region', { name: 'Change impact', exact: true });
  const box = page.getByRole('checkbox', { name: 'I reviewed the impact' });
  const typed = page.getByRole('textbox', { name: 'Type APPLY' });
  const again = rerun(result, 'Preview impact');
  await typed.fill('APPLY');
  await box.press('Space');
  await expect(box).not.toBeChecked();
  await expect(box).toHaveAccessibleDescription('Run “Preview impact” before giving consent.');
  await again.press('Enter');
  await expect(result.getByText('1', { exact: true })).toBeVisible();
  await box.press('Space');
  await expect(box).toBeChecked();
  const original = await page.evaluate(async () => {
    window.originalProposal = await window.flow.proposal();
    return window.originalProposal.consent.acknowledge.impact;
  });

  await rerun(page, 'Other check').press('Enter');
  await expect(box).toBeChecked();
  await again.press('Enter');
  await expect(again).toBeFocused();
  await expect(box).toBeChecked();
  expect(await page.evaluate(async () => (await window.flow.proposal()).consent.acknowledge.impact)).toBe(original);

  await submit(page).press('Enter');
  await expect.poll(() => page.evaluate(() => window.submissions.length)).toBe(1);
  await box.press('Space');
  await expect(box).not.toBeChecked();
  await box.press('Space');
  await expect(box).toBeChecked();
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
  expect(await page.evaluate(() => window.flow.submit())).toBeNull();
  expect(await page.evaluate(() => window.submissions.length)).toBe(1);

  await page.evaluate(async () => { window.version = 2; await window.flow.runCheck('impact'); });
  await expect(box).not.toBeChecked();
  await expect(typed).toHaveValue('APPLY');
  await expect(page.locator('.cx-flow [aria-live="polite"]')).toHaveText('Check evidence changed. Review the result and give your consent again.');
  expect(await page.evaluate(() => window.submissions[0].signal.aborted)).toBe(true);
  expect(await page.evaluate(() => window.originalProposal.signal.aborted)).toBe(true);
  expect(await page.evaluate(() => window.flow.proposal())).toBeNull();
  expect(await page.evaluate(() => window.flow.submit())).toBeNull();
  await expect(box).toBeFocused();

  await box.press('Space');
  const fresh = await page.evaluate(() => window.flow.proposal());
  expect(fresh.consent.acknowledge.impact).toBe(fresh.checks.impact.revision);
  expect(fresh.consent.acknowledge.impact).not.toBe(original);
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
  await page.evaluate(() => window.answerSubmit({ status: 'saved', message: 'Old submission completed' }));
  await expect(submit(page)).toBeEnabled();
  await expect(page.getByText('Old submission completed')).toHaveCount(0);

  await page.evaluate(() => window.flow.setValues({ other: 'New unrelated input' }));
  await expect(box).toBeChecked();
  await page.evaluate(() => window.flow.setValues({ name: 'New checked input' }));
  await expect(box).not.toBeChecked();
  await expect(typed).toHaveValue('APPLY');
  expect(await page.evaluate(() => window.flow.proposal())).toBeNull();
  expect(await page.evaluate(() => window.submissions.length)).toBe(1);
});

test('fieldless and secret-only checks gate review without putting credentials in display results', async ({ page }) => {
  await page.addInitScript(() => {
    window.reads = [];
    window.events = [];
    window.callbacks = [];
    window.errors = [];
    document.addEventListener('canopyx:flowCheck', event => window.events.push(event.detail));
    document.addEventListener('canopyx:error', event => window.errors.push(String(event.detail.error)));
    window.flowOptions = {
      onCheck: detail => window.callbacks.push(detail),
      hooks: { check: (id, values, { secret }) => {
        const first = secret('key'), second = secret('key');
        window.reads.push({ id, keys: Object.keys(values), present: !!first, second });
        if (window.reply === 'echo') return { status: 'pass', details: [{ label: 'Echo', value: first }] };
        if (window.reply === 'throw') throw new Error('Check failed at ' + first);
        return { status: 'pass', message: id === 'policy' ? 'Policy reviewed' : 'Credentials tested' };
      } }
    };
  });
  await open(page, [secret], [
    { id: 'policy', label: 'Check policy', required: 'pass' },
    { id: 'access', label: 'Test access', fields: ['key'], required: 'pass' }
  ], { confirm: { text: 'APPLY', label: 'Type APPLY', dependsOnChecks: ['access'] } }, { draft: 'session' });
  expect((await page.evaluate(() => window.flow.validate())).valid).toBe(false);
  const input = page.locator('input[type=password]');
  await input.fill('sample-credential-ab');
  await next(page).press('Enter');
  await expect(page.getByText('Policy reviewed', { exact: false })).toBeVisible();
  await expect(page.getByText('Credentials tested', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => window.reads)).toEqual([
    { id: 'policy', keys: [], present: false, second: null },
    { id: 'access', keys: [], present: true, second: null }
  ]);
  const typed = page.getByRole('textbox', { name: 'Type APPLY' });
  await typed.fill('APPLY');
  const linked = await page.evaluate(() => window.flow.proposal());
  expect(linked.consent.confirm.access).toBe(linked.checks.access.revision);

  await page.getByRole('button', { name: 'Back', exact: true }).press('Enter');
  await input.fill('sample-credential-cd');
  await expect(page.locator('[data-cx-check=access]')).toHaveAttribute('data-cx-state', 'stale');
  await expect(page.locator('[data-cx-check=policy]')).toHaveAttribute('data-cx-state', 'pass');
  await next(page).press('Enter');
  await expect(typed).toHaveValue('');

  for (const reply of ['echo', 'throw']) {
    const result = await page.evaluate(async reply => {
      window.reply = reply;
      return window.flow.runCheck('access');
    }, reply);
    expect(result).toMatchObject({ status: 'fail', message: 'The check gave no usable answer.', details: [] });
  }
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('canopyx:flow-draft:fields')))).toMatchObject({ step: 'review', values: {} });
  const observed = await page.evaluate(() => ({ events: window.events, callbacks: window.callbacks, errors: window.errors, state: window.flow.getState(), draft: sessionStorage.getItem('canopyx:flow-draft:fields') }));
  expect(observed.events).toEqual(observed.callbacks);
  expect(JSON.stringify(observed)).not.toContain('sample-credential');
  await page.evaluate(() => window.flow.invalidateChecks(['policy']));
  await expect(page.getByText('The answers changed since the check')).toBeVisible();
});

const when = id => ({ operator: 'and', filters: [{ field: id, operator: 'eq', values: [true] }] });
const show = { id: 'show', type: 'toggle', label: 'Show details', default: false };
const approval = { label: 'I reviewed the impact', dependsOnChecks: ['impact'] };

test('an open review follows the consent condition during check revalidation', async ({ page }) => {
  await page.addInitScript(() => {
    window.flowOptions = { hooks: { check: () => ({ status: 'pass' }) } };
  });
  await open(page, [show], [{ id: 'impact', label: 'Preview impact', fields: ['show'] }],
    { acknowledge: { ...approval, when: when('show') } });
  await page.getByRole('button', { name: 'Preview impact' }).press('Enter');
  await next(page).press('Enter');

  const box = page.getByRole('checkbox', { name: approval.label });
  await expect(box).toHaveCount(0);
  await page.evaluate(() => window.flow.setValues({ show: true }));
  await expect(box).toBeVisible();
  await rerun(page, 'Preview impact').press('Enter');
  await box.press('Space');
  await expect(box).toBeChecked();
  expect(await page.evaluate(async () => (await window.flow.proposal()).consent.acknowledge)).toHaveProperty('impact');

  await page.evaluate(() => window.flow.setValues({ show: false }));
  await expect(box).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Check your answers', exact: true })).toBeFocused();
});

test('running an inapplicable check leaves empty consent and its proposal current', async ({ page }) => {
  await page.addInitScript(() => {
    window.flowOptions = { hooks: { check: () => ({ status: 'pass', message: 'Impact reviewed' }) } };
  });
  await open(page, [show, { ...secret, when: when('show') }],
    [{ id: 'impact', label: 'Preview impact', fields: ['key'] }], { acknowledge: approval });
  await next(page).press('Enter');
  const box = page.getByRole('checkbox', { name: approval.label });
  await box.press('Space');
  await expect(box).toBeChecked();
  expect(await page.evaluate(async () => {
    window.emptyConsent = await window.flow.proposal();
    return window.emptyConsent.consent.acknowledge;
  })).toEqual({});
  await page.evaluate(() => window.flow.runCheck('impact'));
  await expect(box).toBeChecked();
  await expect(rerun(page, 'Preview impact')).toHaveCount(0);
  expect(await page.evaluate(() => window.emptyConsent.signal.aborted)).toBe(false);
  expect(await page.evaluate(async () => (await window.flow.proposal()).checks)).toBeUndefined();

  await page.evaluate(() => window.flow.setValues({ show: true }));
  await expect(box).not.toBeChecked();
  await expect(rerun(page, 'Preview impact')).toBeVisible();
  expect(await page.evaluate(() => window.flow.proposal())).toBeNull();
});

test('a submit event can register its outstanding response as the proposal retires', async ({ page }) => {
  await page.addInitScript(() => {
    window.deliveries = 0;
    window.flowOptions = { hooks: { check: () => ({ status: 'pass' }) } };
    document.addEventListener('canopyx:flowSubmit', event => {
      const startWrite = () => {
        window.deliveries++;
        window.flow.invalidateChecks(['impact']);
        return new Promise(resolve => { window.finishDelivery = resolve; });
      };
      event.detail.respondWith(startWrite());
    });
  });
  await open(page, [name], [{ id: 'impact', label: 'Preview impact' }], { acknowledge: approval });
  await page.getByRole('button', { name: 'Preview impact' }).press('Enter');
  await next(page).press('Enter');
  const box = page.getByRole('checkbox', { name: approval.label });
  await box.press('Space');
  expect(await page.evaluate(() => window.flow.submit())).toBeNull();
  await expect(box).not.toBeChecked();
  await rerun(page, 'Preview impact').press('Enter');
  await box.press('Space');
  await expect(box).toBeChecked();
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
  expect(await page.evaluate(() => window.flow.submit())).toBeNull();
  expect(await page.evaluate(() => window.deliveries)).toBe(1);
  await page.evaluate(() => window.finishDelivery({ status: 'saved' }));
  await expect(submit(page)).toBeEnabled();
});

test('a returned host error does not release another tracked response', async ({ page }) => {
  await page.addInitScript(() => {
    window.deliveries = 0;
    window.flowOptions = {
      hooks: { check: () => ({ status: 'pass' }) },
      onSubmit: detail => {
        window.deliveries++;
        detail.respondWith(new Promise(resolve => { window.finishDelivery = resolve; }));
        return { status: 'error', message: 'The host reported an error.' };
      }
    };
  });
  await open(page, [name], [{ id: 'impact', label: 'Preview impact' }], { acknowledge: approval });
  await page.getByRole('button', { name: 'Preview impact' }).press('Enter');
  await next(page).press('Enter');
  await page.getByRole('checkbox', { name: approval.label }).press('Space');
  await submit(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('The host reported an error.');
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
  expect(await page.evaluate(() => window.flow.submit())).toBeNull();
  expect(await page.evaluate(() => window.deliveries)).toBe(1);
  await page.evaluate(() => window.finishDelivery({ status: 'saved' }));
  await expect(submit(page)).toBeEnabled();
});
