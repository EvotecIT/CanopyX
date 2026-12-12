import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { examples, nextFrames } from './support.mjs';
import { HASHES } from './csp-support.mjs';

async function openFonts(page, mode, fontGate, { preload = true } = {}) {
  await page.route('http://canopyx.test/**', async route => {
    const relative = new URL(route.request().url()).pathname.slice(1);
    const file = path.join(examples, 'fonts', relative);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    if (path.extname(file) === '.woff2' && fontGate) await fontGate;
    const type = path.extname(file) === '.woff2' ? 'font/woff2' : path.extname(file) === '.css' ? 'text/css' :
      path.extname(file) === '.js' ? 'text/javascript' : 'text/html';
    const body = fs.readFileSync(file);
    // Without the preload links the print document fetches its own font payload instead of reusing the page's.
    return route.fulfill({ contentType: type, body: type === 'text/html' && !preload ? body.toString('utf8').replace(/<link rel="preload"[^>]*>\n?/g, '') : body });
  });
  await page.goto(`http://canopyx.test/${mode}.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const host = document.querySelector('[data-canopyx-host]');
    if (host) await host.canopyx.ready;
    await document.fonts.ready;
  });
  await nextFrames(page);
}

test('print preserves the bundled font stack from an unmarked linked stylesheet', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {
    window.parent.__printedFamily = getComputedStyle(document.body).fontFamily;
  }; });
  await openFonts(page, 'plain');
  await page.locator('link[data-font-source]').evaluate(link => link.removeAttribute('data-font-source'));
  const family = await page.locator('[data-canopyx-host]').evaluate(host => getComputedStyle(host).fontFamily);
  expect(family).toMatch(/^Archivo,.*Segoe UI Variable Text/);
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all' }));
  expect(await page.evaluate(() => window.__printedFamily)).toBe(family);
});

for (const mode of ['inline', 'plain', 'hashed', 'hosted']) test(`${mode} grids and print load the bundled faces and tabular numbers`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { window.print = () => {
    window.parent.__printedFonts = {
      family: getComputedStyle(document.body).fontFamily,
      faces: [...document.fonts].map(face => ({ family: face.family.replaceAll('"', ''), status: face.status })),
      // A linked font stylesheet is linked again; an inline one's rules join the paper's constructed stylesheets.
      sources: document.head.querySelectorAll('[data-font-source]').length +
        document.adoptedStyleSheets.filter(sheet => [...sheet.cssRules].some(rule => rule.constructor.name === 'CSSFontFaceRule')).length,
      numeric: getComputedStyle(document.querySelector('.cx-print-number')).fontVariantNumeric
    };
  }; });
  await openFonts(page, mode);
  const faces = await page.evaluate(() => [...document.fonts].map(face => ({ family: face.family.replaceAll('"', ''), status: face.status })));
  expect(faces).toHaveLength(2);
  expect(faces).toEqual(expect.arrayContaining([
    { family: 'Archivo', status: 'loaded' }, { family: 'JetBrains Mono', status: 'loaded' }
  ]));
  const host = page.locator('[data-canopyx-host]');
  await expect(host).toHaveCSS('font-family', /^Archivo,/);
  expect(await host.evaluate(element => getComputedStyle(element).getPropertyValue('--hfx-font-sans').trim())).toBe('');
  await expect(page.locator('.p-mono').first()).toHaveCSS('font-family', /^"?JetBrains Mono"?,/);
  const number = page.locator('.cx-cell.cx-kind-number').first();
  await expect(number).toHaveCSS('font-variant-numeric', 'tabular-nums');
  const widths = await number.evaluate(element => {
    const probe = document.createElement('span'); element.append(probe);
    probe.textContent = '111111'; const ones = probe.getBoundingClientRect().width;
    probe.textContent = '888888'; const eights = probe.getBoundingClientRect().width;
    probe.remove(); return [ones, eights];
  });
  expect(widths[0]).toBeGreaterThan(0);
  expect(widths[0]).toBeCloseTo(widths[1], 1);
  let release, requested;
  const fontGate = new Promise(resolve => { release = resolve; });
  const stylesheetRequested = new Promise(resolve => { requested = resolve; });
  if (mode !== 'inline') await page.route('**/*', async route => {
    if (route.request().frame() !== page.mainFrame() && route.request().url().includes('canopyx-fonts')) {
      requested(); await fontGate;
    }
    await route.fallback();
  });
  const printing = page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all' }));
  if (mode !== 'inline') {
    await stylesheetRequested;
    expect(await page.evaluate(() => window.__printedFonts)).toBeUndefined();
    release();
  }
  await printing;
  const printed = await page.evaluate(() => window.__printedFonts);
  expect(printed.faces).toContainEqual({ family: 'Archivo', status: 'loaded' });
  expect(printed.faces).toHaveLength(2);
  expect(printed).toMatchObject({ family: expect.stringMatching(/^Archivo,/), sources: 1, numeric: 'tabular-nums' });
  await expect(page.locator('head [data-font-source]')).toHaveCount(1);
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const outcome of ['cancelled', 'failed']) test(`a ${outcome} print font stylesheet retires its iframe without printing`, async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { window.parent.__printed = true; }; });
  await openFonts(page, 'hashed');
  let release, requested, completed;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { requested = resolve; });
  const finished = new Promise(resolve => { completed = resolve; });
  await page.route('**/*', async route => {
    if (route.request().frame() === page.mainFrame() || !route.request().url().includes('canopyx-fonts')) return route.fallback();
    requested(); await gate;
    await route.fulfill({ status: 404, body: '' }); completed();
  });
  const printing = page.evaluate(async () => {
    window.__fontAbort = new AbortController();
    try { await document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all', signal: window.__fontAbort.signal }); return 'printed'; }
    catch (error) { return { name: error.name, message: error.message }; }
  });
  await started;
  if (outcome === 'cancelled') {
    await page.evaluate(() => window.__fontAbort.abort());
    expect(await printing).toMatchObject({ name: 'AbortError' });
  }
  release(); await finished;
  if (outcome === 'failed') expect(await printing).toMatchObject({ message: 'CanopyX: print font stylesheet failed to load.' });
  expect(await page.evaluate(() => window.__printed)).toBeUndefined();
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('a failed print font payload rejects without printing or retaining its iframe', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {
    window.parent.printedFontErrors = [...document.fonts].filter(face => face.status === 'error').map(face => face.family);
  }; });
  await openFonts(page, 'hashed', undefined, { preload: false });
  const requests = [];
  await page.route('**/*.woff2', async route => {
    if (route.request().frame() === page.mainFrame()) return route.fallback();
    requests.push(route.request().url());
    await route.fulfill({ status: 404, body: '' });
  });
  const result = await page.evaluate(async () => {
    try { await document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all' }); return 'printed'; }
    catch (error) { return error.message; }
  });
  expect(requests.length).toBeGreaterThan(0);
  expect(result, JSON.stringify(await page.evaluate(() => window.printedFontErrors))).toBe('CanopyX: print font failed to load.');
  expect(await page.evaluate(() => window.printedFontErrors)).toBeUndefined();
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('a static report with two tables loads one font payload and uses tabular numbers', async ({ page }) => {
  await openFonts(page, 'static-report');
  await expect(page.locator('table')).toHaveCount(2);
  await expect(page.locator('table').first()).toHaveCSS('font-family', /^Archivo,/);
  await expect(page.locator('table').first().locator('tbody tr').first().locator('td').last())
    .toHaveCSS('font-variant-numeric', 'tabular-nums');
  expect(await page.evaluate(() => [...document.fonts].filter(face => face.family.replaceAll('"', '') === 'Archivo' && face.status === 'loaded').length)).toBe(1);
  expect(await page.evaluate(() => [...document.fonts].length)).toBe(2);
});

test('late font loading refreshes column fitting without a manual resize', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const opening = openFonts(page, 'hashed', gate);
  await expect(page.locator('.cx-canvas .cx-row[data-cx-id]').first()).toBeVisible();
  const widths = () => page.locator('.cx-hcell').evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().width));
  const before = await widths();
  release(); await opening;
  const automatic = await widths();
  expect(automatic).not.toEqual(before);
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.autoSizeColumns());
  await nextFrames(page);
  expect(await widths()).toEqual(automatic);
});

// The print copy does not wait for an inline font stylesheet's imports (docs/plugins.md#part-stylesheets). An import with media
// "not all" can stay pending in the print frame, alone or after one that applies and loads. The inline faces still print.
for (const [imports, label, policy] of [
  ['', 'whose only import never applies', 'nonce'],
  ['@import url("extra-faces.css");', 'with a loading import and one that never applies', 'hash']
])
test(`an inline font stylesheet ${label} prints while the inactive import is pending`, async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {
    window.parent.__printedFonts = [...document.fonts].filter(face => face.status === 'loaded').map(face => face.family.replaceAll('"', ''));
  }; });
  let finishImport;
  const pendingImport = new Promise(resolve => { finishImport = resolve; });
  await page.route('http://canopyx.test/**', async route => {
    const relative = new URL(route.request().url()).pathname.slice(1), file = path.join(examples, 'fonts', relative);
    if (relative === 'extra-faces.css') return route.fulfill({ contentType: 'text/css', body: '' });
    if (relative === 'missing-faces.css') {
      if (route.request().frame() === page.mainFrame()) return route.fulfill({ contentType: 'text/css', body: '' });
      await pendingImport;
      return route.fulfill({ status: 404, contentType: 'text/css', body: '' }).catch(() => {});
    }
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    if (path.extname(file) !== '.html') return route.fulfill({ contentType: 'application/octet-stream', body: fs.readFileSync(file) });
    const html = fs.readFileSync(file, 'utf8').replace('<style data-font-source>', '<style data-font-source>' + imports + '@import url("missing-faces.css") not all;');
    const nonce = policy === 'nonce';
    const csp = nonce ? "default-src 'self'; script-src 'self' 'nonce-print-nonce'; style-src 'self' 'nonce-print-nonce'; font-src 'self' data:"
      : HASHES(null, html).replace('style-src ', "style-src 'self' ");
    return route.fulfill({ contentType: 'text/html', body: nonce ? html.replace(/<(script|style)(?=[\s>])/g, '<$1 nonce="print-nonce"') : html,
      headers: { 'content-security-policy': csp } });
  });
  await page.goto('http://canopyx.test/inline.html');
  await page.evaluate(async () => { await document.querySelector('[data-canopyx-host]').canopyx.ready; await document.fonts.ready; });
  try {
    await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all' }));
    expect(await page.evaluate(() => window.__printedFonts)).toContain('Archivo');
  } finally { finishImport(); }
});

test('print keeps the media condition of an inline font stylesheet', async ({ page }) => {
  // A font stylesheet the page does not apply (media="not all") stays unapplied on paper too.
  await page.addInitScript(() => { window.print = () => { window.parent.__mediaFonts = document.fonts.size; }; });
  await page.route('http://canopyx.test/**', route => {
    const file = path.join(examples, 'fonts', new URL(route.request().url()).pathname.slice(1));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    const html = path.extname(file) === '.html';
    return route.fulfill({ contentType: html ? 'text/html' : 'application/octet-stream',
      body: html ? fs.readFileSync(file, 'utf8').replace('<style data-font-source>', '<style data-font-source media="not all">') : fs.readFileSync(file) });
  });
  await page.goto('http://canopyx.test/inline.html');
  await page.evaluate(async () => { await document.querySelector('[data-canopyx-host]').canopyx.ready; });
  expect(await page.evaluate(() => document.fonts.size)).toBe(0);
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all' }));
  expect(await page.evaluate(() => window.__mediaFonts)).toBe(0);
});

test('print keeps the page order of inline and linked font sources', async ({ page }) => {
  // The inline source maps Archivo to the monospaced face with the same descriptors; the later linked source maps it back,
  // so it wins on screen, and must win on paper too.
  await page.addInitScript(() => { window.print = () => {
    const probe = document.createElement('span'); document.body.append(probe);
    // Letters, since the paper uses tabular numbers: a monospaced face draws both runs equally wide.
    probe.textContent = 'iiiiii'; const narrow = probe.getBoundingClientRect().width;
    probe.textContent = 'WWWWWW'; const wide = probe.getBoundingClientRect().width;
    window.parent.__printedWidths = [narrow, wide];
    window.parent.__printedArchivo = [...document.fonts].some(face => face.family.replaceAll('"', '') === 'Archivo' && face.status === 'loaded');
    const style = getComputedStyle(probe);
    window.parent.__printedFont = Object.fromEntries(['fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariantNumeric', 'letterSpacing'].map(name => [name, style[name]]));
  }; });
  await page.route('http://canopyx.test/**', route => {
    const relative = new URL(route.request().url()).pathname.slice(1), file = path.join(examples, 'fonts', relative);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    const type = path.extname(file) === '.woff2' ? 'font/woff2' : path.extname(file) === '.css' ? 'text/css' : path.extname(file) === '.js' ? 'text/javascript' : 'text/html';
    const body = type === 'text/html' ? fs.readFileSync(file, 'utf8').replace('<link data-font-source rel="stylesheet"',
      '<style data-font-source>@font-face{font-family:Archivo;font-style:normal;font-weight:100 900;src:url("plain/JetBrainsMono.woff2") format("woff2")}</style>\n<link data-font-source rel="stylesheet"') : fs.readFileSync(file);
    return route.fulfill({ contentType: type, body });
  });
  await page.goto('http://canopyx.test/plain.html');
  await page.evaluate(async () => { await document.querySelector('[data-canopyx-host]').canopyx.ready; await document.fonts.ready; });
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all' }));
  // The same runs on screen in the paper's font, in Archivo as the page resolves it and in the system fallback.
  const font = await page.evaluate(() => window.__printedFont);
  const measure = family => page.evaluate(({ font, family }) => {
    const probe = document.createElement('span'); Object.assign(probe.style, font, { fontFamily: family }); document.body.append(probe);
    probe.textContent = 'iiiiii'; const narrow = probe.getBoundingClientRect().width;
    probe.textContent = 'WWWWWW'; const wide = probe.getBoundingClientRect().width;
    probe.remove(); return [narrow, wide];
  }, { font, family });
  const archivo = await measure('Archivo'), fallback = await measure('sans-serif'), paper = await page.evaluate(() => window.__printedWidths);
  // Archivo is a proportional face that differs from the fallback, and the paper draws exactly what the screen does.
  expect(archivo[1] - archivo[0]).toBeGreaterThan(10);
  expect(Math.abs(archivo[1] - fallback[1])).toBeGreaterThan(0.5);
  expect(await page.evaluate(() => window.__printedArchivo)).toBe(true);
  expect(paper[0]).toBeCloseTo(archivo[0], 1);
  expect(paper[1]).toBeCloseTo(archivo[1], 1);
});

test('print clones a titled inline font stylesheet, so its stylesheet set survives on paper', async ({ page }) => {
  // A constructed stylesheet has no title, so a titled source keeps the clone path with its title.
  await page.addInitScript(() => { window.print = () => {
    window.parent.__titled = { clones: document.querySelectorAll('style[data-font-source][title="Archivo"]').length, sheets: document.adoptedStyleSheets.length };
  }; });
  await page.route('http://canopyx.test/**', route => {
    const file = path.join(examples, 'fonts', new URL(route.request().url()).pathname.slice(1));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    const html = path.extname(file) === '.html';
    return route.fulfill({ contentType: html ? 'text/html' : 'application/octet-stream',
      body: html ? fs.readFileSync(file, 'utf8').replace('<style data-font-source>', '<style data-font-source title="Archivo">') : fs.readFileSync(file) });
  });
  await page.goto('http://canopyx.test/inline.html');
  await page.evaluate(async () => { await document.querySelector('[data-canopyx-host]').canopyx.ready; });
  await page.evaluate(() => document.querySelector('[data-canopyx-host]').canopyx.print({ scope: 'all' }));
  // The paper's own rules are still one constructed stylesheet; the font source is a clone with its title.
  expect(await page.evaluate(() => window.__titled)).toEqual({ clones: 1, sheets: 1 });
});
