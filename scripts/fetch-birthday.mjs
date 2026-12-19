#!/usr/bin/env node
/**
 * What Hubble, Webb and Roman looked at on each day they have flown, for "Your birthday sky": one small
 * file per telescope per year in public/data/birthday/, fetched by the site only for the year asked about.
 *
 *   npm run fetch:birthday                  # all three, every month not yet in the cache
 *   npm run fetch:birthday -- hubble        # one
 *   npm run fetch:birthday -- --offline     # rebuild the files from the cache, asking the archive nothing
 *
 * Source: the public observation archive (MAST, CAOM observation table, no login), science observations
 * only. Nothing is taken from NASA's "What did Hubble see on your birthday" page, which is a hand-picked
 * list of pictures; this is the observing log itself.
 *
 * Rows are asked for one year at a time, one request after another, and kept in .cache/birthday so a
 * re-run asks only for years not yet held and for the present one.
 * Each day's exposures are merged into pointings (the same rule as fetch-pointing.mjs), and the day keeps
 * the pointings with the most time on them, at most KEEP of them.
 *
 * Also writes <telescope>-days.json, the best pick of each year for every day of the year.
 *
 * A year's file: { telescope, year, source, days: { "MM-DD": [[name, raDeg, decDeg, startMinuteOfDay, minutes, instrument], ...] } }
 * with the longest first. Right ascension and declination are ICRS, to 0.001 degree.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERIC, mast, merge } from './fetch-pointing.mjs';
import { bestOf, dayPicks } from './lib/birthday.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'birthday');
const CACHE = join(ROOT, '.cache', 'birthday');
const OFFLINE = process.argv.includes('--offline');
/** A year of one telescope fits in one answer (Hubble's fullest is under 50,000 rows); asked for in smaller pages, the archive takes as long for each page. */
const PAGE = 100_000;
const MAX_COMBINED_DAYS = 0.5;

/** First month with science in the archive: Hubble launched 1990-04-24, Webb's science began 2022, Roman's 2026-09. */
const CRAFT = {
  hubble: { collection: 'HST', from: [1990, 4], mergeDeg: 0.2, levels: [1, 2, 3] },
  jwst: { collection: 'JWST', from: [2022, 2], mergeDeg: 0.2, levels: [1, 2, 3] },
  // Roman's archive has a row for each of its 18 detectors. One near the middle of the array stands for the exposure:
  // its center is about 0.1 degree from the camera's, inside the camera's 0.8 by 0.4 degree field.
  roman: { collection: 'ROMAN', from: [2026, 9], mergeDeg: 0.5, levels: [1, 2], detector: 'wfi02' },
};
const mjdOf = (y, m) => Date.UTC(y, m - 1, 1) / 86_400_000 + 40587;

/** Science rows that start in [a, b): [t_min, t_max, ra, dec, target, instrument, title]. A span over one page is split in two (the archive's pages are not in a fixed order). */
async function fetchSpan(c, a, b) {
  const filters = [
    { paramName: 'obs_collection', values: [c.collection] },
    { paramName: 'intentType', values: ['science'] },
    { paramName: 'calib_level', values: c.levels },
    { paramName: 't_min', values: [{ min: a, max: b }] },
  ];
  if (c.detector) filters.push({ paramName: 'obs_id', values: [], freeText: `%${c.detector}%` });
  const j = await mast({ service: 'Mast.Caom.Filtered', format: 'json', pagesize: PAGE, page: 1, params: { columns: 'obs_id,target_name,s_ra,s_dec,t_min,t_max,obs_title,instrument_name,calib_level', filters } });
  if (j.paging && j.paging.rowsFiltered > PAGE) {
    if (b - a < 1e-4) throw new Error(`more than ${PAGE} rows start within ${b - a} days of MJD ${a}`);
    const mid = (a + b) / 2;
    const first = await fetchSpan(c, a, mid);
    return [...first, ...(await fetchSpan(c, mid, b)).filter((r) => r[0] !== mid)];
  }
  const rows = [];
  for (const r of j.data) {
    if (r.t_min == null || r.t_max == null || r.s_ra == null || r.s_dec == null) continue;
    if (r.s_ra === 0 && r.s_dec === 0) continue;
    if (c.detector && /dark/i.test(r.obs_id ?? '')) continue;
    if (r.calib_level === 3 && r.t_max - r.t_min > MAX_COMBINED_DAYS) continue;
    rows.push([r.t_min, r.t_max, r.s_ra, r.s_dec, r.target_name ?? '', (r.instrument_name ?? '').split('/')[0], r.obs_title ?? '']);
  }
  return rows;
}

async function yearRows(key, y, now) {
  const c = CRAFT[key];
  const file = join(CACHE, key, `${y}.json`);
  // A year that ended over three months ago will not change; this year and a just-ended one are asked for again.
  const settled = now.getTime() - Date.UTC(y + 1, 0, 1) > 92 * 86_400_000;
  if (OFFLINE || settled) { try { return JSON.parse(await readFile(file, 'utf8')); } catch { if (OFFLINE) return []; } }
  const rows = await fetchSpan(c, mjdOf(y, y === c.from[0] ? c.from[1] : 1), mjdOf(y + 1, 1));
  await writeFile(file, JSON.stringify(rows));
  process.stdout.write(`  ${key} ${y}: ${rows.length} rows\n`);
  return rows;
}

async function build(key) {
  const c = CRAFT[key], now = new Date();
  await mkdir(join(CACHE, key), { recursive: true });
  await mkdir(OUT, { recursive: true });
  let files = 0, bytes = 0, empty = 0, total = 0;
  /** The same day of the year across the years: { "MM-DD": [[year, name, ra, dec, minutes, instrument], ...] }, one pick a year. */
  const across = {};
  for (let y = c.from[0]; y <= now.getUTCFullYear(); y++) {
    const rows = await yearRows(key, y, now);
    if (!rows.length) continue;
    // The instrument rides through the merge beside the name: the name that wins a pointing carries it.
    const named = rows.map((r) => [r[0], r[1], r[2], r[3], `${GENERIC.has(String(r[4]).toUpperCase()) && r[6] ? r[6] : r[4]}\u0001${r[5]}`, '', 0, '']);
    const days = dayPicks(merge(named, c.mergeDeg), y);
    const last = y === now.getUTCFullYear() ? now : new Date(Date.UTC(y, 11, 31));
    const span = Math.round((last.getTime() - Date.UTC(y, y === c.from[0] ? c.from[1] - 1 : 0, 1)) / 86_400_000) + 1;
    total += span; empty += Math.max(0, span - Object.keys(days).length);
    for (const [day, picks] of Object.entries(days)) { const p = bestOf(picks); (across[day] ??= []).push([y, p[0], p[1], p[2], p[4], p[5]]); }
    const text = JSON.stringify({ telescope: key, year: y, source: sourceOf(c), days });
    await writeFile(join(OUT, `${key}-${y}.json`), text);
    files++; bytes += text.length;
  }
  const text = JSON.stringify({ telescope: key, source: sourceOf(c), days: across });
  await writeFile(join(OUT, `${key}-days.json`), text);
  console.log(`${key}: ${files} yearly files, ${(bytes / 1e6).toFixed(2)} MB in all, and ${(text.length / 1e6).toFixed(2)} MB for the same day across the years; ${empty} of ${total} days with nothing to show`);
}
const sourceOf = (c) => `MAST CAOM, obs_collection=${c.collection}, science observations, calibration levels ${c.levels.join(', ')}${c.detector ? `, detector ${c.detector} standing for each exposure` : ''}`;

const want = process.argv.slice(2).filter((a) => a in CRAFT);
for (const key of want.length ? want : Object.keys(CRAFT)) await build(key);
