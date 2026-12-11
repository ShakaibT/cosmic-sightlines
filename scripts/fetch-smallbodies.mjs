#!/usr/bin/env node
/**
 * Orbits of comets and asteroids from JPL Horizons, as sets of orbital elements, into
 * public/data/ephem/smallbodies.json, plus positions to test against in tests/fixtures/.
 *
 *   npm run fetch:smallbodies
 *
 * A small body is moved along a two-body orbit round the Sun (src/ephem/kepler.ts). Planets tug the
 * real orbit away from that, so Horizons is asked for the elements every two years from 1950 to 2100
 * (its own full integration) and the app uses the set nearest in time. Extra dates sit either side of
 * a close planetary pass that changes the orbit sharply.
 *
 * Element set: [epoch, e, q km, i deg, node deg, peri deg, Tp], heliocentric, ecliptic and equinox of
 * J2000 (ICRF); times in days of TDB from J2000.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const JD_J2000 = 2451545.0;
const jd = (iso) => Date.parse(iso + 'T00:00:00Z') / 86400000 + 2440587.5;

const BODIES = [
  { key: 'halley', id: 'DES=1P;CAP;', name: '1P/Halley' },
  { key: 'encke', id: 'DES=2P;CAP;', name: '2P/Encke' },
  { key: 'chury', id: 'DES=67P;CAP;', name: '67P/Churyumov-Gerasimenko' },
  { key: 'halebopp', id: 'DES=C/1995 O1;', name: 'C/1995 O1 (Hale-Bopp)' },
  { key: 'neowise', id: 'DES=C/2020 F3;', name: 'C/2020 F3 (NEOWISE)' },
  { key: 'oumuamua', id: 'DES=1I;', name: "1I/'Oumuamua" },
  { key: 'borisov', id: 'DES=2I;', name: '2I/Borisov' },
  { key: 'atlas3i', id: 'DES=3I;', name: '3I/ATLAS' },
  { key: 'vesta', id: '4;', name: '4 Vesta' },
  { key: 'pallas', id: '2;', name: '2 Pallas' },
  { key: 'psyche', id: '16;', name: '16 Psyche' },
  { key: 'eros', id: '433;', name: '433 Eros' },
  { key: 'bennu', id: '101955;', name: '101955 Bennu' },
  { key: 'ryugu', id: '162173;', name: '162173 Ryugu' },
  // Apophis passes about 32,000 km above Earth's surface on 13 April 2029, which changes its orbit: sets on both sides.
  { key: 'apophis', id: '99942;', name: '99942 Apophis', extra: ['2029-04-03', '2029-04-23'] },
];

const EPOCHS = [];
for (let y = 1950; y <= 2100; y += 2) EPOCHS.push(jd(`${y}-01-01`));
/** Dates the test compares at: a year from the nearest element set, where the two-body orbit has drifted most. */
const CHECKS = ['1951-01-01', '1986-12-31', '2011-01-01', '2026-12-31', '2051-01-01', '2099-01-01'].map(jd);

async function horizons(id, type, times) {
  const rows = [];
  for (let i = 0; i < times.length; i += 40) {
    const p = new URLSearchParams({
      format: 'text', COMMAND: `'${id}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: type, CENTER: "'500@10'",
      REF_PLANE: type === 'ELEMENTS' ? 'ECLIPTIC' : 'FRAME', REF_SYSTEM: 'ICRF', OUT_UNITS: 'KM-D', CSV_FORMAT: 'YES',
      ...(type === 'VECTORS' ? { VEC_TABLE: '1', VEC_CORR: 'NONE' } : {}), TLIST: `'${times.slice(i, i + 40).join(',')}'`,
    });
    const text = await (await fetch(`${API}?${p}`)).text();
    const a = text.indexOf('$$SOE'), b = text.indexOf('$$EOE');
    if (a < 0 || b < 0) throw new Error(`${id}: ${text.slice(0, 400)}`);
    for (const line of text.slice(a + 5, b).trim().split('\n')) rows.push(line.split(',').map((s) => s.trim()));
  }
  return rows;
}

const num = (x) => Number(Number(x).toPrecision(11));
const out = { source: 'JPL Horizons osculating elements, heliocentric, ecliptic of J2000 (ICRF)', fetchedUtc: new Date().toISOString(), layout: 'epoch, e, q km, i, node, peri (deg), Tp; days of TDB from J2000', bodies: {} };
const checks = {};
for (const b of BODIES) {
  const times = [...EPOCHS, ...(b.extra ?? []).map(jd)].sort((x, y) => x - y);
  const el = await horizons(b.id, 'ELEMENTS', times);
  // Columns: JDTDB, date, EC, QR, IN, OM, W, Tp, ...
  out.bodies[b.key] = { name: b.name, horizonsId: b.id.replace(/;$/, ''), sets: el.map((r) => [num(r[0] - JD_J2000), num(r[2]), num(r[3]), num(r[4]), num(r[5]), num(r[6]), num(r[7] - JD_J2000)]) };
  const vec = await horizons(b.id, 'VECTORS', CHECKS);
  checks[b.key] = vec.map((r) => [num(r[0] - JD_J2000), num(r[2]), num(r[3]), num(r[4])]);
  console.log(`${b.key}: ${el.length} element sets, ${vec.length} check positions`);
}
await mkdir(join(ROOT, 'public', 'data', 'ephem'), { recursive: true });
await writeFile(join(ROOT, 'public', 'data', 'ephem', 'smallbodies.json'), JSON.stringify(out));
await mkdir(join(ROOT, 'tests', 'fixtures'), { recursive: true });
await writeFile(join(ROOT, 'tests', 'fixtures', 'smallbodies-check.json'), JSON.stringify({ note: 'JPL Horizons heliocentric positions (km, ICRF axes) at days of TDB from J2000', fetchedUtc: out.fetchedUtc, bodies: checks }));
