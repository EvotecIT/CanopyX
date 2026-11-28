// The stock directory icons (CanopyStockIcons) and a tree's fixed Height, on the directory-icons example.
import { test, expect } from '@playwright/test';
import { openExample, row } from './support.mjs';

const ROWS = { 'contoso': 'domain', 'contoso/servers': 'organizational-unit', 'contoso/servers/baseline': 'link', 'contoso/default': 'policy', 'contoso/hq': 'site' };

test('stock icons draw in the runtime outline style and a tree keeps its fixed height', async ({ page }) => {
  await openExample(page, 'directory-icons.html');
  for (const id of Object.keys(ROWS)) await expect(row(page, id).locator('.cx-icon svg')).toBeVisible();
  const icons = await page.evaluate(ids => ids.map(id => {
    const svg = document.querySelector(`.cx-row[data-cx-id="${CSS.escape(id)}"] .cx-icon svg`), style = getComputedStyle(svg.querySelector('path'));
    return { stroke: style.stroke === getComputedStyle(svg).color, width: style.strokeWidth, cap: style.strokeLinecap, fill: style.fill, drawn: svg.getBBox().width > 0 };
  }), Object.keys(ROWS));
  // The sanitizer keeps the outline attributes: the text colour, 1.75 stroke, round caps and no fill.
  for (const icon of icons) expect(icon).toEqual({ stroke: true, width: '1.75px', cap: 'round', fill: 'none', drawn: true });
  // Five rows would shrink an auto-height tree; the fixed height keeps 320px.
  await page.waitForTimeout(150);
  expect(await page.locator('[data-canopyx-host]').evaluate(host => Math.round(host.getBoundingClientRect().height))).toBe(320);
});

test('a content-sized tree fragment gives its rows a visible viewport', async ({ page }) => {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const host = document.querySelector('[data-canopyx-host]');
      host.setAttribute('data-cx-height', 'auto');
      host.removeAttribute('data-cx-fixed-height');
    }, { once: true, capture: true });
  });
  await openExample(page, 'directory-icons.html');
  await expect(row(page, 'contoso')).toBeInViewport({ ratio: 0.98 });
  await expect(row(page, 'contoso/hq')).toBeInViewport({ ratio: 0.98 });
});
