import { expect, test } from '@playwright/test';
import { canvasHasPicture, isPhone, open, tool, watchErrors } from './helpers';

test('the release build loads, draws, and raises no errors', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.waitForTimeout(2500);
  expect(await canvasHasPicture(page)).toBe(true);
  await expect(page.locator('.topbar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('nothing runs off the side of the screen', async ({ page }) => {
  await open(page);
  await page.waitForTimeout(1000);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
  // The top bar stays one row tall on a desktop.
  if (!isPhone(page)) expect((await page.locator('.topbar').boundingBox())!.height).toBeLessThan(90);
});

test('the first-visit welcome shows once and can be skipped', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  const skip = page.getByRole('button', { name: /Skip and explore/ });
  await expect(skip).toBeVisible();
  await skip.click();
  await expect(skip).toBeHidden();
  await page.reload();
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByRole('button', { name: /Skip and explore/ })).toBeHidden();
  expect(errors).toEqual([]);
});

test('keyboard shortcuts open and close the sky map, About and the clear view', async ({ page }) => {
  test.skip(isPhone(page), 'no keyboard on a phone');
  const errors = watchErrors(page);
  await open(page);
  await page.keyboard.press('m');
  await expect(page.locator('.skymap')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.skymap')).toBeHidden();
  await page.keyboard.press('?');
  await expect(page.locator('.about')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.about')).toBeHidden();
  await page.keyboard.press('c');
  await expect(page.locator('.topbar')).toBeHidden();
  await page.keyboard.press('c');
  await expect(page.locator('.topbar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Esc closes a menu opened with the mouse', async ({ page }) => {
  test.skip(isPhone(page), 'no keyboard on a phone');
  await open(page);
  await (await tool(page, 'Tours')).click();
  await expect(page.locator('.menu-body')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-body')).toBeHidden();
});

test('every tour runs from its first step to Finish', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await open(page);
  await (await tool(page, 'Tours')).click();
  const names = await page.locator('.menu-body .chapters b, .menu-body .plate b').allTextContents();
  // The sheet also offers the welcome again; it is not a tour.
  const tours = names.filter((n) => !/^Welcome/i.test(n));
  expect(tours.length).toBeGreaterThanOrEqual(8);
  await page.locator('.menu-body .sheet-x').click();
  await expect(page.locator('.menu-body')).toBeHidden();
  for (const name of tours) {
    await (await tool(page, 'Tours')).click();
    await page.locator('.menu-body').locator('.chapters button, .plate').filter({ has: page.locator('b', { hasText: name }) }).first().click();
    const panel = page.locator('.tour');
    await expect(panel, name).toBeVisible();
    for (let i = 0; i < 40; i++) {
      await expect(panel.locator('p').first()).not.toBeEmpty();
      const next = panel.getByRole('button', { name: /Next/ });
      if (await next.count()) { await next.click(); await page.waitForTimeout(150); } else break;
    }
    await panel.getByRole('button', { name: 'Finish' }).click();
    await expect(panel, name).toBeHidden();
  }
  await expect(page.locator('.topbar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a copied link reopens the same moment', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'reading the clipboard back is only allowed in Chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  const copy = await tool(page, 'Copy link');
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await copy.click();
  // The button says "Link copied" for two seconds only, so the clipboard itself is what is checked.
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/#v=/);
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(/^http:\/\/localhost:\d+\/.*#/);
  const clock = (await page.getByText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/).first().textContent())!.slice(0, 13);
  await page.goto('about:blank');
  await page.goto(url);
  await expect(page.getByText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/).first()).toContainText(clock);
});

test('kiosk mode starts a tour by itself and hides the controls', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?kiosk=1&idle=5');
  await expect(page.locator('.tour')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.topbar')).toBeHidden();
  const first = await page.locator('.tour .dim').first().textContent();
  await expect(page.locator('.tour .dim').first()).not.toHaveText(first!, { timeout: 45_000 });
  expect(errors).toEqual([]);
});

test('the embed view loads without the site’s panels', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?embed=1');
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('.embed-credit')).toBeVisible();
  expect(errors).toEqual([]);
});
