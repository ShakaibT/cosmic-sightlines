#!/usr/bin/env node
/**
 * Stars known to have planets, from NASA's Exoplanet Archive, into public/data/sky/planethosts.json.
 *
 *   npm run fetch:exoplanets
 *
 * Source table: Planetary Systems Composite Parameters (pscomppars), one row per confirmed planet, read
 * through the archive's TAP service. Rows are gathered per host star. A host that is in the app's star
 * catalogue (HYG v4.4, brighter than magnitude 8, with a measured distance) is joined to it by Hipparcos
 * number and placed exactly on that star; any other host is placed from the archive's own right ascension,
 * declination and distance. Hosts with no distance in the archive are counted and left out.
 *
 * Record: [name, x, y, z (parsecs, ICRS axes, from the Sun), planets, 1 if on a catalogue star].
 */
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache');
const TAP = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync';
const HYG = 'https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz';
/** Same limit as the star layer (scripts/build-assets.mjs). */
const MAG_LIMIT = 8.0;

function parseCsvLine(line) {
  const out = [];
  let cur = '', quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

await mkdir(CACHE, { recursive: true });
const hygPath = join(CACHE, 'hyg_v44.csv.gz');
if (!existsSync(hygPath)) {
  const res = await fetch(HYG, { headers: { 'User-Agent': 'sky-asset-builder' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for the star catalogue`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(hygPath));
}
const lines = gunzipSync(await readFile(hygPath)).toString('utf8').split('\n');
const head = parseCsvLine(lines[0]);
const [iHip, iDist, iMag, iX, iY, iZ] = ['hip', 'dist', 'mag', 'x', 'y', 'z'].map((n) => head.indexOf(n));
const byHip = new Map();
for (let i = 1; i < lines.length; i++) {
  if (!lines[i]) continue;
  const c = parseCsvLine(lines[i]);
  const dist = Number(c[iDist]);
  if (c[iHip] && Number(c[iMag]) <= MAG_LIMIT && dist > 0 && dist < 99999) byHip.set(c[iHip], [Number(c[iX]), Number(c[iY]), Number(c[iZ])]);
}

const query = 'select hostname,hip_name,sy_pnum,ra,dec,sy_dist from pscomppars';
const res = await fetch(`${TAP}?query=${encodeURIComponent(query)}&format=csv`);
if (!res.ok) throw new Error(`Exoplanet Archive: HTTP ${res.status}`);
const rows = (await res.text()).trim().split('\n').slice(1).map(parseCsvLine);
const hosts = new Map();
for (const [name, hip, pnum, ra, dec, dist] of rows) {
  const h = hosts.get(name) ?? { name, hip: hip.replace(/^HIP\s+/, '').replace(/\s*[A-Z]$/, ''), listed: 0, pnum: Number(pnum), ra: Number(ra), dec: Number(dec), dist: dist === '' ? null : Number(dist) };
  h.listed++;
  hosts.set(name, h);
}
const round = (v) => Number(v.toPrecision(7));
const out = [];
let withoutDistance = 0, joined = 0;
for (const h of hosts.values()) {
  const star = h.hip ? byHip.get(h.hip) : null;
  if (star) { out.push([h.name, ...star.map(round), h.listed, 1]); joined++; continue; }
  if (h.dist === null || !Number.isFinite(h.ra) || !Number.isFinite(h.dec)) { withoutDistance++; continue; }
  const ra = (h.ra * Math.PI) / 180, dec = (h.dec * Math.PI) / 180;
  out.push([h.name, round(h.dist * Math.cos(dec) * Math.cos(ra)), round(h.dist * Math.cos(dec) * Math.sin(ra)), round(h.dist * Math.sin(dec)), h.listed, 0]);
}
out.sort((a, b) => Math.hypot(a[1], a[2], a[3]) - Math.hypot(b[1], b[2], b[3]));
await writeFile(join(ROOT, 'public', 'data', 'sky', 'planethosts.json'), JSON.stringify({
  source: 'NASA Exoplanet Archive, Planetary Systems Composite Parameters table (pscomppars)',
  fetchedUtc: new Date().toISOString(), planets: rows.length, count: out.length, onCatalogueStars: joined, withoutDistance,
  layout: 'name, x, y, z (pc, ICRS, from the Sun), confirmed planets, 1 if placed on a star of the HYG catalogue',
  hosts: out,
}));
console.log(`${rows.length} planets round ${hosts.size} stars; ${out.length} placed (${joined} on catalogue stars), ${withoutDistance} without a distance left out`);
console.log('nearest:', out.slice(0, 6).map((h) => `${h[0]} ${Math.hypot(h[1], h[2], h[3]).toFixed(2)} pc x${h[4]}`).join('; '));
