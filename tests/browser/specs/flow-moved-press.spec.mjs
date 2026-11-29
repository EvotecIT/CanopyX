import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

// Pressing Next leaves the field: its message appears and moves the button between the press and the release.
const records = { id: 'rows', type: 'records', label: 'Rows', columns: [{ id: 'path', title: 'Path', required: true }, { id: 'owner', title: 'Owner', required: true }] };
const cases = {
  text: { fields: [{ id: 'name', type: 'text', label: 'Name', required: true }], initial: { name: 'x' }, input: 'Name' },
  records: { fields: [records], initial: { rows: [{ path: 'a', owner: 'b' }, { path: 'c', owner: 'd' }] }, input: 'Path, row 2' }
};

async function startMovedPress(page, { fields, initial, input }) {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openFieldFlow(page, fields, { parts: ['flow-records'], extra: { initial } });
  await page.getByRole('textbox', { name: input }).fill('');
  const next = page.getByRole('button', { name: 'Next' }), box = await next.boundingBox();
  return { next, box, x: box.x + box.width / 2, y: box.y + 4 };
}

async function press(page, { next, box, x, y }) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect.poll(async () => (await next.boundingBox()).y).toBeGreaterThan(box.y + box.height / 2);
}

async function countClicks(page) {
  await page.locator('.cx-flow').evaluate(root => {
    window.pressClicks = [];
    root.addEventListener('click', event => window.pressClicks.push(event.target.closest('.cx-flow-next') ? 'next' : 'other'));
  });
}

for (const [name, setup] of Object.entries(cases)) {
  test(`pressing Next counts once when the field's message moves it (${name})`, async ({ page }) => {
    const point = await startMovedPress(page, setup);
    await countClicks(page);
    await press(page, point);
    await page.mouse.up();
    await expect(page.locator('.cx-flow-summary')).toBeVisible();
    await expect(page.getByRole('textbox', { name: setup.input })).toHaveAttribute('aria-invalid', 'true');
    expect(await page.evaluate(() => window.pressClicks)).toEqual(['next']);
  });
}

test('a stationary press counts when clearing the message shrinks the Flow past the pointer', async ({ page }) => {
  await openFieldFlow(page, cases.text.fields, { startValues: cases.text.initial });
  await countClicks(page);
  await page.getByRole('textbox', { name: 'Name' }).evaluate(input => {
    window.flow.setFieldError('name', 'A long validation message '.repeat(30));
    input.focus();
    input.addEventListener('focusout', () => window.flow.setFieldError('name', null), { once: true });
  });
  const box = await page.getByRole('button', { name: 'Next' }).boundingBox();
  const x = box.x + box.width / 2, y = box.y + 4;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const root = await page.locator('.cx-flow').boundingBox();
  expect(root.y + root.height).toBeLessThan(y);
  await page.mouse.up();
  await expect(page.getByRole('heading', { name: 'Check your answers' })).toBeVisible();
  expect(await page.evaluate(() => window.pressClicks)).toEqual(['next']);
});

for (const returns of [false, true]) {
  test(returns ? 'dragging away and back cancels recovery' : 'releasing away from the press point cancels recovery', async ({ page }) => {
    const point = await startMovedPress(page, cases.text);
    await countClicks(page);
    await press(page, point);
    await page.mouse.move(point.x - 300, point.y, { steps: 4 });
    if (returns) await page.mouse.move(point.x, point.y);
    await page.mouse.up();
    expect(await page.evaluate(() => window.pressClicks)).not.toContain('next');
    await expect(page.locator('.cx-flow-summary')).toBeHidden();
  });
}

test('a dialog opening over the press keeps the underlying action from running', async ({ page }) => {
  const point = await startMovedPress(page, cases.text);
  await countClicks(page);
  await page.getByRole('textbox', { name: 'Name' }).evaluate((input, { x, y }) => {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', 'Host confirmation');
    dialog.textContent = 'Confirm the change';
    dialog.style.cssText = `position:fixed;inset:${y - 30}px auto auto ${x - 40}px;width:80px;height:60px;margin:0`;
    input.closest('.cx-flow-main').append(dialog);
    input.addEventListener('focusout', () => dialog.showModal(), { once: true });
  }, { x: point.x, y: point.y });
  await press(page, point);
  await expect(page.getByRole('dialog', { name: 'Host confirmation' })).toBeVisible();
  await page.mouse.up();
  expect(await page.evaluate(() => window.pressClicks)).not.toContain('next');
  await expect(page.locator('.cx-flow-summary')).toBeHidden();
});

test('hiding a conditional records field cancels its pressed Remove button', async ({ page }) => {
  const rows = cases.records.initial.rows;
  await openFieldFlow(page, [
    { id: 'show', type: 'toggle', label: 'Show rows' },
    { ...records, when: { operator: 'and', filters: [{ field: 'show', operator: 'eq', values: [true] }] } },
    { id: 'note', type: 'textarea', label: 'Note' }
  ], { parts: ['flow-records'], startValues: { show: true, rows } });
  const remove = page.getByRole('button', { name: 'Remove row 1' });
  const box = await remove.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.flow.setValues({ show: false }));
  await expect(remove).toBeHidden();
  await page.mouse.up();
  await page.evaluate(() => window.flow.setValues({ show: true }));
  await expect(page.getByRole('button', { name: 'Remove row 2' })).toBeVisible();
  expect(await page.evaluate(() => window.flow.getValues().rows)).toEqual(rows);
});

test('a press on Submit survives a repaint of the same review step', async ({ page }) => {
  await openFieldFlow(page, cases.text.fields, { startValues: cases.text.initial });
  await page.getByRole('button', { name: 'Next' }).press('Enter');
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeVisible();
  const review = await page.getByRole('heading', { name: 'Check your answers' }).elementHandle();
  const box = await submit.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.flow.setFieldError('name', null));
  await expect.poll(() => review.evaluate(heading => heading.isConnected)).toBe(false);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.submitted)).toEqual([{ name: 'x' }]);
});

test('restoring different answers cancels a press on the old Submit', async ({ page }) => {
  await openFieldFlow(page, cases.text.fields, { startValues: cases.text.initial });
  await page.getByRole('button', { name: 'Next' }).press('Enter');
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeVisible();
  await countClicks(page);
  const box = await submit.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.evaluate(() => window.flow.setState({ ...window.flow.getState(), values: { name: 'replacement' } }));
  await page.mouse.up();
  expect(await page.evaluate(() => window.pressClicks)).not.toContain('next');
  await expect(submit).toBeVisible();
});

test('showing a drawer discard prompt cancels recovery of a moved Submit', async ({ page }) => {
  await openFieldFlow(page, cases.text.fields, {
    parts: ['flow-host', 'flow-dialog'], startValues: cases.text.initial,
    extra: { layout: { container: 'drawer', stickyFooter: false } }
  });
  await page.evaluate(() => window.flow.open());
  await page.getByRole('textbox', { name: 'Name' }).fill('changed');
  await page.getByRole('button', { name: 'Next' }).press('Enter');
  const submit = page.getByRole('button', { name: 'Submit', exact: true });
  await expect(submit).toBeVisible();
  await countClicks(page);
  const box = await submit.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 4);
  await page.mouse.down();
  await page.evaluate(() => window.flow.close());
  await expect(page.getByRole('alertdialog', { name: 'Discard your answers?' })).toBeVisible();
  await expect.poll(async () => (await submit.boundingBox()).y).toBeGreaterThan(box.y + box.height);
  await page.mouse.up();
  expect(await page.evaluate(() => window.pressClicks)).not.toContain('next');
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('tapping Next counts once when leaving the field moves it', async ({ page }) => {
    const { x, y } = await startMovedPress(page, cases.text);
    await countClicks(page);
    await page.touchscreen.tap(x, y);
    await expect(page.locator('.cx-flow-summary')).toBeVisible();
    expect(await page.evaluate(() => window.pressClicks)).toEqual(['next']);
  });
});

test('an ordinary press activates once', async ({ page }) => {
  await openFieldFlow(page, cases.text.fields);
  await countClicks(page);
  await page.getByRole('textbox', { name: 'Name' }).fill('x');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Check your answers' })).toBeVisible();
  expect(await page.evaluate(() => window.pressClicks)).toEqual(['next']);
});
