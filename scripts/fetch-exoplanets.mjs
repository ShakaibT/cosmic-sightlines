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
 *
 * The same rows also give public/data/sky/systems.json: each placed star's planets with their orbits and
 * sizes, for the close-up view of a planetary system.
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

// The *_reflink columns say where a value came from; the archive fills gaps in this table with its own
// calculated values (a radius from a mass, a mass from a radius), and those are marked as such here.
const PLANET_COLS = ['pl_letter', 'pl_orbper', 'pl_orbsmax', 'pl_orbeccen', 'pl_orblper', 'pl_tranmid', 'pl_rade', 'pl_rade_reflink', 'pl_bmasse', 'pl_bmassprov', 'pl_eqt', 'pl_insol', 'disc_year', 'discoverymethod', 'st_teff', 'st_rad', 'st_mass', 'st_lum', 'st_spectype'];
const query = `select hostname,hip_name,sy_pnum,ra,dec,sy_dist,${PLANET_COLS.join(',')} from pscomppars`;
const res = await fetch(`${TAP}?query=${encodeURIComponent(query)}&format=csv`);
if (!res.ok) throw new Error(`Exoplanet Archive: HTTP ${res.status}`);
const rows = (await res.text()).trim().split('\n').slice(1).map(parseCsvLine);
const hosts = new Map();
const systems = new Map(), methods = [];
const numOr = (v, digits) => (v === '' || !Number.isFinite(Number(v)) ? null : Number(Number(v).toPrecision(digits)));
for (const row of rows) {
  const [name] = row, c = Object.fromEntries(PLANET_COLS.map((k, i) => [k, row[6 + i]]));
  const sys = systems.get(name) ?? { star: [numOr(c.st_teff, 5), numOr(c.st_rad, 4), numOr(c.st_mass, 4), numOr(c.st_lum, 4), c.st_spectype || null], planets: [] };
  if (!methods.includes(c.discoverymethod)) methods.push(c.discoverymethod);
  // Mass: 0 measured, 1 a minimum (the true mass depends on the orbit's unknown tilt), 2 estimated from the radius.
  const massKind = c.pl_bmassprov === 'Mass' ? 0 : /sin/i.test(c.pl_bmassprov) ? 1 : 2;
  sys.planets.push([c.pl_letter, numOr(c.pl_orbper, 8), numOr(c.pl_orbsmax, 5), numOr(c.pl_orbeccen, 3), numOr(c.pl_orblper, 4),
    c.pl_tranmid === '' ? null : Number((Number(c.pl_tranmid) - 2451545).toFixed(5)), numOr(c.pl_rade, 4), /CALCULATED/i.test(c.pl_rade_reflink) ? 1 : 0,
    numOr(c.pl_bmasse, 4), massKind, numOr(c.pl_eqt, 4), numOr(c.pl_insol, 4), numOr(c.disc_year, 4), methods.indexOf(c.discoverymethod)]);
  systems.set(name, sys);
}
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
// The planets themselves, for the close-up view: only for stars that were placed.
const placed = new Set(out.map((h) => h[0])), sysOut = {};
for (const [name, sys] of systems) if (placed.has(name)) { sys.planets.sort((a, b) => (a[2] ?? a[1] ?? 1e9) - (b[2] ?? b[1] ?? 1e9)); sysOut[name] = [sys.star, sys.planets]; }
await writeFile(join(ROOT, 'public', 'data', 'sky', 'systems.json'), JSON.stringify({
  source: 'NASA Exoplanet Archive, Planetary Systems Composite Parameters table (pscomppars)', fetchedUtc: new Date().toISOString(), methods,
  layout: 'by host star: [[star temperature K, radius (Suns), mass (Suns), log10 luminosity (Suns), spectral type], [planet letter, period (days), orbit size (au), eccentricity, argument of periastron (deg), mid-transit (days from J2000, barycentric), radius (Earths), 1 if that radius is the archive\u2019s estimate from the mass, mass (Earths), mass kind (0 measured, 1 minimum, 2 estimated from the radius), equilibrium temperature K, starlight received (Earth = 1), year found, index into methods]]',
  systems: sysOut,
}));
console.log(`${rows.length} planets round ${hosts.size} stars; ${out.length} placed (${joined} on catalogue stars), ${withoutDistance} without a distance left out`);
console.log('nearest:', out.slice(0, 6).map((h) => `${h[0]} ${Math.hypot(h[1], h[2], h[3]).toFixed(2)} pc x${h[4]}`).join('; '));
