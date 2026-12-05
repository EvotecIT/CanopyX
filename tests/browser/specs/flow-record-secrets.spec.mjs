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
  await page.route('https://canopyx.test/api/settings/check', route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: 'pass', message: 'Connected.' } });
  });
  await page.route('https://canopyx.test/api/settings/submit', route => {
    submitted.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: 'saved', message: 'Settings saved.' } });
  });
  await openFieldFlow(page, [shares], { parts, strictCsp: true, extra: {
    baseline: 'rev-1', initial, storedRecordSecrets, draft: 'host', command: { name: 'settings' },
    endpoint: { url: '/api/settings', routes: ['check', 'submit'] },
    steps: [{ id: 'answers', title: 'Answers', fields: [shares], checks: [{ id: 'verify', label: 'Test settings', fields: ['shares'] }] },
      { id: 'review', type: 'review' }]
  } });

  await page.getByRole('button', { name: 'Test settings' }).click();
  await expect(page.getByText('Connected.', { exact: true })).toBeVisible();
  expect(requests[0]).toMatchObject({ baseline: 'rev-1', secrets: {}, recordSecretStates: {
    'shares/0/password': { state: 'keep' }, 'shares/0/accounts/0/token': { state: 'keep' }
  } });
  expect(requests[0].recordRows.shares[0].children.accounts).toEqual([{ from: { index: 0 } }, { from: { index: 1 } }]);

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
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({ check: 'verify', baseline: 'rev-1', recordRows: expectedRows, secrets: { [target]: 'replacement-value' } });
  expect(Object.keys(requests[1].secrets)).toEqual([target]);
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

test('recreating identical unkeyed rows drops the secret and shows its removal in review', async ({ page }) => {
  const unkeyed = { ...shares, columns: [{ id: 'name', title: 'Name' }, { ...shares.columns[1], detail: false }] };
  await openFieldFlow(page, [unkeyed], { parts: ['flow-records'], extra: {
    initial: { shares: [{ name: 'First' }, { name: 'Second' }] },
    storedRecordSecrets: [{ field: 'shares', row: { index: 1 }, column: 'password' }]
  } });
  await expect(page.getByRole('cell', { name: 'Stored', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove row 2' }).click();
  await page.getByRole('button', { name: 'Add to Shares' }).click();
  await page.getByRole('textbox', { name: 'Name, row 2' }).fill('Second');
  await expect(page.getByRole('cell', { name: 'Stored', exact: true })).toHaveCount(0);
  const result = await page.evaluate(async () => JSON.parse(JSON.stringify(await window.flow.proposal())));
  expect(result.recordRows).toEqual({ shares: [{ from: { index: 0 } }, {}] });
  expect(result.secrets).toEqual({});
  expect(result.changes).toEqual([]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Password, row 2 · Removed')).toBeVisible();
});

const flat = { ...shares, columns: [
  { id: 'name', title: 'Name' }, { id: 'note', title: 'Notes' },
  { id: 'password', title: 'Password', type: 'secret', detail: true, keepWhenBlank: false }
] };
const firstPassword = [{ field: 'shares', row: { index: 0 }, column: 'password' }];

test('changes-only review shows an implicit clear with no ordinary changes', async ({ page }) => {
  await openFieldFlow(page, [flat], { parts: ['flow-records'], extra: {
    initial: { shares: [{ name: 'A', note: null }] }, storedRecordSecrets: firstPassword
  } });
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Password, row 1 · Clear')).toBeVisible();
});

test('replacing a secret preserves the ordinary cells of a held records answer', async ({ page }) => {
  const value = { shares: [{ name: '', note: 'x'.repeat(4097) }] };
  await openFieldFlow(page, [flat], { parts: ['flow-records'], extra: {
    initial: value, held: ['shares'], storedRecordSecrets: firstPassword
  } });
  await page.getByRole('button', { name: 'Change value', exact: true }).click();
  await edit(page, 1).click();
  const row = detail(page, 'Row 1');
  await select(row, 'Password').selectOption('set');
  await password(row, 'Password').fill('replace-held');
  await done(row).press('Enter');
  await expect(row).toHaveCount(0);
  const proposal = await page.evaluate(async () => JSON.parse(JSON.stringify(await window.flow.proposal())));
  expect(proposal.values).toEqual(value);
  expect(proposal.changes).toEqual([]);
  expect(proposal.patch).toEqual([]);
  expect(proposal.secrets).toEqual({ 'shares/0/password': { state: 'set' } });
});

test('submit sanitizes both a thrown error and a returned answer that echo a record secret', async ({ page }) => {
  await page.addInitScript(() => {
    window.errors = []; window.attempt = 0;
    document.addEventListener('canopyx:error', ({ detail }) => window.errors.push(detail.error.stack));
    window.flowOptions = { onSubmit: detail => {
      const value = detail.secret('shares/0/password');
      if (++window.attempt === 1) throw new Error('Failed with ' + value);
      return { status: 'error', message: 'Failed with ' + value, fieldErrors: { shares: 'Invalid ' + value },
        // A cell's address can echo the secret too: in its row key, its column, or beside the address.
        cellErrors: [{ field: 'shares', row: { key: value }, column: 'note', message: 'Unknown row.' },
          { field: 'shares', row: { index: 0 }, column: value, message: 'Unknown column.' },
          { field: 'shares', row: { index: 0, note: value }, column: 'note', message: 'Two addresses.' }] };
    } };
  });
  await openFieldFlow(page, [flat], { parts: ['flow-records'], extra: {
    initial: { shares: [{ name: 'A', note: null }] }, storedRecordSecrets: firstPassword
  } });
  await edit(page, 1).click();
  const row = detail(page, 'Row 1');
  await select(row, 'Password').selectOption('set');
  await password(row, 'Password').fill('hidden-submit-value');
  await done(row).click();
  for (let n = 1; n <= 2; n++) {
    const result = await page.evaluate(() => window.flow.submit());
    expect(result.status).toBe('error');
    expect(JSON.stringify(result)).not.toContain('hidden-submit-value');
    await expect(page.locator('.cx-flow-answer-banner')).toBeVisible();
    await expect(page.locator('#host')).not.toContainText('hidden-submit-value');
  }
  const errors = await page.evaluate(() => window.errors);
  expect(errors).toHaveLength(1);
  expect(errors[0]).not.toContain('hidden-submit-value');
});

for (const mode of ['edit', 'create', 'stale']) {
  test(`resuming a draft revokes a proposal with the same ordinary cells in ${mode} mode`, async ({ page }) => {
    const editMode = mode !== 'create';
    const values = { shares: [{ name: 'A', note: null }] };
    const draft = { kind: 'flowDraft', version: 1, flow: 'fields', step: 'answers', values };
    if (editMode) Object.assign(draft, { baseline: mode === 'stale' ? 'rev-0' : 'rev-1', recordRows: { shares: [{ from: { index: 0 } }] } });
    await page.addInitScript(saved => {
      window.flowOptions = { hooks: { draftStore: { load: () => saved, save: () => {}, clear: () => {} } } };
    }, draft);
    const field = { ...flat, columns: [flat.columns[0], flat.columns[1], { ...flat.columns[2], keepWhenBlank: true }] };
    if (!editMode) field.default = values.shares;
    await openFieldFlow(page, [field], { parts: ['flow-host', 'flow-records', 'flow-drafts'], extra: {
      draft: 'host', ...(editMode ? { initial: values, baseline: 'rev-1', storedRecordSecrets: firstPassword } : {})
    } });
    const resume = page.getByRole('button', { name: 'Resume where you left off', exact: true });
    await expect(resume).toBeVisible();
    await edit(page, 1).click();
    const row = detail(page, 'Row 1');
    await select(row, 'Password').selectOption('set');
    await password(row, 'Password').fill('discarded-by-draft');
    await done(row).press('Enter');
    await expect(row).toHaveCount(0);
    await page.evaluate(async () => { window.oldProposal = await window.flow.proposal(); });
    expect(await page.evaluate(() => window.oldProposal.secrets['shares/0/password'])).toEqual({ state: 'set' });
    await resume.click();
    await expect(resume).toHaveCount(0);
    const state = await page.evaluate(() => [window.oldProposal.signal.aborted, window.oldProposal.secret('shares/0/password')]);
    expect(state).toEqual([true, null]);
  });
}

test('reapplying the same answer clears a pending cell error and keeps its stored secret', async ({ page }) => {
  const field = { ...flat, columns: [
    { id: 'quota', title: 'Quota', type: 'byteSize' },
    { ...flat.columns[2], required: true, keepWhenBlank: true }
  ] };
  const values = { shares: [{ quota: 1 }] };
  await openFieldFlow(page, [field], { parts: ['flow-records'], extra: {
    initial: values, storedRecordSecrets: firstPassword
  } });
  const quota = page.getByRole('group', { name: 'Quota, row 1' }).getByRole('textbox');
  await quota.fill('1.5');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(quota).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => window.flow.getValues())).toEqual(values);

  await page.evaluate(answer => window.flow.setValues(answer), values);
  await expect(quota).toHaveValue('1');
  const proposal = await page.evaluate(() => window.flow.proposal());
  expect(proposal?.secrets).toEqual({ 'shares/0/password': { state: 'keep' } });
  expect(proposal.recordRows).toEqual({ shares: [{ from: { index: 0 } }] });
});

test('a duration row key resolves an equivalent stored marker spelling', async ({ page }) => {
  const field = { ...flat, columns: [
    { id: 'duration', title: 'Duration', type: 'duration', key: true },
    { ...flat.columns[2], detail: false, keepWhenBlank: true }
  ] };
  await openFieldFlow(page, [field], { parts: ['flow-records'], extra: {
    initial: { shares: [{ duration: 'PT60S' }] },
    storedRecordSecrets: [{ field: 'shares', row: { key: 'PT1M' }, column: 'password' }]
  } });
  await expect(page.getByRole('cell', { name: 'Stored', exact: true })).toHaveCount(1);
  const proposal = await page.evaluate(async () => JSON.parse(JSON.stringify(await window.flow.proposal())));
  expect(proposal.recordRows).toEqual({ shares: [{ from: { key: 'PT60S' } }] });
  expect(proposal.secrets).toEqual({ 'shares/0/password': { state: 'keep' } });
});

test('a held nested row can replace its credential without editing the ordinary cells', async ({ page }) => {
  const initial = { shares: [{ name: 'Reports', accounts: [{ name: 'x'.repeat(4097) }] }] };
  await openFieldFlow(page, [shares], { parts: ['flow-records'], extra: {
    initial, held: ['shares'], storedRecordSecrets
  } });
  await page.getByRole('button', { name: 'Change value', exact: true }).click();
  await edit(page, 1).click();
  const parent = detail(page, 'Reports');
  await edit(parent.getByRole('group', { name: 'Accounts' }), 1).click();
  const account = detail(page, 'Accounts, row 1');
  await select(account, 'Token').selectOption('set');
  await password(account, 'Token').fill('replace-held-token');
  await done(account).click();
  await expect(account).toHaveCount(0);
  await done(parent).click();
  const proposal = await page.evaluate(async () => JSON.parse(JSON.stringify(await window.flow.proposal())));
  expect(proposal.values).toEqual(initial);
  expect(proposal.patch).toEqual([]);
  expect(proposal.secrets['shares/0/accounts/0/token']).toEqual({ state: 'set' });
});

test('an accepted submission suppresses a secret echoed through progress and completion', async ({ page }) => {
  await page.addInitScript(() => {
    window.answers = []; window.errors = [];
    document.addEventListener('canopyx:flowSubmitted', ({ detail }) => window.answers.push(detail));
    document.addEventListener('canopyx:error', ({ detail }) => window.errors.push(detail.error.message));
    window.flowOptions = {
      onSubmit: detail => {
        window.credential = detail.secret('shares/0/password');
        return { status: 'accepted', message: 'Queued' };
      },
      onSubmitted: answer => {
        if (answer.status === 'error') throw new Error('Completion failed with ' + window.credential);
      }
    };
  });
  await openFieldFlow(page, [flat], { parts: ['flow-records'], extra: {
    initial: { shares: [{ name: 'A', note: null }] }, storedRecordSecrets: firstPassword
  } });
  await edit(page, 1).click();
  const row = detail(page, 'Row 1');
  await select(row, 'Password').selectOption('set');
  await password(row, 'Password').fill('deferred-credential');
  await done(row).click();
  const result = await page.evaluate(() => window.flow.submit());
  expect(result.status).toBe('accepted');
  expect(await page.evaluate(() => window.flow.setProgress({ done: 1, total: 2, message: 'Using ' + window.credential }))).toBe(true);
  await expect(page.locator('#host')).not.toContainText('deferred-credential');
  expect(await page.evaluate(() => window.flow.complete({ status: 'error', message: window.credential,
    fieldErrors: { shares: 'Rejected ' + window.credential } }))).toBe(true);
  await expect(page.locator('.cx-flow-answer-banner')).toBeVisible();
  await expect(page.locator('#host')).not.toContainText('deferred-credential');
  const output = await page.evaluate(() => ({ answers: window.answers, errors: window.errors }));
  expect(output.errors).toHaveLength(1);
  expect(JSON.stringify(output)).not.toContain('deferred-credential');
});

test('a Unicode whitespace-only key cannot identify a stored secret', async ({ page }) => {
  const blank = '\u0085';
  await expect(openFieldFlow(page, [shares], { parts: ['flow-records'], extra: {
    initial: { shares: [{ name: blank }] }, storedRecordSecrets: [{ field: 'shares', row: { key: blank }, column: 'password' }]
  } })).rejects.toThrow('row keys must be nonblank and unique');
});
