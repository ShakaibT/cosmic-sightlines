#!/usr/bin/env node
/**
 * Writes the daily game's schedule, `src/game/schedule.generated.ts`: one picture id per day for two years.
 *
 *   node scripts/build-game.mjs            keep every day up to tomorrow as it is, re-plan the rest
 *   node scripts/build-game.mjs --check    change nothing; fail if a scheduled picture no longer exists
 *
 * Run it after adding pictures to `public/data/images/images.json`. Days already played (and today and
 * tomorrow, so no time zone sees a change) are never touched.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSchedule, dayNumber } from './lib/game.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'src', 'game', 'schedule.generated.ts');
const DAYS = 730, SEED = 20261215;

const manifest = JSON.parse(readFileSync(join(root, 'public', 'data', 'images', 'images.json'), 'utf8'));
// A puzzle needs a picture to show and a known frame on the sky.
const ids = manifest.images.filter((i) => i.kind === 'image' && i.wcs && i.preview).map((i) => i.id);
const old = existsSync(out) ? [...readFileSync(out, 'utf8').matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]) : [];

if (process.argv.includes('--check')) {
  const gone = [...new Set(old.filter((id) => !ids.includes(id)))];
  if (gone.length) { console.error(`Scheduled pictures that no longer exist: ${gone.join(', ')}`); process.exit(1); }
  console.log(`${old.length} days scheduled from ${new Set(old).size} pictures; all exist.`);
  process.exit(0);
}

const fixed = Math.max(0, Math.min(old.length, dayNumber(Date.now()) + 1));
const schedule = buildSchedule(ids, DAYS, SEED, old.slice(0, fixed));
const lines = [];
for (let i = 0; i < schedule.length; i += 6) lines.push('  ' + schedule.slice(i, i + 6).map((id) => `'${id}'`).join(', ') + ',');
writeFileSync(out, `// Written by scripts/build-game.mjs. Do not edit by hand: days already played must never change.
/** The daily game's puzzle for each day, by picture id: the first is day 1 (15 December 2026, UTC). */
export const SCHEDULE: readonly string[] = [
${lines.join('\n')}
];
`);
console.log(`Wrote ${schedule.length} days from ${ids.length} pictures; the first ${fixed} were kept as they were.`);
