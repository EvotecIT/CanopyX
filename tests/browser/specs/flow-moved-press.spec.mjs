import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

// Pressing Next leaves the field: its message appears and moves the button between the press and the release.
const records = { id: 'rows', type: 'records', label: 'Rows', columns: [{ id: 'path', title: 'Path', required: true }, { id: 'owner', title: 'Owner', required: true }] };
const cases = {
  text: { fields: [{ id: 'name', type: 'text', label: 'Name', required: true }], initial: { name: 'x' }, input: 'Name' },
  records: { fields: [records], initial: { rows: [{ path: 'a', owner: 'b' }, { path: 'c', owner: 'd' }] }, input: 'Path, row 2' }
};
async function press(page, { fields, initial, input }, release = box => box) {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openFieldFlow(page, fields, { parts: ['flow-records'], extra: { initial } });
  await page.getByRole('textbox', { name: input }).fill('');
  const next = page.getByRole('button', { name: 'Next' }), box = await next.boundingBox();
  const at = { x: box.x + box.width / 2, y: box.y + 4 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect.poll(async () => (await next.boundingBox()).y).toBeGreaterThan(box.y + box.height / 2);
  const end = release(at);
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();
}

for (const [name, setup] of Object.entries(cases)) {
  test(`pressing Next counts when the field's message moves it (${name})`, async ({ page }) => {
    await press(page, setup);
    await expect(page.locator('.cx-flow-summary')).toBeVisible();
    await expect(page.getByRole('textbox', { name: setup.input })).toHaveAttribute('aria-invalid', 'true');
  });
}

test('a press that moves away before the release still does nothing', async ({ page }) => {
  await press(page, cases.text, at => ({ x: at.x - 300, y: at.y }));
  await page.waitForTimeout(200);
  await expect(page.locator('.cx-flow-summary')).toBeHidden();
});

test('an ordinary press activates once', async ({ page }) => {
  await openFieldFlow(page, [{ id: 'name', type: 'text', label: 'Name', required: true }]);
  await page.evaluate(() => { window.presses = 0; document.addEventListener('click', event => { if (event.target.closest('.cx-flow-next')) window.presses++; }, true); });
  await page.getByRole('textbox', { name: 'Name' }).fill('x');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Check your answers' })).toBeVisible();
  expect(await page.evaluate(() => window.presses)).toBe(1);
});
