import { statSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { isPhone, open, tool, watchErrors } from './helpers';

test.describe('night sky', () => {
  test('stands at the browser’s location, and keeps it out of shared links', async ({ page, context, browserName }) => {
    const errors = watchErrors(page);
    // A made-up place for the test: the middle of the South Atlantic.
    await context.grantPermissions(browserName === 'chromium' ? ['geolocation', 'clipboard-read', 'clipboard-write'] : ['geolocation']);
    await context.setGeolocation({ latitude: -37.11, longitude: -12.28 });
    await open(page);
    await (await tool(page, 'Night sky')).click();
    await page.getByRole('button', { name: 'Use my location' }).click();
    const box = page.locator('.nightbox');
    if (isPhone(page)) await box.getByRole('button', { name: /Night sky/ }).click();
    await expect(box).toContainText('Your location');
    await expect(box).toContainText('37.11°S 12.28°W');
    await expect(box).toContainText(/Facing [NSEW]+, \d+° above the horizon/);
    await expect(page.locator('.label-cardinal').first()).toBeAttached();
    if (browserName === 'chromium' && !isPhone(page)) {
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await (await tool(page, 'Copy link')).click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/#v=/);
      const url = await page.evaluate(() => navigator.clipboard.readText());
      expect(url).not.toMatch(/37\.1|12\.2|observer/);
    }
    await box.getByRole('button', { name: 'Leave' }).click();
    await expect(box).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('stands at a typed city, turns to look up, and leaves', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    await (await tool(page, 'Night sky')).click();
    await page.getByLabel('City, or latitude and longitude').fill('Toky');
    await page.getByRole('button', { name: /^Tokyo, Japan/ }).click();
    const box = page.locator('.nightbox');
    if (isPhone(page)) await box.getByRole('button', { name: /Night sky/ }).click();
    await expect(box).toContainText('Tokyo, Japan');
    await box.getByRole('button', { name: 'Up', exact: true }).click();
    await expect(box).toContainText('90° above the horizon');
    await box.getByRole('button', { name: 'Change place' }).click();
    await page.getByLabel('City, or latitude and longitude').fill('51.5, -0.13');
    await page.getByRole('button', { name: /^Stand at 51\.50°N 0\.13°W/ }).click();
    if (isPhone(page)) await box.getByRole('button', { name: /Night sky/ }).click();
    await expect(box).toContainText('51.50°N 0.13°W');
    await box.getByRole('button', { name: 'Leave' }).click();
    await expect(box).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('saving the view', () => {
  test('a picture lands as a PNG file', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    await page.waitForTimeout(1500);
    await (await tool(page, 'Capture')).click();
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 45_000 }), page.getByRole('button', { name: /Save picture/ }).click()]);
    expect(file.suggestedFilename()).toMatch(/^cosmic-sightlines.*\.png$/);
    expect(statSync(await file.path()).size).toBeGreaterThan(20_000);
    expect(errors).toEqual([]);
  });

  test('a five-second video lands as a file this browser can make', async ({ page, browserName }) => {
    test.setTimeout(240_000);
    const errors = watchErrors(page);
    await open(page);
    await page.waitForTimeout(1500);
    await (await tool(page, 'Capture')).click();
    const menu = page.locator('.capture-menu');
    await menu.locator('label.cap-row', { hasText: 'Length' }).locator('select').selectOption('5');
    const record = menu.getByRole('button', { name: /^Record/ });
    const note = (await record.textContent()) ?? '';
    test.skip(/cannot record video/.test(note), `${browserName}: the app says this browser cannot record`);
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 200_000 }), record.click()]);
    expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
    expect(statSync(await file.path()).size).toBeGreaterThan(30_000);
    test.info().annotations.push({ type: 'video format', description: `${browserName}: ${file.suggestedFilename().split('.').pop()}, ${statSync(await file.path()).size} bytes` });
    expect(errors).toEqual([]);
  });
});

test('the compare divider moves when dragged, by mouse or by touch', async ({ page, browserName }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.locator('.gallery').getByRole('button', { name: 'Orion Nebula', exact: true }).first().click();
  const start = page.getByRole('button', { name: /^Compare with/ }).first();
  await start.scrollIntoViewIfNeeded();
  await start.click();
  if (isPhone(page)) { const close = page.locator('.readout .sheet-close'); if (await close.isVisible()) await close.click(); }
  const grip = page.locator('.compare-grip');
  await expect(grip).toBeVisible();
  const before = Number(await grip.getAttribute('aria-valuenow'));
  const at = (await grip.boundingBox())!, x = at.x + at.width / 2, y = at.y + at.height / 2;
  if (isPhone(page) && browserName === 'chromium') {
    // A real touch drag, sent through the browser's own input pipeline (only Chromium lets a test do this).
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, px: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x: px, y }] });
    await touch('touchStart', x);
    for (const dx of [-15, -40, -70, -90]) await touch('touchMove', x + dx);
    await touch('touchEnd', x - 90);
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 40, y, { steps: 4 });
    await page.mouse.move(x - 90, y, { steps: 4 });
    await page.mouse.up();
  }
  await expect.poll(async () => Number(await grip.getAttribute('aria-valuenow'))).toBeLessThan(before - 3);
  await grip.focus();
  const mid = Number(await grip.getAttribute('aria-valuenow'));
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Number(await grip.getAttribute('aria-valuenow'))).toBeGreaterThan(mid);
  expect(errors).toEqual([]);
});

test('on a phone the tools fold into one menu and panels open as sheets', async ({ page }) => {
  test.skip(!isPhone(page), 'phone layout only');
  const errors = watchErrors(page);
  await open(page);
  await page.locator('.tools-toggle').click();
  for (const name of ['Tours', 'Sky map', 'Night sky', 'Capture', 'Settings', 'About']) await expect(page.locator('.topbar').getByRole('button', { name, exact: true })).toBeVisible();
  await page.locator('.topbar').getByRole('button', { name: 'Details', exact: true }).click();
  const sheet = page.locator('.readout');
  await expect(sheet).toBeVisible();
  const box = (await sheet.boundingBox())!, view = page.viewportSize()!;
  expect(Math.round(box.width)).toBe(view.width);
  expect(box.y + box.height).toBeGreaterThan(view.height - 2);
  // The Focus dropdown stays inside the sheet.
  const pick = (await sheet.locator('.row select').first().boundingBox())!;
  expect(pick.x + pick.width).toBeLessThanOrEqual(view.width);
  expect(errors).toEqual([]);
});

test('Settings holds music and picture quality; music is on unless switched off, and the choice sticks', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await (await tool(page, 'Settings')).click();
  const menu = page.locator('.settings.all');
  await expect(menu).toBeVisible();
  const play = menu.getByRole('checkbox', { name: /Play music/ });
  await expect(play).toBeChecked();
  for (const name of ['low', 'medium', 'high']) await expect(menu.getByRole('radio', { name: new RegExp(`^${name}`) })).toBeVisible();
  // The whole menu is on screen (on a phone, inside the tool list).
  const box = (await menu.boundingBox())!, view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  await play.click();
  await expect(play).not.toBeChecked();
  await page.reload();
  await expect(page.locator('canvas').first()).toBeVisible();
  await (await tool(page, 'Settings')).click();
  await expect(page.locator('.settings.all').getByRole('checkbox', { name: /Play music/ })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('a kiosk screen and an embed do not start music by themselves', async ({ page }) => {
  // Note every audio context the page makes, before any of its code runs.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    for (const k of ['AudioContext', 'webkitAudioContext']) {
      const Real = w[k] as (new (...a: unknown[]) => object) | undefined;
      if (Real) w[k] = class extends Real { constructor(...a: unknown[]) { super(...a); w.__audioStarted = true; } };
    }
  });
  for (const path of ['/?kiosk=1', '/?embed=1']) {
    await page.goto(path);
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.mouse.click(200, 300);
    await page.waitForTimeout(800);
    // Sound would need a running audio context; none is made.
    const running = await page.evaluate(() => (window as unknown as { __audioStarted?: boolean }).__audioStarted === true);
    expect(running, path).toBe(false);
  }
});

test.describe('identify and measure', () => {
  test('goes to typed coordinates and measures an angle between two clicks', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    await (await tool(page, 'Measure')).click();
    const box = page.locator('.measurebox');
    await expect(box).toBeVisible();
    // Typed coordinates: nonsense is refused with a hint, a real position turns the view there.
    await box.getByLabel(/Go to coordinates/).fill('Crab Nebula');
    await expect(box.getByRole('button', { name: 'Go' })).toBeDisabled();
    await box.getByLabel(/Go to coordinates/).fill('05:34:32 +22:00:52');
    await box.getByRole('button', { name: 'Go' }).click();
    await expect(box.locator('.coords')).toContainText(/05h 34m 3\d\.\ds\s+\+22° 00′/, { timeout: 15_000 });
    // The ruler: two clicks on the sky give an angle. (Identify is not exercised here: it needs SIMBAD.)
    await box.getByRole('button', { name: 'Ruler' }).click();
    const c = (await page.locator('canvas').first().boundingBox())!;
    // On a phone the panel covers the upper half and the corner buttons the row above the time bar; click between them.
    const y = c.y + c.height * (isPhone(page) ? 0.72 : 0.5);
    await page.mouse.click(c.x + c.width * 0.45, y);
    await expect(box).toContainText('Now the second point');
    await page.mouse.click(c.x + c.width * 0.6, y);
    await expect(box).toContainText(/[\d.]+[°′″] apart/);
    await box.getByLabel('Distance in light-years').fill('1000');
    await expect(box).toContainText(/that is [\d.,]+ light-years across/);
    await box.getByRole('button', { name: /Close/ }).click();
    await expect(box).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test('a planetary system opens from search, compares with ours, and closes', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.locator('.search input').fill('TRAPPIST');
  await page.locator('.search').getByRole('option', { name: /^TRAPPIST-1/ }).first().click();
  const panel = page.locator('.systembox');
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await expect(panel).toContainText('7 known planets');
  await expect(panel).toContainText('TRAPPIST-1 e');
  await expect(panel).toContainText('in the habitable zone');
  await expect(page.locator('.label-exo').first()).toBeAttached();
  await panel.getByRole('checkbox').check();
  await expect(page.locator('.label-ours').first()).toBeAttached();
  await panel.getByRole('button', { name: 'Leave this planetary system' }).click();
  await expect(panel).toBeHidden();
  expect(errors).toEqual([]);
});

test('eclipses: the menu jumps to the next solar and lunar eclipse and says what the shadow is doing', async ({ page }) => {
  const errors = watchErrors(page);
  // Twelve days before the total solar eclipse of 2 August 2027 (greatest at 10:07 Terrestrial Time over Egypt, NASA).
  await open(page, '/#v=1&t=2027-07-21T00:00:00Z');
  // The link's time is applied once the app's data has loaded; the jumps start from the clock, so wait for it.
  await expect(page.getByText(/2027-07-21 \d\d:\d\d:\d\d UTC/).first()).toBeVisible({ timeout: 30_000 });
  const menu = page.locator('.panel.layers');
  if (!(await menu.isVisible())) await (await tool(page, 'Layers')).click();
  await expect(menu).toBeVisible();
  // Open a folded part of the menu by its heading, if it is not open already.
  const unfold = async (title: string) => {
    const part = menu.locator('details').filter({ has: page.locator(`summary:text-is("${title}")`) }).last();
    if (!(await part.evaluate((d) => (d as HTMLDetailsElement).open))) await part.locator('summary').first().click();
  };
  await unfold('Go to');
  await unfold('Eclipses');
  const box = menu.locator('.eclipses');
  await expect(box).toContainText('No eclipse at the time shown');
  await expect(box).toContainText(/Moon: (waning|waxing|full|new|first|last)/);
  await box.getByRole('button', { name: 'Next solar eclipse' }).click();
  await expect(box).toContainText('Total solar eclipse');
  // The shadow's centre: NASA gives 26°N 33°E, to the whole degree.
  await expect(box).toContainText(/on the ground at 25\.\d°N 3[23]\.\d°E/);
  await expect(page.getByText(/2027-08-02 10:0[67]:\d\d UTC/).first()).toBeVisible();
  // The lunar eclipse before it that reaches the umbra: the partial one of 28 August 2026.
  await box.getByRole('button', { name: 'Previous lunar eclipse' }).click();
  await expect(box).toContainText(/Partial lunar eclipse: 9\d% of the Moon’s width is inside Earth’s umbra/);
  await expect(page.getByText(/2026-08-28 04:1[23]:\d\d UTC/).first()).toBeVisible();
  // The shaders that draw the shadows compiled and the scene is still drawing: a shader that fails logs an error.
  await page.waitForTimeout(1000);
  expect(errors).toEqual([]);
});
