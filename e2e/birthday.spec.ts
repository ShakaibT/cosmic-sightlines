import { expect, test } from '@playwright/test';
import { open, saved, tool, watchErrors } from './helpers';

test('your birthday sky: a date gives what Hubble saw, a star and a card, and the date goes nowhere', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  // Every address the page asks for, to show the date is never sent.
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await open(page);
  await (await tool(page, 'Birthday')).click();
  const panel = page.getByRole('group', { name: 'Your birthday sky' });
  await expect(panel).toBeVisible();
  // 1 April 1995: the day Hubble took the picture of the Eagle Nebula's pillars (target "M16-A" in the archive).
  await panel.locator('input[type="date"]').fill('1995-04-01');
  await expect(panel.locator('h3')).toHaveText('1 April 1995');
  const hubble = panel.locator('.birth-craft').filter({ has: page.locator('h4', { hasText: 'Hubble' }) });
  await expect(hubble.locator('.birth-list button').first()).toContainText('M16');
  await expect(hubble.locator('.birth-list button').first()).toContainText('Pillars of Creation');
  // Webb had not flown: the same day in later years is offered instead.
  await expect(panel.locator('.birth-craft').filter({ has: page.locator('h4', { hasText: 'Webb' }) })).toContainText('had not flown yet');
  // A star, with its distance and the uncertainty.
  await expect(panel.locator('.birth-star')).toContainText(/\d+\.\d+ ± \d+\.\d+ light-years away, in /);
  // Flying to the observation marks it on the sky.
  await hubble.locator('.birth-list button').first().click();
  await expect(page.locator('.label-pin', { hasText: 'M16' })).toBeAttached();
  // The card saves under a name with no date, and the year box starts unticked.
  await expect(panel.getByRole('checkbox', { name: 'Show the year on the card' })).not.toBeChecked();
  const file = await saved(page, panel.getByRole('button', { name: 'Save 4:5' }));
  expect(file.suggestedFilename()).toBe('my-birthday-sky-4x5.png');
  // The date is in no address, no request beyond the year's file, and nothing kept on the device.
  expect(page.url()).not.toMatch(/1995|04-01/);
  expect(asked.filter((u) => /04-01|1995-04/.test(u))).toEqual([]);
  expect(await page.evaluate(() => JSON.stringify({ ...window.localStorage, ...window.sessionStorage }))).not.toMatch(/1995/);
  await panel.getByRole('button', { name: 'Leave your birthday sky' }).click();
  await expect(panel).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('your birthday sky refuses a date in the future and has no star for a baby', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await (await tool(page, 'Birthday')).click();
  const panel = page.getByRole('group', { name: 'Your birthday sky' });
  await panel.locator('input[type="date"]').fill('2026-11-01');
  await expect(panel).toContainText('has not reached another star yet');
  await expect(panel.locator('.birth-craft').filter({ has: page.locator('h4', { hasText: 'Roman' }) }).locator('.birth-list button').first()).toBeVisible();
  expect(errors).toEqual([]);
});
