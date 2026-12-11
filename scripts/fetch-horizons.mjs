#!/usr/bin/env node
/**
 * Pre-fetch spacecraft trajectories from JPL Horizons into public/data/ephem/.
 * Horizons sends no CORS headers, so the browser cannot call it; run this script instead:
 *
 *   npm run fetch:horizons            # all objects
 *   npm run fetch:horizons -- roman   # just one
 *
 * Re-run periodically: Roman's trajectory is tracking-based only up to the date Horizons states
 * and a prediction after it, and the files are replaced as tracking comes in.
 *
 * Output per object: <key>.json (header) and <key>.bin (Float64 rows x,y,z,vx,vy,vz in km, km/s,
 * ICRF axes, relative to the listed centre, uniform step per segment, times in TDB).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'ephem');
const JD_J2000 = 2451545.0;
const CENTERS = { earth: '500@399', sun: '500@10', ssb: '500@0', saturn: '500@699', neptune: '500@899', pluto: '500@999', plutobary: '500@9' };

/** Segments: [start, stop, step]. Steps are chosen so cubic Hermite error stays well under 1 km. */
const OBJECTS = [
  { key: 'roman', id: '-211', name: 'Nancy Grace Roman Space Telescope', center: 'earth',
    segments: [['2026-08-30 12:00', '2026-09-02 12:00', '5 min'], ['2026-09-02 12:00', '2028-12-06 12:00', '3 h']] },
  { key: 'jwst', id: '-170', name: 'James Webb Space Telescope', center: 'earth',
    // From just after arrival at L2 (24 January 2022), so images taken since then can be viewed from where Webb was.
    segments: [['2022-01-26', '2026-01-01', '12 h'], ['2026-01-01', '2031-12-01', '6 h']] },
  { key: 'euclid', id: '-680', name: 'Euclid', center: 'earth',
    segments: [['2026-01-01', '2031-10-01', '6 h']] },
  { key: 'gaia', id: '-139479', name: 'Gaia (retired, heliocentric)', center: 'sun',
    segments: [['2025-04-01', '2045-01-01', '2 d']] },
  { key: 'tess', id: '-95', name: 'TESS', center: 'earth',
    segments: [['2026-06-01', '2028-06-01', '1 h']] },
  { key: 'chandra', id: '-151', name: 'Chandra X-ray Observatory', center: 'earth',
    segments: [['2026-08-01', '2027-06-01', '10 min']] },
  // Moons, relative to their planet. Steps are about 1/24 of the orbital period, which keeps the cubic
  // interpolation within about ten km (error is roughly orbit radius x (2 pi / 24)^4 / 384).
  { key: 'titan', id: '606', name: 'Titan', center: 'saturn', segments: [['2020-01-01', '2035-01-01', '12 h']] },
  { key: 'iapetus', id: '608', name: 'Iapetus', center: 'saturn', segments: [['2020-01-01', '2035-01-01', '2 d']] },
  { key: 'triton', id: '801', name: 'Triton', center: 'neptune', segments: [['2020-01-01', '2035-01-01', '6 h']] },
  { key: 'charon', id: '901', name: 'Charon', center: 'pluto', segments: [['2020-01-01', '2035-01-01', '6 h']] },
  // Dwarf planets, relative to the Sun.
  // Pluto swings round the centre of mass it shares with Charon every 6.4 days (about 2,100 km), so its slow path
  // round the Sun is stored for that centre of mass and Pluto's own swing separately, at a step fine enough to follow it.
  { key: 'plutobary', id: '9', name: 'Pluto system barycentre', center: 'sun', segments: [['1950-01-01', '2100-01-01', '30 d']] },
  { key: 'pluto', id: '999', name: 'Pluto', center: 'plutobary', segments: [['2020-01-01', '2035-01-01', '6 h']] },
  { key: 'ceres', id: '1;', name: 'Ceres', center: 'sun', segments: [['1950-01-01', '2100-01-01', '10 d']] },
  { key: 'eris', id: '136199;', name: 'Eris', center: 'sun', segments: [['1950-01-01', '2100-01-01', '30 d']] },
  { key: 'makemake', id: '136472;', name: 'Makemake', center: 'sun', segments: [['1950-01-01', '2100-01-01', '30 d']] },
  { key: 'haumea', id: '136108;', name: 'Haumea', center: 'sun', segments: [['1950-01-01', '2100-01-01', '30 d']] },
  // Deep-space probes, relative to the Sun: daily while they were passing planets, coarse afterwards.
  { key: 'voyager1', id: '-31', name: 'Voyager 1', center: 'sun', segments: [['1977-09-06', '1981-01-01', '6 h'], ['1981-01-01', '2100-01-01', '20 d']] },
  { key: 'voyager2', id: '-32', name: 'Voyager 2', center: 'sun', segments: [['1977-08-21', '1990-01-01', '6 h'], ['1990-01-01', '2099-11-01', '20 d']] },
  { key: 'newhorizons', id: '-98', name: 'New Horizons', center: 'sun', segments: [['2006-01-20', '2019-03-01', '6 h'], ['2019-03-01', '2030-01-01', '10 d']] },
  { key: 'pioneer10', id: '-23', name: 'Pioneer 10', center: 'sun', segments: [['1972-03-04', '1974-06-01', '6 h'], ['1974-06-01', '2050-01-01', '20 d']] },
  { key: 'pioneer11', id: '-24', name: 'Pioneer 11', center: 'sun', segments: [['1973-04-07', '1980-01-01', '6 h'], ['1980-01-01', '2050-01-01', '20 d']] },
];

const STEP_DAYS = { min: 1 / 1440, h: 1 / 24, d: 1 };
const stepToDays = (s) => { const [n, u] = s.split(' '); return Number(n) * STEP_DAYS[u]; };
const MAX_ROWS = 20000;

async function query(params) {
  const url = new URL(API);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) return res.text();
    if (attempt >= 4) throw new Error(`Horizons HTTP ${res.status} for ${url}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

async function fetchRows(obj, startJd, stopJd, step) {
  const text = await query({
    format: 'text', COMMAND: `'${obj.id}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS',
    CENTER: `'${CENTERS[obj.center]}'`, REF_PLANE: 'FRAME', REF_SYSTEM: 'ICRF', OUT_UNITS: 'KM-S',
    VEC_TABLE: '2', VEC_CORR: 'NONE', CSV_FORMAT: 'YES', TIME_TYPE: 'TDB',
    START_TIME: `'JD${startJd}'`, STOP_TIME: `'JD${stopJd}'`, STEP_SIZE: `'${step}'`,
  });
  const a = text.indexOf('$$SOE'), b = text.indexOf('$$EOE');
  if (a < 0 || b < 0) throw new Error(`No data block for ${obj.key}:\n${text.slice(0, 1500)}`);
  return text.slice(a + 5, b).trim().split('\n').map((line) => {
    const c = line.split(',');
    return [Number(c[0]), ...c.slice(2, 8).map(Number)];
  });
}

async function objectInfo(obj) {
  const text = await query({ format: 'text', COMMAND: `'${obj.id}'`, MAKE_EPHEM: 'NO' });
  const m = text.match(/SPACECRAFT TRAJECTORY:\s*\n([\s\S]*?)\n\s*\n/);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

const toJd = (s) => new Date(s.replace(' ', 'T') + (s.includes(':') ? ':00Z' : 'T00:00:00Z')).getTime() / 86400000 + 2440587.5;

async function run(obj) {
  const segments = [];
  const data = [];
  for (const [start, stop, step] of obj.segments) {
    const stepDays = stepToDays(step);
    const jd0 = toJd(start), jd1 = toJd(stop);
    const total = Math.round((jd1 - jd0) / stepDays) + 1;
    const rows = [];
    for (let i = 0; i < total; i += MAX_ROWS - 1) {
      const n = Math.min(MAX_ROWS, total - i);
      if (n < 2 && rows.length) break;
      const part = await fetchRows(obj, jd0 + i * stepDays, jd0 + (i + n - 1) * stepDays, step);
      if (rows.length) part.shift(); // chunk boundaries overlap by one row
      rows.push(...part);
    }
    for (let i = 0; i < rows.length; i++) {
      const expected = jd0 + i * stepDays;
      if (Math.abs(rows[i][0] - expected) > 1e-6) throw new Error(`${obj.key}: row ${i} at JD ${rows[i][0]}, expected ${expected}`);
    }
    segments.push({ t0: jd0 - JD_J2000, stepDays, count: rows.length, offset: data.length / 6 });
    for (const r of rows) data.push(...r.slice(1));
  }
  const meta = {
    key: obj.key, horizonsId: obj.id, name: obj.name, center: obj.center,
    fetchedUtc: new Date().toISOString(), trajectoryNote: await objectInfo(obj),
    source: `${API} (COMMAND='${obj.id}', CENTER='${CENTERS[obj.center]}', ICRF, km and km/s, TDB)`,
    segments,
  };
  await writeFile(join(OUT, `${obj.key}.json`), JSON.stringify(meta, null, 2));
  await writeFile(join(OUT, `${obj.key}.bin`), Buffer.from(new Float64Array(data).buffer));
  console.log(`${obj.key}: ${data.length / 6} rows, ${(data.length * 8 / 1e6).toFixed(2)} MB`);
}

const only = process.argv.slice(2);
await mkdir(OUT, { recursive: true });
for (const obj of OBJECTS) {
  if (only.length && !only.includes(obj.key)) continue;
  try { await run(obj); } catch (e) { console.error(`${obj.key}: FAILED — ${e.message}`); process.exitCode = 1; }
}
