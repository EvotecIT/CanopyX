// File fields (docs/flow-inputs.md#files): choosing and dropping files, the refusals, the busy state while files are read, the
// { name, type, size, data } answer, the review page, drafts that never keep files, and a narrow screen with a long name.
import { test, expect } from '@playwright/test';
import { openFieldFlow } from './flow-page-support.mjs';

const fileField = (extra = {}) => ({ id: 'attachment', type: 'file', label: 'Attachment', ...extra });
const open = (page, extra, options = {}) => openFieldFlow(page, [fileField(extra), ...(options.fields || [])], { parts: ['flow-file', ...(options.parts || [])], extra: options.extra });
const value = page => page.evaluate(() => window.flow.getValues().attachment);
const upload = (name, text, mimeType = 'text/plain') => ({ name, mimeType, buffer: Buffer.from(text) });
const encoded = text => Buffer.from(text).toString('base64');
const input = page => page.locator('.cx-flow-file input[type=file]');
const message = page => page.locator('.cx-flow-type-file .cx-flow-error');

async function drop(page, files) {
  await page.locator('.cx-flow-file').evaluate((zone, list) => {
    const transfer = new DataTransfer();
    for (const [name, type, text] of list) transfer.items.add(new File([text], name, { type }));
    for (const type of ['dragenter', 'dragover', 'drop']) zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, files);
}

test('a chosen file becomes the answer; choosing again replaces it, Remove empties it, and an empty required field stops Next', async ({ page }) => {
  await open(page, { required: true });
  await expect(page.getByRole('group', { name: 'Attachment' })).toBeVisible();
  await expect(input(page)).toHaveAccessibleName('Attachment Choose a file');
  expect(await value(page)).toEqual([]);
  await input(page).setInputFiles(upload('notes.txt', 'hello'));
  await expect.poll(() => value(page)).toEqual([{ name: 'notes.txt', type: 'text/plain', size: 5, data: encoded('hello') }]);
  await input(page).setInputFiles(upload('other.txt', 'abcdef'));
  await expect.poll(() => value(page)).toEqual([{ name: 'other.txt', type: 'text/plain', size: 6, data: encoded('abcdef') }]);
  await expect(page.locator('.cx-flow-file-item')).toHaveText(['other.txt6 B×']);
  await page.getByRole('button', { name: 'Remove other.txt' }).click();
  expect(await value(page)).toEqual([]);
  await expect(input(page)).toBeFocused();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(message(page)).toHaveText('Attachment is required.');
});

test('dropped files join a multiple field in order; too large, unaccepted or too many files are refused by name and change nothing', async ({ page }) => {
  await open(page, { multiple: true, accept: ['.PEM', 'image/*'], maxBytes: 8, validation: { maxItems: 3 } });
  await expect(input(page)).toHaveAccessibleName('Attachment (optional) Choose files');
  await drop(page, [['key.pem', '', 'k1'], ['shot.png', 'image/png', 'png']]);
  await expect.poll(() => value(page)).toEqual([{ name: 'key.pem', type: '', size: 2, data: encoded('k1') }, { name: 'shot.png', type: 'image/png', size: 3, data: encoded('png') }]);
  await drop(page, [['big.png', 'image/png', 'x'.repeat(9)]]);
  await expect(message(page)).toHaveText('big.png is larger than 8 B.');
  await input(page).setInputFiles(upload('notes.txt', 'hi'));
  await expect(message(page)).toHaveText('notes.txt is not a type this field accepts.');
  await drop(page, [['a.pem', '', 'a'], ['b.pem', '', 'b']]);
  await expect(message(page)).toHaveText('Attachment allows at most 3.');
  expect((await value(page)).map(file => file.name)).toEqual(['key.pem', 'shot.png']);
  // The refusal does not hold the step: the answer itself is fine.
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.cx-flow-review')).toContainText('key.pem (2 B), shot.png (3 B)');
});

test('the field is busy while files are read: the step waits, then the answer submits', async ({ page }) => {
  await page.addInitScript(() => {
    const read = FileReader.prototype.readAsDataURL;
    const gate = new Promise(resolve => { window.releaseReads = resolve; });
    FileReader.prototype.readAsDataURL = function (file) { gate.then(() => read.call(this, file)); };
  });
  await open(page, { required: true });
  await input(page).setInputFiles(upload('slow.txt', 'slow'));
  await expect(page.locator('.cx-flow-file')).toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(message(page)).toHaveText('Reading slow.txt…');
  await expect(page.locator('.cx-flow-review')).toHaveCount(0);
  await page.evaluate(() => window.releaseReads());
  await expect(message(page)).toBeHidden();
  await expect(page.locator('.cx-flow-file')).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.cx-flow-review')).toContainText('slow.txt (4 B)');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => page.evaluate(() => window.submitted[0]?.attachment)).toEqual([{ name: 'slow.txt', type: 'text/plain', size: 4, data: encoded('slow') }]);
});

test('a read that finishes after the reader went Back still becomes the answer', async ({ page }) => {
  await page.addInitScript(() => {
    const read = FileReader.prototype.readAsDataURL;
    const gate = new Promise(resolve => { window.releaseReads = resolve; });
    FileReader.prototype.readAsDataURL = function (file) { gate.then(() => read.call(this, file)); };
  });
  await open(page, {}, { extra: { steps: [
    { id: 'first', title: 'First', fields: [{ id: 'note', type: 'text', label: 'Note' }] },
    { id: 'files', title: 'Files', fields: [fileField()] }, { id: 'review', type: 'review' }] } });
  await page.getByRole('button', { name: 'Next' }).click();
  await input(page).setInputFiles(upload('slow.txt', 'slow'));
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('textbox', { name: 'Note' })).toBeVisible();
  await page.evaluate(() => window.releaseReads());
  await expect.poll(() => value(page)).toEqual([{ name: 'slow.txt', type: 'text/plain', size: 4, data: encoded('slow') }]);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.cx-flow-file')).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.cx-flow-review')).toContainText('slow.txt (4 B)');
});

test('answers the host sets while a file is still read replace it, and the cancelled read does not clear them', async ({ page }) => {
  await open(page);
  const replacement = [{ name: 'set.txt', type: 'text/plain', size: 3, data: encoded('set') }];
  // The drop starts a read and the host sets the answer in the same turn, so the read is cancelled while it runs.
  await page.locator('.cx-flow-file').evaluate((zone, files) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['slow'], 'slow.txt', { type: 'text/plain' }));
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    window.flow.setValues({ attachment: files });
  }, replacement);
  await expect(page.locator('.cx-flow-file-name')).toHaveText(['set.txt']);
  await expect(page.locator('.cx-flow-file')).not.toHaveAttribute('aria-busy', 'true');
  expect(await value(page)).toEqual(replacement);
});

test('drafts keep the other answers but never the files, and a restored draft leaves the field empty', async ({ page }) => {
  await open(page, {}, { parts: ['flow-host', 'flow-drafts'], fields: [{ id: 'note', type: 'text', label: 'Note' }], extra: { draft: 'session' } });
  await page.getByRole('textbox', { name: 'Note' }).fill('kept');
  await input(page).setInputFiles(upload('notes.txt', 'hello'));
  await expect.poll(() => value(page)).toHaveLength(1);
  await page.evaluate(() => window.flow.saveDraft());
  const stored = JSON.parse(await page.evaluate(() => sessionStorage.getItem('canopyx:flow-draft:fields')));
  expect(stored.values).toEqual({ note: 'kept' });
  stored.values.attachment = [{ name: 'planted.txt', type: '', size: 1, data: 'YQ==' }];
  await page.evaluate(draft => sessionStorage.setItem('canopyx:flow-draft:fields', draft), JSON.stringify(stored));
  await page.reload();
  await page.getByRole('button', { name: 'Resume where you left off' }).click();
  await expect.poll(() => page.evaluate(() => window.flow.getValues())).toEqual({ note: 'kept', attachment: [] });
});

test('a long file name wraps inside a 375 pixel screen, left to right and right to left', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await open(page);
  const name = 'quarterly-infrastructure-capacity-report-for-the-north-european-datacentre-region-' + 'x'.repeat(120) + '.pdf';
  await input(page).setInputFiles(upload(name, 'pdf', 'application/pdf'));
  await expect(page.locator('.cx-flow-file-name')).toHaveText(name);
  for (const dir of ['ltr', 'rtl']) {
    await page.evaluate(direction => { document.documentElement.dir = direction; }, dir);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const box = await page.locator('.cx-flow-file').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  }
});
