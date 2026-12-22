/**
 * Cover pictures for the tours, taken from the site itself: `npm run dev`, then `node scripts/tour-art.mjs`.
 * Each is one stop of its tour with every control put away (the app's view of the page), saved small.
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const STOPS = { planets: /Saturn/, moons: /Io|Europa|Titan/, voyagers: /Voyager 1/, 'black-holes': /Sagittarius/, 'other-suns': /TRAPPIST/, eclipses: /shadow cross/, 'star-life': /./, 'many-eyes': /Webb|infrared/i, fleet: /Webb|Hubble/ };
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
// No welcome over the view.
await page.addInitScript(() => window.localStorage.setItem('cosmic-sightlines:welcomed', '1'));
await page.goto(`${process.argv[2] ?? 'http://localhost:5173'}/?app=1`);
await page.waitForFunction(() => document.getElementById('boot')?.classList.contains('done') ?? true, null, { timeout: 60_000 });
await page.waitForTimeout(4000);
for (const [id, want] of Object.entries(STOPS)) {
  const title = await page.evaluate(async ([id, source]) => {
    const T = await import('/src/tours.ts'), tour = T.allTours().find((t) => t.id === id);
    const at = Math.max(0, tour.steps.findIndex((s) => new RegExp(source, 'i').test(s.title)));
    T.startTour(id);
    for (let i = 0; i < at; i++) T.tourStep(1);
    return tour.steps[at].title;
  }, [id, want.source]);
  await page.waitForTimeout(9000);
  const png = `${tmpdir()}/tour-${id}.png`, out = `public/images/tours/${id}.jpg`;
  await page.screenshot({ path: png });
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', png, '--out', out], { stdio: 'ignore' });
  console.log(id, '·', title);
}
await browser.close();
