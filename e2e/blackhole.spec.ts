import { expect, test } from '@playwright/test';
import { canvasHasPicture, open, watchErrors } from './helpers';

test('search flies to Sagittarius A*: its measurements, the picture laid over it, S2 on its orbit, and the way out', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.locator('#search').fill('Sagittarius A');
  await page.locator('.search li', { hasText: 'Sagittarius A*' }).first().click();
  const panel = page.getByRole('group', { name: 'Black hole Sagittarius A*' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('4.297 ± 0.012 million Suns');
  await expect(panel).toContainText('53.3 millionths of an arcsecond');
  await expect(panel).toContainText('measured a ring 51.8 ± 2.3');
  await expect(page.locator('.label-pin span', { hasText: 'Sagittarius A*' })).toBeVisible();
  // Nothing of the solar system is named from 27,000 light-years away.
  await expect(page.locator('.label', { hasText: /^Roman$/ })).toHaveCount(0);
  expect(await canvasHasPicture(page)).toBe(true);
  // The Event Horizon Telescope's picture, with the ring it measured and how the picture was sized.
  await panel.getByLabel(/Lay the Event Horizon Telescope’s picture/).check();
  await expect(page.locator('.label span', { hasText: 'Measured ring, 51.8 ± 2.3 µas' })).toBeVisible({ timeout: 15_000 });
  await expect(panel.locator('.badge-approximate')).toContainText('No scale is published');
  await panel.getByLabel(/Lay the Event Horizon Telescope’s picture/).uncheck();
  // The pass of May 2018: the date goes back to five months before it and S2 is named on its orbit.
  await panel.getByRole('button', { name: 'Watch the 2018 pass' }).click();
  await expect(panel).toContainText(/S2 on \d+ \w+ 201[78]/);
  await expect(panel).toContainText('next 19 May 2018');
  await expect(page.locator('.label span', { hasText: /^S2$/ })).toBeVisible({ timeout: 15_000 });
  await panel.getByRole('button', { name: 'Leave this black hole' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.label span', { hasText: /^S2$/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a link opens M87*, which has no circling stars to show', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, '/#v=1&f=m87star&d=5.8e11');
  const panel = page.getByRole('group', { name: 'Black hole M87*' });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('6.5 ± 0.7 billion Suns');
  await expect(panel).toContainText('measured a ring 42 ± 3');
  await expect(panel.getByRole('button', { name: 'Watch the 2018 pass' })).toHaveCount(0);
  await panel.getByLabel(/Our solar system at the same scale/).check();
  await expect(page.locator('.label span', { hasText: 'Neptune’s orbit' })).toBeVisible({ timeout: 15_000 });
  expect(await canvasHasPicture(page)).toBe(true);
  expect(errors).toEqual([]);
});
