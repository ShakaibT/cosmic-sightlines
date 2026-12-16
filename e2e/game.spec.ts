import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from './helpers';

/** Today's answer, worked out the way the app does: the day number from the UTC date, and that day's entry in the schedule. */
function answer(): { id: string; title: string; day: number } {
  const root = process.cwd();
  const schedule = [...readFileSync(join(root, 'src', 'game', 'schedule.generated.ts'), 'utf8').matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
  const day = Math.floor((Date.now() - Date.UTC(2026, 11, 15)) / 86_400_000) + 1;
  const id = schedule[(day - 1) % schedule.length];
  const m = (JSON.parse(readFileSync(join(root, 'public', 'data', 'images', 'images.json'), 'utf8')) as { images: { id: string; title: string; curated: { title?: string } }[] }).images.find((i) => i.id === id)!;
  return { id, title: m.curated.title ?? m.title, day };
}

/** Everything on the page a visitor could read or inspect without tools: its text, every attribute, the title and the address. */
const pageSays = (page: Page): Promise<string> => page.evaluate(() => {
  const parts = [document.body.innerText, document.title, window.location.href];
  for (const el of document.querySelectorAll('*')) for (const a of el.attributes) parts.push(a.value);
  return parts.join('\n').toLowerCase();
});

test('the daily game: five marks on the sky, then the picture in its place, with nothing naming it beforehand', async ({ page, context, browserName }) => {
  const errors = watchErrors(page);
  const a = answer();
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/?game=1');
  const box = page.locator('.gamebox');
  await expect(box).toBeVisible();
  await expect(box).toContainText(`#${a.day}`);
  await expect(box.locator('.game-picture img')).toBeVisible();
  // The welcome does not get in the way of a game link, and the picture strip that would give it away is put away.
  await expect(page.locator('.welcome-title')).toHaveCount(0);
  await expect(page.locator('.gallery')).toBeHidden();

  // Nothing readable on the page names the picture: not its title, not its id, not its file.
  const before = await pageSays(page);
  expect(before).not.toContain(a.title.toLowerCase());
  expect(before).not.toContain(a.id);
  expect(await box.locator('.game-picture img').getAttribute('src')).toMatch(/^blob:/);

  // A click on open sky places a mark; only the button makes it a guess.
  const size = page.viewportSize()!;
  await page.locator('canvas').first().click({ position: { x: Math.round(size.width * 0.82), y: Math.round(size.height * 0.8) } });
  const go = box.getByRole('button', { name: /^Guess here/ });
  await expect(go).toBeEnabled();
  await expect(box.locator('.game-guesses li')).toHaveCount(0);
  await go.click();
  await expect(box.locator('.game-guesses li')).toHaveCount(1);
  await expect(box.locator('.game-guesses li').first()).toContainText(/away\. Go (north|south|east|west)|Found it/);

  // The marks are kept: a reload comes back to the same game.
  await page.reload();
  await expect(box.locator('.game-guesses li')).toHaveCount(1);
  expect(await pageSays(page)).not.toContain(a.title.toLowerCase());

  for (let i = 0; i < 4 && !(await box.locator('.game-end').isVisible()); i++) {
    await box.getByRole('button', { name: 'Mark the centre' }).click();
    await box.getByRole('button', { name: /^Guess here/ }).click();
  }
  const end = box.locator('.game-end');
  await expect(end).toBeVisible();
  await expect(end).toContainText(a.title);
  await expect(end).toContainText(/Won [01] of 1 day/);

  if (browserName === 'chromium') {
    await end.getByRole('button', { name: 'Copy result' }).click();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain(`Where in the sky? #${a.day}`);
    expect(text).toMatch(/[🟩🟨🟧🟥⬛]{1,5}\n/u);
    expect(text).toContain('?game=1');
    expect(text).not.toContain(a.title);
  }

  // Leaving hands back to the ordinary site with the picture open.
  await end.getByRole('button', { name: 'Explore this picture' }).click();
  await expect(box).toBeHidden();
  await expect(page.locator('.imagecard h3')).toHaveText(a.title);
  expect(errors).toEqual([]);
});

test('the game opens from the top bar and can be left part-way', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => { try { window.localStorage.setItem('cosmic-sightlines:welcomed', '1'); } catch { /* ignore */ } });
  await page.goto('/');
  await expect(page.locator('canvas').first()).toBeVisible();
  const button = page.locator('.topbar').getByRole('button', { name: 'Game', exact: true });
  if (!(await button.isVisible())) await page.locator('.tools-toggle').click();
  await button.click();
  const box = page.locator('.gamebox');
  await expect(box).toBeVisible();
  await box.getByRole('checkbox').check();
  await box.getByRole('button', { name: 'Leave the game' }).click();
  await expect(box).toBeHidden();
  // The picture strip is back, and no picture was opened.
  await expect(page.locator('.gallery')).toBeVisible();
  await expect(page.locator('.imagecard')).toHaveCount(0);
  expect(errors).toEqual([]);
});
