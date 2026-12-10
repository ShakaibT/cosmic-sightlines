#!/usr/bin/env node
/**
 * Reduce Roman's simulated core-survey pointing lists to coarse sky coverage for the all-sky maps.
 * Source: spacetelescope/roman_notebooks, notebooks/footprint_visualization/aux_data/roman_<survey>.sim.ecsv
 * (one row per planned exposure: RA, DEC, PA, BANDPASS, ...). These are SIMULATED PLANS, not
 * executed observations.
 *
 *   npm run build:surveys
 *
 * Output public/data/sky/surveys.json: per survey, the centres of the 0.5-degree sky cells that
 * contain at least one planned pointing centre. A WFI pointing covers about 0.8 x 0.4 degrees, so
 * the cells trace the survey area to roughly half a degree; they are not exact footprints.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'surveys');
const BASE = 'https://raw.githubusercontent.com/spacetelescope/roman_notebooks/main/notebooks/footprint_visualization/aux_data';
const SURVEYS = [
  { key: 'hlwas', name: 'High Latitude Wide Area Survey', color: '#5fd0ff' },
  { key: 'hltds', name: 'High Latitude Time Domain Survey', color: '#9be08a' },
  { key: 'gbtds', name: 'Galactic Bulge Time Domain Survey', color: '#ffb347' },
  { key: 'gps', name: 'Galactic Plane Survey', color: '#c79bff' },
];
const CELL = 0.5;

await mkdir(CACHE, { recursive: true });
const out = { note: 'Simulated survey plans binned to 0.5-degree cells; see scripts/build-surveys.mjs.', source: BASE, cellDeg: CELL, surveys: [] };
for (const s of SURVEYS) {
  const file = join(CACHE, `roman_${s.key}.sim.ecsv`);
  let text;
  try { text = await readFile(file, 'utf8'); } catch {
    const res = await fetch(`${BASE}/roman_${s.key}.sim.ecsv`);
    if (!res.ok) throw new Error(`${s.key}: HTTP ${res.status}`);
    text = await res.text();
    await writeFile(file, text);
  }
  const cells = new Map();
  let rows = 0, header = true;
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    if (header) { header = false; continue; }
    const sp = line.indexOf(' '), sp2 = line.indexOf(' ', sp + 1);
    const ra = Number(line.slice(0, sp)), dec = Number(line.slice(sp + 1, sp2));
    if (Number.isNaN(ra) || Number.isNaN(dec)) continue;
    rows++;
    const j = Math.floor((dec + 90) / CELL);
    const decC = -90 + (j + 0.5) * CELL;
    const n = Math.max(1, Math.round((360 * Math.cos((decC * Math.PI) / 180)) / CELL));
    const i = Math.floor((((ra % 360) + 360) % 360) / (360 / n));
    cells.set(`${j}:${i}`, [Number((((i + 0.5) * 360) / n).toFixed(3)), decC]);
  }
  const list = [...cells.values()];
  out.surveys.push({ ...s, plannedExposures: rows, approxAreaSqDeg: Math.round(list.length * CELL * CELL), cells: list });
  console.log(`${s.key}: ${rows} planned exposures -> ${list.length} cells (~${Math.round(list.length * CELL * CELL)} sq deg)`);
}
await writeFile(join(ROOT, 'public', 'data', 'sky', 'surveys.json'), JSON.stringify(out));
