import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

// Modal dialogs that are not on the overlay stack (a flow, a records row) open over a CanopyX drawer: Escape and presses in
// them are theirs, and a flow asks before discarding answers.
const text = { id: 'reason', type: 'text', label: 'Reason' };
const lookup = { id: 'account', type: 'lookup', label: 'Account', options: [{ value: 'ada', label: 'Ada' }] };
const records = { id: 'rows', type: 'records', label: 'Rows', columns: [{ id: 'path', title: 'Path' }, { id: 'note', title: 'Note', detail: true }] };
async function open(page, fields, { container, inside = true, modal = false, layout = {}, parts = [] } = {}) {
  const initial = { reason: 'stored', rows: [{ path: 'a', note: 'n' }] }[fields[0].id];
  await openFieldFlow(page, fields, { parts: ['flow-host', 'flow-dialog', 'flow-records', 'ui-overlays', ...parts], strictCsp: true,
    extra: { ...(container ? { layout: { container, ...layout } } : {}), initial: initial === undefined ? {} : { [fields[0].id]: initial } } });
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

test('repeated Escape respects a host veto when a dirty flow lost focus', async ({ page }) => {
  await open(page, [text], { container: 'dialog' });
  await page.locator('.cx-flow-launch').click();
  await reason(page).fill('Keep this answer');
  await page.evaluate(() => {
    document.getElementById('host').addEventListener('canopyx:flowLeaving', event => event.preventDefault());
    document.activeElement.blur();
  });
  for (let press = 0; press < 3; press++) {
    await page.keyboard.press('Escape');
    await expect(flow(page)).toBeVisible();
    await expect(reason(page)).toHaveValue('Keep this answer');
    await expect(question(page)).toBeHidden();
  }
  await expect(panel(page)).toBeVisible();
});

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

for (const { blur, shadow } of [{ blur: false }, { blur: true }, { blur: true, shadow: true }]) {
  test(`a host modal over a drawer keeps its Escape ${blur ? 'without focus' : 'with focus'}${shadow ? ' in a separate shadow root' : ''}`, async ({ page }) => {
    await open(page, [text]);
    await page.evaluate(({ blur, shadow }) => {
      const host = document.createElement('dialog');
      host.id = 'own'; host.innerHTML = '<button>In it</button>';
      let root = document.body;
      if (shadow) {
        const container = document.createElement('div');
        root.append(container);
        root = container.attachShadow({ mode: 'open' });
      }
      root.append(host); host.showModal();
      if (blur) host.querySelector('button').blur();
    }, { blur, shadow });
    if (!blur) await page.getByRole('button', { name: 'In it' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#own')).toBeHidden();
    await expect(panel(page)).toBeVisible();
  });
}

test('Escape dismisses an open lookup list and menu before asking to discard flow answers', async ({ page }) => {
  await open(page, [text, lookup], { container: 'dialog', parts: ['ui-menu'] });
  await page.locator('.cx-flow-launch').click();
  await reason(page).fill('Keep my answers');
  const account = page.getByRole('combobox', { name: 'Account' });
  await account.fill('Ad');
  await expect(page.getByRole('option', { name: 'Ada' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(account).toHaveAttribute('aria-expanded', 'false');
  await expect(question(page)).toBeHidden();

  await page.evaluate(async () => {
    const dialog = document.querySelector('.cx-flow-dialog');
    const trigger = document.createElement('button'), menu = document.createElement('div');
    trigger.textContent = 'Options';
    menu.innerHTML = '<button role="menuitem">Copy</button>';
    dialog.append(trigger, menu);
    const api = CanopyX.menu(menu, { trigger }); await api.ready; api.open();
  });
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(question(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(question(page)).toBeVisible();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(reason(page)).toHaveValue('Keep my answers');
  await expect(panel(page)).toBeVisible();
});

// Linux WebKit needs headed GTK for native select popups. The normal build supplies a virtual display.
const selectPickerTest = test.extend({
  headless: [async ({ browserName, headless }, use) => {
    await use(process.platform === 'linux' && browserName === 'webkit' ? false : headless);
  }, { scope: 'worker', option: true }]
});
for (const type of ['select', 'date']) {
  const pickerTest = type === 'select' ? selectPickerTest : test;
  pickerTest(`Escape closes the native ${type} picker before asking to discard flow answers`, async ({ page, browserName }) => {
    const field = { id: 'pick', type, label: 'Pick one' };
    if (type === 'select') field.options = [{ value: 'one', label: 'One' }, { value: 'two', label: 'Two' }];
    await open(page, [text, field], { container: 'dialog' });
    await page.locator('.cx-flow-launch').click();
    await reason(page).fill('Keep this answer');
    const control = page.locator('[data-cx-field="pick"] :is(select,input)');
    // WebKit on Windows has no date picker: showPicker() does nothing there, so the first Escape belongs to the flow.
    if (type === 'date' && browserName === 'webkit' && process.platform === 'win32') {
      await control.evaluate(input => input.showPicker());
      await expect(control.and(page.locator(':open'))).toHaveCount(0);
      await control.focus();
      await page.keyboard.press('Escape');
      await expect(question(page)).toBeVisible();
      return;
    }
    if (type === 'date') {
      await control.evaluate(input => input.addEventListener('click', () => input.showPicker(), { once: true }));
    }
    if (type === 'select' && browserName === 'firefox') {
      await control.press('Space');
    } else {
      await control.click();
    }
    await expect(control.and(page.locator(':open'))).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(control.and(page.locator(':open'))).toHaveCount(0);
    await expect(question(page)).toBeHidden();
    await expect(reason(page)).toHaveValue('Keep this answer');
    await page.keyboard.press('Escape');
    await expect(question(page)).toBeVisible();
    await expect(panel(page)).toBeVisible();
  });
}

test('a native dialog in an open shadow root inside a flow receives Escape first', async ({ page }) => {
  await open(page, [text], { container: 'dialog' });
  await page.locator('.cx-flow-launch').click();
  await reason(page).fill('Keep this answer');
  await page.evaluate(() => {
    const host = document.createElement('div');
    document.querySelector('.cx-flow-dialog').append(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<dialog id="inner"><button>In the inner dialog</button></dialog>';
    root.getElementById('inner').showModal();
  });
  await expect(page.locator('#inner')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#inner')).toBeHidden();
  await expect(question(page)).toBeHidden();
  await expect(reason(page)).toHaveValue('Keep this answer');
  await expect(panel(page)).toBeVisible();
});

test('an auto popover in a shadow root inside a flow receives Escape first', async ({ page }) => {
  await open(page, [text], { container: 'dialog' });
  await page.locator('.cx-flow-launch').click();
  await reason(page).fill('Keep this answer');
  await page.evaluate(() => {
    const host = document.createElement('div');
    document.querySelector('.cx-flow-dialog').append(host);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<button popovertarget="inner-popover">More</button>' +
      '<div id="inner-popover" popover="auto"><form><input type="hidden" name="matches">' +
      '<input aria-label="More options"></form></div>';
    root.getElementById('inner-popover').showPopover();
    root.querySelector('[aria-label]').focus();
  });
  const popover = page.locator('#inner-popover');
  await expect(popover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(question(page)).toBeHidden();

  const trigger = page.getByRole('button', { name: 'More', exact: true });
  await trigger.press('Enter');
  await expect(popover).toBeVisible();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(question(page)).toBeHidden();
  await expect(reason(page)).toHaveValue('Keep this answer');
  await page.keyboard.press('Escape');
  await expect(question(page)).toBeVisible();
});

test('Tab and presses in a closed-shadow flow stay above its drawer', async ({ page }) => {
  await open(page, [text, { id: 'other', type: 'text', label: 'Other' }], { container: 'dialog', modal: true });
  await page.evaluate(() => {
    const shadowHost = document.createElement('div');
    shadowHost.tabIndex = 0;
    const host = document.getElementById('host');
    host.parentNode.append(shadowHost);
    const root = window.flowRoot = shadowHost.attachShadow({ mode: 'closed' });
    root.append(host);
    flow.open();
    root.querySelector('[data-cx-field="reason"] input').focus();
  });
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => flowRoot.activeElement?.closest('[data-cx-field]')?.dataset.cxField)).toBe('other');
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => flowRoot.activeElement?.closest('[data-cx-field]')?.dataset.cxField)).toBe('reason');
  const box = await page.evaluate(() => {
    const { x, y, width, height } = flowRoot.activeElement.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });
  await page.mouse.click(box.x, box.y);
  await expect(panel(page)).toBeVisible();
  await page.keyboard.insertText('Updated');
  await page.evaluate(() => flowRoot.activeElement.blur());
  for (let press = 0; press < 2; press++) {
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => flowRoot.querySelector('dialog').open && !flowRoot.querySelector('[role="alertdialog"]').hidden)).toBe(true);
    await expect(panel(page)).toBeVisible();
  }
});

test('a pointer-opened flow restores focus to its host control or the drawer if that control is unavailable', async ({ page }) => {
  await open(page, [text], { container: 'dialog', modal: true, layout: { hideLaunch: true } });
  await page.evaluate(() => {
    const form = document.createElement('form');
    form.innerHTML = '<input type="hidden" name="parentNode"><input type="hidden" name="assignedSlot"><button type="button" id="launch-edit">Launch edit</button>';
    const button = form.querySelector('button');
    button.addEventListener('click', () => flow.open({ returnFocus: button }));
    document.querySelector('#panel button').after(form);
  });
  const launcher = page.locator('#launch-edit');
  const pressLauncher = async () => {
    // Playwright's hit-target check also walks the form's named parentNode.
    const { x, y, width, height } = await launcher.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
  };
  await expect(launcher).toBeVisible();
  await panel(page).evaluate(drawer => Promise.all(drawer.getAnimations({ subtree: true }).map(animation => animation.finished)));
  await pressLauncher();
  await expect(flow(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(launcher).toBeFocused();

  await pressLauncher();
  await launcher.evaluate(button => { button.style.visibility = 'hidden'; });
  await page.keyboard.press('Escape');
  await expect(flow(page)).toBeHidden();
  await expect(panel(page)).toBeFocused();

  await launcher.evaluate(button => { button.style.visibility = ''; });
  await pressLauncher();
  await launcher.evaluate(button => button.remove());
  await page.keyboard.press('Escape');
  await expect(flow(page)).toBeHidden();
  await expect(panel(page)).toBeFocused();
});

test('an inline flow cannot hide its launch control on a fresh page', async ({ page }) => {
  await expect(openFieldFlow(page, [text], { extra: { layout: { hideLaunch: true } } })).rejects.toThrow(/only a dialog or drawer flow has a launch button to hide/);
});
