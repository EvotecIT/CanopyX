import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

// Modal dialogs that are not on the overlay stack (a flow, a records row) open over a CanopyX drawer: Escape and presses in
// them are theirs, and a flow asks before discarding answers.
const text = { id: 'reason', type: 'text', label: 'Reason' };
const records = { id: 'rows', type: 'records', label: 'Rows', columns: [{ id: 'path', title: 'Path' }, { id: 'note', title: 'Note', detail: true }] };
async function open(page, fields, { container, inside = true, modal = false, layout = {} } = {}) {
  await openFieldFlow(page, fields, { parts: ['flow-host', 'flow-dialog', 'flow-records', 'ui-overlays'], strictCsp: true,
    extra: { ...(container ? { layout: { container, ...layout } } : {}), initial: { reason: 'stored', rows: [{ path: 'a', note: 'n' }] }[fields[0].id] === undefined ? {} : { [fields[0].id]: { reason: 'stored', rows: [{ path: 'a', note: 'n' }] }[fields[0].id] } } });
  await page.evaluate(async ({ inside, modal }) => {
    const panel = document.createElement('dialog'), body = document.createElement('div'), button = document.createElement('button');
    panel.id = 'panel'; panel.className = 'cx-drawer'; panel.setAttribute('data-cx-drawer', ''); panel.setAttribute('aria-label', 'Change set');
    body.setAttribute('data-cx-part', 'body'); button.type = 'button'; button.textContent = 'Mark as expected';
    button.addEventListener('click', () => window.flow.open());
    body.append(button); panel.append(body); document.querySelector('main').append(panel);
    if (inside) body.append(document.getElementById('host'));
    const drawer = window.drawer = CanopyX.drawer(panel, { modal });
    await drawer.ready; drawer.open();
  }, { inside, modal });
  await expect(page.locator('#panel')).toBeVisible();
}
const panel = page => page.locator('#panel'), flow = page => page.locator('.cx-flow-dialog');
const question = page => page.getByRole('alertdialog', { name: 'Discard your answers?' });
const reason = page => page.getByRole('textbox', { name: 'Reason' });

for (const container of ['dialog', 'drawer']) for (const inside of [true, false]) for (const modal of [true, false]) {
  // A host outside a modal drawer is inert, and its flow opens above the drawer in the top layer all the same.
  test(`Escape in a ${container} flow over a ${modal ? 'modal' : 'modeless'} drawer asks first (${inside ? 'inside it' : 'beside it'})`, async ({ page }) => {
    await open(page, [text], { container, inside, modal, layout: { hideLaunch: true } });
    await expect(page.locator('.cx-flow-launch')).toHaveCount(0);
    const opener = page.getByRole('button', { name: 'Mark as expected' });
    // By keyboard: WebKit on macOS does not focus a button that is clicked.
    await opener.press('Enter');
    await expect(flow(page)).toBeVisible();
    await reason(page).fill('A long explanation');
    // Again without anything in between: the answers are still asked about, never dropped.
    for (let press = 0; press < 3; press++) {
      await page.keyboard.press('Escape');
      await expect(question(page)).toBeVisible();
      await expect(flow(page)).toBeVisible(); await expect(panel(page)).toBeVisible();
    }
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(reason(page)).toHaveValue('A long explanation');
    // Pressing inside the flow is not a press outside the drawer.
    await reason(page).click();
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(flow(page)).toBeHidden(); await expect(panel(page)).toBeVisible();
    await expect(opener).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
  });
}

test('Escape with nothing changed closes the flow and leaves the drawer', async ({ page }) => {
  await open(page, [text], { container: 'dialog' });
  const launch = page.locator('.cx-flow-launch');
  await launch.click();
  await page.keyboard.press('Escape');
  await expect(flow(page)).toBeHidden(); await expect(panel(page)).toBeVisible();
  await expect(launch).toBeFocused();
});

test('Escape in a records row dialog inside a drawer stays with the row', async ({ page }) => {
  await open(page, [records]);
  await page.getByRole('button', { name: 'Edit row 1', exact: true }).click();
  const row = page.locator('.cx-flow-record-dialog[open]').first();
  await expect(row).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row).toBeHidden(); await expect(panel(page)).toBeVisible();
});

test("a host's own modal dialog over a drawer keeps its Escape", async ({ page }) => {
  await open(page, [text]);
  await page.evaluate(() => { const own = document.createElement('dialog'); own.id = 'own'; own.innerHTML = '<button>In it</button>'; document.body.append(own); own.showModal(); });
  await page.getByRole('button', { name: 'In it' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#own')).toBeHidden(); await expect(panel(page)).toBeVisible();
});
