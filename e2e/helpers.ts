import { expect, type Download, type Locator, type Page } from '@playwright/test';

/** Errors the page raised, minus noise that is not the app's: analytics blocked on localhost, and live map or survey tiles the test machine may not reach. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  // Visitor counting is not for test runs: keep it from loading at all.
  void page.route(/cloudflareinsights\.com/, (r) => r.abort());
  const noise = /cloudflareinsights|beacon\.min\.js|gibs\.earthdata|tiles\.maps\.eox|basemap\.nationalmap|elevation-tiles-prod|alasky|cds\.unistra|Failed to load resource|net::ERR|NetworkError|Load failed|access control checks|Access-Control-Allow-Origin/i;
  page.on('pageerror', (e) => { if (!noise.test(e.message)) errors.push(`pageerror: ${e.message}`); });
  // Anything the content security policy blocks is always an error, whatever it was.
  page.on('console', (m) => { if (/Content Security Policy|Content-Security-Policy|violates the following/i.test(m.text())) errors.push(`policy: ${m.text()}`); });
  page.on('console', (m) => { if (m.type() === 'error' && !noise.test(m.text())) errors.push(`console: ${m.text()}`); });
  return errors;
}

/** Open the app with the first-visit welcome already seen, and wait until the scene is drawing. */
export async function open(page: Page, path = '/'): Promise<void> {
  await page.addInitScript(() => { try { window.localStorage.setItem('cosmic-sightlines:welcomed', '1'); } catch { /* ignore */ } });
  await page.goto(path);
  await expect(page.locator('canvas').first()).toBeVisible();
  // The clock line shows a UTC time once the engine has stepped.
  await expect(page.getByText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/).first()).toBeVisible();
}

export const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 1000) < 760;

/** The other ways to look sit in the Views sheet; the tests keep the short names they had as top-bar buttons. */
const VIEWS: Record<string, string> = { 'Sky map': 'Sky map', 'Night sky': 'Night sky', Measure: 'Measure', Sizes: 'Size line-up', Game: 'Daily game', Birthday: 'Your birthday sky' };

/** A top-bar tool, or an entry of the Views sheet: on a phone the tools are folded into one menu, opened first. */
export async function tool(page: Page, name: string | RegExp) {
  if (typeof name === 'string' && VIEWS[name]) {
    const fold = page.locator('.tools-toggle');
    if ((await fold.isVisible()) && (await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
    const menu = page.locator('.tools .menu.sheet').nth(1);
    if (!(await menu.locator('.menu-body').isVisible())) await menu.locator('> button').click();
    return menu.locator('.chapters button').filter({ has: page.locator('b', { hasText: new RegExp(`^${VIEWS[name]}`) }) }).first();
  }
  const button = page.locator('.topbar').getByRole('button', { name, exact: typeof name === 'string' });
  if (!(await button.first().isVisible())) await page.locator('.tools-toggle').click();
  return button.first();
}

/** The tray of telescope pictures, opened from the top bar if it is shut. */
export async function pictures(page: Page): Promise<Locator> {
  const tray = page.locator('.gallery');
  if (!(await tray.isVisible())) await (await tool(page, /^Pictures/)).click();
  await expect(tray).toBeVisible();
  return tray;
}

/** Whether the picture on the canvas is more than a blank frame: counts distinct colors in a screenshot of it. */
export async function canvasHasPicture(page: Page): Promise<boolean> {
  const shot = await page.locator('canvas').first().screenshot();
  const seen = new Set<number>();
  for (let i = 0; i < shot.length; i += 997) seen.add(shot[i]);
  return shot.length > 20_000 && seen.size > 40;
}

/**
 * Click something that saves a file and return the file. On a phone that can pass files to other apps
 * the site first asks whether to share or save; the test chooses to save.
 */
export async function saved(page: Page, button: Locator, timeout = 45_000): Promise<Download> {
  const file = page.waitForEvent('download', { timeout });
  await button.click();
  const ask = page.locator('.capture-ready');
  await Promise.race([file.catch(() => null), ask.waitFor({ timeout }).catch(() => null)]);
  if (await ask.isVisible()) await ask.getByRole('button', { name: 'Save to this device' }).click();
  return file;
}
