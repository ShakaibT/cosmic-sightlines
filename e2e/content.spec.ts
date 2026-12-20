import { expect, test } from '@playwright/test';
import { isPhone, open, pictures, tool, watchErrors } from './helpers';

test('every image in the gallery opens its card', async ({ page }) => {
  // 114 pictures since 19 December 2026 (it was 48): about two seconds a card, with room for a slow browser.
  test.setTimeout(600_000);
  const errors = watchErrors(page);
  await open(page);
  const thumbs = (await pictures(page)).locator('.thumb');
  await expect(thumbs.first()).toBeVisible();
  const titles = await thumbs.evaluateAll((list) => list.map((b) => b.getAttribute('aria-label') ?? ''));
  expect(titles.length).toBeGreaterThanOrEqual(20);
  for (let i = 0; i < titles.length; i++) {
    await thumbs.nth(i).scrollIntoViewIfNeeded();
    await thumbs.nth(i).click();
    await expect(page.locator('.imagecard h3'), titles[i]).toHaveText(titles[i]);
    // Each card says where its picture came from.
    await expect(page.locator('.imagecard'), titles[i]).toContainText(/Credit|NASA|ESA|STScI/);
    if (isPhone(page)) { const close = page.locator('.readout .sheet-close'); if (await close.isVisible()) await close.click(); }
    else await thumbs.nth(i).click();
  }
  expect(errors).toEqual([]);
});

test('every layer can be switched off and on again', async ({ page }) => {
  // About ninety switches; a browser drawing without a graphics card takes over a second for each.
  test.setTimeout(420_000);
  const errors = watchErrors(page);
  await open(page);
  if (!(await page.locator('.layers').isVisible())) await (await tool(page, 'Layers')).click();
  await expect(page.locator('.layers')).toBeVisible();
  // The panel's sections start folded: unfold them all, outer ones first.
  for (let pass = 0; pass < 3; pass++) {
    const shut = page.locator('.layers details:not([open]) > summary');
    for (let i = (await shut.count()) - 1; i >= 0; i--) if (await shut.nth(i).isVisible()) await shut.nth(i).click();
  }
  const boxes = page.locator('.layers input[type="checkbox"]');
  const n = await boxes.count();
  expect(n).toBeGreaterThan(15);
  for (let i = 0; i < n; i++) {
    const box = boxes.nth(i);
    if (!(await box.isVisible()) || (await box.isDisabled())) continue;
    const name = (await box.evaluate((el) => el.getAttribute('aria-label') || el.closest('label')?.textContent || '')).trim().slice(0, 60);
    const was = await box.isChecked();
    const t0 = Date.now();
    await box.click();
    await expect(box, name).toBeChecked({ checked: !was });
    await box.click();
    await expect(box, name).toBeChecked({ checked: was });
    if (process.env.E2E_TIMING) console.log(`${Date.now() - t0} ms  ${was ? 'on ' : 'off'}  ${name}`);
  }
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test('search finds an object and goes to it', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  const input = page.locator('.search input');
  await input.fill('Saturn');
  await page.locator('.search').getByRole('option', { name: /^Saturn/ }).first().click();
  await expect(page.locator('.topbar')).toContainText('Saturn');
  expect(errors).toEqual([]);
});

test('the About panel credits every data source and lists the caveats', async ({ page }) => {
  await open(page);
  await (await tool(page, 'About')).click();
  const about = page.locator('.about');
  await expect(about).toBeVisible();
  for (const name of ['JPL Horizons', 'Natural Earth', 'astronomy-engine', 'Mapzen', 'Black Marble']) await expect(about, name).toContainText(name);
  await expect(about.locator('.badge, [class*="badge"]').first()).toBeAttached();
});

test('the full-image viewer opens, loads tiles and closes', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await (await pictures(page)).getByRole('button', { name: 'Orion Nebula', exact: true }).first().click();
  const tiles: number[] = [];
  page.on('response', (r) => { if (/\/(pyramids|tiles|stsci-tiles)\//.test(r.url())) tiles.push(r.status()); });
  const openViewer = page.locator('.imagecard button.primary').first();
  await openViewer.scrollIntoViewIfNeeded();
  await openViewer.click();
  await expect(page.locator('.viewer-canvas canvas').first()).toBeVisible();
  await expect.poll(() => tiles.filter((s) => s === 200).length, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer-canvas')).toBeHidden();
  expect(errors).toEqual([]);
});
