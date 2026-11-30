import { expect, test } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const records = { id: 'rules', label: 'Rules', type: 'records', columns: [
  { id: 'name', title: 'Name', key: true },
  { id: 'access', title: 'Access rules', type: 'records', detail: true, columns: [
    { id: 'team', title: 'Team', width: 120 },
    { id: 'role', title: 'Mode' },
    { id: 'scope', title: 'Site' },
    { id: 'note', title: 'Notes for account owners and the people who review access' }
  ] }
] };
const note = 'Access is reviewed each quarter. Keep the owner and the escalation contact current.';
const finance = { team: 'Finance', role: 'Read', scope: 'Global', note };
const support = { team: 'Support', role: 'Edit', scope: 'Remote', note: 'On call' };
const initial = { rules: [{ name: 'Reports', access: [finance, support] }] };

for (const width of [1440, 768, 390]) for (const colorScheme of ['light', 'dark']) {
  const rtl = colorScheme === 'dark', drawer = width !== 1440 && rtl;
  test(`nested record columns and actions fit their scroll region at ${width}px in ${colorScheme}${drawer ? ' in a drawer' : ''}`, async ({ page, browserName }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.emulateMedia({ colorScheme });
    if (rtl) await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { document.documentElement.dir = 'rtl'; }, { once: true }));
    await openFieldFlow(page, [records], { strictCsp: true,
      parts: ['flow-records', ...(drawer ? ['flow-host', 'flow-dialog'] : [])],
      extra: { initial, ...(drawer ? { layout: { container: 'drawer', launch: 'Open rules' } } : {}) } });
    if (drawer) await page.getByRole('button', { name: 'Open rules' }).click();
    await page.getByRole('button', { name: 'Edit row 1', exact: true }).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Reports', exact: true });
    const region = dialog.getByRole('region', { name: 'Access rules', exact: true });
    await expect(region).toBeVisible();

    const geometry = await region.evaluate(scroller => {
      const wordsStayWhole = cell => {
        const text = cell.ownerDocument.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        for (let node = text.nextNode(); node; node = text.nextNode()) {
          for (const word of node.textContent.matchAll(/\S+/g)) {
            const range = new Range();
            range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
            if (range.getClientRects().length !== 1) return false;
          }
        }
        return true;
      };
      const table = scroller.querySelector('table'), row = table.tBodies[0].rows[0];
      const modal = scroller.closest('dialog'), root = document.documentElement, noteCell = row.cells[3];
      const lines = cell => {
        const range = new Range(); range.selectNodeContents(cell.firstElementChild || cell);
        return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
      };
      return {
        headerWordsWhole: [...table.tHead.rows[0].cells].slice(0, 4).every(wordsStayWhole),
        shortWordsWhole: [...row.cells].slice(0, 3).every(wordsStayWhole),
        firstWidth: table.tHead.rows[0].cells[0].getBoundingClientRect().width,
        noteLines: lines(noteCell),
        headingLines: lines(table.tHead.rows[0].cells[3]),
        horizontalRegion: scroller.scrollWidth > scroller.clientWidth,
        horizontalDialog: modal.scrollWidth - modal.clientWidth,
        horizontalPage: root.scrollWidth - root.clientWidth
      };
    });
    expect(geometry.headerWordsWhole).toBe(true);
    expect(geometry.shortWordsWhole).toBe(true);
    expect(geometry.firstWidth).toBeGreaterThanOrEqual(120);
    expect(geometry.noteLines).toBeGreaterThan(1);
    expect(geometry.headingLines).toBeGreaterThan(1);
    expect(geometry.horizontalRegion).toBe(true);
    expect(geometry.horizontalDialog).toBeLessThanOrEqual(1);
    expect(geometry.horizontalPage).toBeLessThanOrEqual(1);

    if (process.env.CANOPYX_CAPTURE_NESTED_LAYOUT) await page.screenshot({ path: testInfo.outputPath('columns.png') });
    await region.focus();
    const tab = process.platform === 'darwin' && browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const editFirst = region.getByRole('button', { name: 'Edit row 1', exact: true });
    await page.keyboard.press(tab);
    await expect(editFirst).toBeFocused();
    await page.keyboard.press(tab);
    await expect(region.getByRole('button', { name: 'Remove row 1', exact: true })).toBeFocused();
    await page.keyboard.press(tab);
    const down = region.getByRole('button', { name: 'Move row 1 down', exact: true });
    await expect(down).toBeFocused();
    const [button, bounds] = await Promise.all([down.boundingBox(), region.boundingBox()]);
    expect(button.x).toBeGreaterThanOrEqual(bounds.x - 1);
    expect(button.x + button.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
    if (process.env.CANOPYX_CAPTURE_NESTED_LAYOUT) await page.screenshot({ path: testInfo.outputPath('actions.png') });
    await page.keyboard.press('Space');
    await expect(region.getByRole('row').nth(1)).toContainText('Support');
    await expect(region.getByRole('button', { name: 'Edit row 2', exact: true })).toBeFocused();
    await region.getByRole('button', { name: 'Move row 1 down', exact: true }).click();
    await expect(region.getByRole('row').nth(1)).toContainText('Finance');
    await region.getByRole('button', { name: 'Move row 1 down', exact: true }).click();
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit row 1', exact: true })).toBeFocused();
    expect(await page.evaluate(() => window.flow.getValues())).toEqual({ rules: [{ name: 'Reports', access: [support, finance] }] });
  });
}
