import { expect, test } from '@playwright/test';
import { canvasHasPicture, open, tool, watchErrors } from './helpers';

test('the size line-up opens on the ladder, walks up it and can be left', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await (await tool(page, 'Sizes')).click();
  const panel = page.getByRole('group', { name: 'Size line-up' });
  await expect(panel).toBeVisible();
  // The ladder starts on its smallest thing, alone.
  await expect(panel.locator('.lineup-words')).toHaveText('Hubble: 13.2 m long.');
  await expect(page.locator('.label-lineup span', { hasText: /Hubble\s+13\.2 m long/ })).toBeVisible();
  await panel.getByRole('button', { name: 'Larger ›' }).click();
  await expect(panel.locator('.lineup-words')).toHaveText('The ISS is 8.3 times as wide as Hubble.');
  await expect(page.locator('.label-lineup span', { hasText: /ISS\s+109 m long/ })).toBeVisible();
  // The whole row: the two ends are compared, and the largest star carries its range.
  await panel.getByRole('button', { name: 'All', exact: true }).click();
  await expect(panel.locator('.lineup-words')).toContainText('VY Canis Majoris is between');
  await expect(page.locator('.label-lineup span', { hasText: /VY Canis Majoris\s+1,300 to 1,540 × the Sun’s width/ })).toBeVisible();
  expect(await canvasHasPicture(page)).toBe(true);
  // Nothing of the real solar system is named on the stage.
  await expect(page.locator('.label', { hasText: /^Roman$/ })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Leave the size line-up' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.label-lineup')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a link reopens a line-up, and both names fit on the screen', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, '/#v=1&lu=earth-sun');
  const panel = page.getByRole('group', { name: 'Size line-up' });
  await expect(panel.locator('.lineup-words')).toHaveText('The Sun is 109 times as wide as Earth, and 1.3 million times its volume.');
  const view = page.viewportSize()!;
  for (const name of [/Earth\s+12,756 km across/, /Sun\s+1\.39 million km across/]) {
    const label = page.locator('.label-lineup span', { hasText: name });
    await expect(label).toBeVisible();
    // Give the view a moment to settle on the room the panels leave.
    await expect.poll(async () => { const b = await label.boundingBox(); return !!b && b.x >= 0 && b.x + b.width <= view.width && b.y >= 0 && b.y + b.height <= view.height; }, { timeout: 10_000 }).toBe(true);
  }
  // Something can be added to the row and taken out again.
  await panel.locator('.lineup-pick select').first().selectOption('jupiter');
  await expect(panel.locator('.lineup-list li')).toHaveCount(3);
  await panel.getByRole('button', { name: 'Take Jupiter out of the row' }).click();
  await expect(panel.locator('.lineup-list li')).toHaveCount(2);
  expect(errors).toEqual([]);
});
