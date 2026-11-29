import { expect, test } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const shares = {
  id: 'shares', label: 'Shares', type: 'records', path: 'settings.shares', columns: [
    { id: 'name', title: 'Name', key: true },
    { id: 'password', title: 'Password', type: 'secret', detail: true, reveal: false },
    { id: 'accounts', title: 'Accounts', type: 'records', detail: true, columns: [
      { id: 'name', title: 'Account', required: true },
      { id: 'token', title: 'Token', type: 'secret', required: true, validation: { minLength: 5 } }
    ] }
  ]
};
const storedRecordSecrets = [
  { field: 'shares', row: { key: 'Reports' }, column: 'password' },
  { field: 'shares', parent: { row: { key: 'Reports' }, column: 'accounts' }, row: { index: 0 }, column: 'token' }
];
const initial = { shares: [{ name: 'Reports', accounts: [{ name: 'Service' }, { name: 'Reader' }] }] };
const detail = (page, name) => page.getByRole('dialog', { name, exact: true });
const edit = (host, row) => host.getByRole('button', { name: 'Edit row ' + row, exact: true });
const done = host => host.getByRole('button', { name: 'Done', exact: true });
const select = (host, column) => host.getByRole('combobox', { name: 'Action for ' + column });
const password = (host, column) => host.locator('input[autocomplete="new-password"][aria-label="' + column + '"]');
const parts = ['flow-host', 'flow-records', 'flow-checks', 'flow-endpoint', 'flow-drafts', 'flow-command'];

test('record secrets follow the original rows and travel only through the secret channel', async ({ page }) => {
  await page.addInitScript(() => {
    window.drafts = []; window.cspViolations = [];
    window.flowOptions = { onSubmit: undefined, hooks: {
      draftStore: { load: () => null, save: (_, draft) => window.drafts.push(draft), clear: () => {} }
    } };
    document.addEventListener('securitypolicyviolation', event => window.cspViolations.push(event.effectiveDirective));
  });
  const requests = [], submitted = [];
  await page.route('http://canopyx.test/api/settings/check', route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: 'pass', message: 'Connected.' } });
  });
  await page.route('http://canopyx.test/api/settings/submit', route => {
    submitted.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: 'saved', message: 'Settings saved.' } });
  });
  await openFieldFlow(page, [shares], { parts, strictCsp: true, extra: {
    baseline: 'rev-1', initial, storedRecordSecrets, draft: 'host', command: { name: 'settings' },
    endpoint: { url: '/api/settings', routes: ['check', 'submit'] },
    steps: [{ id: 'answers', title: 'Answers', fields: [shares], checks: [{ id: 'verify', label: 'Test settings', fields: ['shares'] }] },
      { id: 'review', type: 'review' }]
  } });

  await edit(page, 1).press('Enter');
  const parent = detail(page, 'Reports'), accounts = parent.getByRole('group', { name: 'Accounts' });
  await expect(accounts.getByRole('cell', { name: 'Stored', exact: true })).toHaveCount(1);
  await expect(select(parent, 'Password')).toHaveValue('keep');
  await select(parent, 'Password').selectOption('set');
  await password(parent, 'Password').fill('discarded-value');
  await expect(parent.getByRole('button', { name: /Show Password/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).press('Enter');
  await expect(edit(page, 1)).toBeFocused();

  await edit(page, 1).press('Enter');
  await expect(select(parent, 'Password')).toHaveValue('keep');
  await select(parent, 'Password').selectOption('clear');
  await accounts.getByRole('button', { name: 'Move row 2 up' }).press('Enter');
  await edit(accounts, 1).press('Enter');
  const account = detail(page, 'Accounts, row 1');
  await select(account, 'Token').selectOption('set');
  const token = password(account, 'Token');
  await token.fill('tiny');
  await done(account).press('Enter');
  await expect(select(account, 'Token')).toHaveAccessibleDescription('Token needs at least 5 characters.');
  await token.fill('replacement-value');
  await done(account).press('Enter');
  await expect(token).toHaveCount(0);
  await parent.getByRole('textbox', { name: 'Name' }).fill('Renamed');
  await done(parent).press('Enter');
  await expect(parent).toHaveCount(0);

  await page.getByRole('button', { name: 'Test settings' }).click();
  await expect(page.getByText('Connected.', { exact: true })).toBeVisible();
  const target = 'shares/0/accounts/0/token';
  const expectedRows = { shares: [{ from: { key: 'Reports' }, children: { accounts: [{ from: { index: 1 } }, { from: { index: 0 } }] } }] };
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ check: 'verify', baseline: 'rev-1', recordRows: expectedRows, secrets: { [target]: 'replacement-value' } });
  expect(Object.keys(requests[0].secrets)).toEqual([target]);
  expect(await page.evaluate(() => window.flow.saveDraft())).toBe(true);
  const observed = await page.evaluate(async id => {
    const proposal = await window.flow.proposal();
    const result = {
      proposal: JSON.parse(JSON.stringify(proposal)),
      first: proposal.secret(id), second: proposal.secret(id),
      values: window.flow.getValues(), draft: window.drafts.at(-1), html: document.querySelector('#host').innerHTML
    };
    proposal.respondWith({ status: 'accepted' });
    return result;
  }, target);
  const expectedValues = { shares: [{ name: 'Renamed', accounts: [{ name: 'Reader' }, { name: 'Service' }] }] };
  expect(observed.first).toBe('replacement-value');
  expect(observed.second).toBeNull();
  expect(observed.values).toEqual(expectedValues);
  expect(observed.draft.values).toEqual(expectedValues);
  expect(observed.draft.recordRows).toEqual(expectedRows);
  expect(observed.proposal.recordRows).toEqual(expectedRows);
  expect(observed.proposal.secrets).toEqual({
    'shares/0/password': { state: 'clear' },
    [target]: { state: 'set' },
    'shares/0/accounts/1/token': { state: 'keep' }
  });
  expect(observed.proposal.patch).toEqual([{ op: 'replace', path: '/settings/shares', value: expectedValues.shares }]);
  for (const payload of [observed.proposal, observed.values, observed.draft, observed.html]) {
    expect(JSON.stringify(payload)).not.toMatch(/replacement-value|discarded-value/);
  }
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Password, row 1 · Clear')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#host')).not.toContainText(/replacement-value|discarded-value/);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('Settings saved.', { exact: true })).toBeVisible();
  expect(submitted).toEqual([{ flow: 'fields', submission: observed.proposal, secrets: { [target]: 'replacement-value' } }]);
  expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
});

test('reusing the text of a removed unkeyed row creates a new row without its stored secret', async ({ page }) => {
  const unkeyed = { ...shares, columns: [{ id: 'name', title: 'Name' }, { ...shares.columns[1], detail: false }] };
  await openFieldFlow(page, [unkeyed], { parts: ['flow-records'], extra: {
    initial: { shares: [{ name: 'First' }, { name: 'Second' }] },
    storedRecordSecrets: [{ field: 'shares', row: { index: 0 }, column: 'password' }]
  } });
  await expect(page.getByRole('cell', { name: 'Stored', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove row 1' }).click();
  await page.getByRole('button', { name: 'Add to Shares' }).click();
  await page.getByRole('textbox', { name: 'Name, row 2' }).fill('First');
  await expect(page.getByRole('cell', { name: 'Stored', exact: true })).toHaveCount(0);
  const result = await page.evaluate(async () => JSON.parse(JSON.stringify(await window.flow.proposal())));
  expect(result.recordRows).toEqual({ shares: [{ from: { index: 1 } }, {}] });
  expect(result.secrets).toEqual({});
});
