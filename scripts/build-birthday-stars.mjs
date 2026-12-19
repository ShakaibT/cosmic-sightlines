#!/usr/bin/env node
/**
 * The stars a "birthday star" is chosen from: every star within about 112 light-years that the unaided
 * eye can see from a dark place (V magnitude 6.5 or brighter), with its distance and the distance's
 * uncertainty.
 *
 *   npm run build:birthday-stars
 *
 * Distances: the Hipparcos new reduction (van Leeuwen 2007, VizieR I/311/hip2), parallax over 29
 * milliarcseconds, with each parallax's standard error. The site's main star catalog draws most stars
 * from Gaia DR3, but Gaia has no entry for the very brightest stars and the main catalog keeps no errors,
 * so this list uses one source throughout. Names, magnitudes and constellations: HYG v4.4 (CC BY-SA 4.0).
 *
 * Writes public/data/sky/birthday-stars.json: { source, stars: [[name, raDeg, decDeg, vMag, lightYears, errorLightYears, constellation], ...] } nearest first.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HIP2 = join(ROOT, '.cache', 'hip2_plx29.tsv');
const HIP2_URL = 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/311/hip2&-out=HIP,Plx,e_Plx&Plx=%3E29&-out.max=unlimited';
const LY_PER_PC = 3.261563777;
const MAG_LIMIT = 6.5;
const GREEK = { Alp: 'Alpha', Bet: 'Beta', Gam: 'Gamma', Del: 'Delta', Eps: 'Epsilon', Zet: 'Zeta', Eta: 'Eta', The: 'Theta', Iot: 'Iota', Kap: 'Kappa', Lam: 'Lambda', Mu: 'Mu', Nu: 'Nu', Xi: 'Xi', Omi: 'Omicron', Pi: 'Pi', Rho: 'Rho', Sig: 'Sigma', Tau: 'Tau', Ups: 'Upsilon', Phi: 'Phi', Chi: 'Chi', Psi: 'Psi', Ome: 'Omega' };

let tsv;
try { tsv = await readFile(HIP2, 'utf8'); } catch {
  const res = await fetch(HIP2_URL);
  if (!res.ok) throw new Error(`VizieR HTTP ${res.status}`);
  tsv = await res.text();
  await writeFile(HIP2, tsv);
}
const plx = new Map();
for (const line of tsv.split('\n')) {
  const m = /^\s*(\d+)\t\s*([\d.]+)\t\s*([\d.]+)\s*$/.exec(line);
  if (m) plx.set(Number(m[1]), [Number(m[2]), Number(m[3])]);
}

/** One CSV line into fields; HYG quotes some fields and none holds a quote inside. */
const fields = (line) => { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
const lines = gunzipSync(await readFile(join(ROOT, '.cache', 'hyg_v44.csv.gz'))).toString('utf8').split('\n');
const head = fields(lines[0]);
const col = (name) => head.indexOf(name);
const [iHip, iProper, iRa, iDec, iMag, iBayer, iFlam, iCon, iHd] = ['hip', 'proper', 'ra', 'dec', 'mag', 'bayer', 'flam', 'con', 'hd'].map(col);

const stars = [];
for (const line of lines.slice(1)) {
  if (!line) continue;
  const f = fields(line);
  const p = plx.get(Number(f[iHip]));
  const mag = Number(f[iMag]);
  if (!f[iHip] || !p || !(mag <= MAG_LIMIT)) continue;
  const ly = (1000 / p[0]) * LY_PER_PC;
  const bayer = f[iBayer].replace(/-?\d+$/, '');
  const sup = /\d+$/.exec(f[iBayer])?.[0];
  const des = (bayer && GREEK[bayer] ? `${GREEK[bayer]}${sup ? ` ${sup}` : ''} ${f[iCon]}` : f[iFlam] ? `${f[iFlam]} ${f[iCon]}` : f[iHd] ? `HD ${f[iHd]}` : `HIP ${f[iHip]}`);
  // A star's own name first; its letter or number in its constellation is kept beside it, since few know "Ran" for Epsilon Eridani.
  const name = f[iProper] && des !== f[iProper] && !/^(HD|HIP)/.test(des) ? `${f[iProper]} (${des})` : f[iProper] || des;
  stars.push([name, Math.round(Number(f[iRa]) * 15 * 1e4) / 1e4, Math.round(Number(f[iDec]) * 1e4) / 1e4, mag, Math.round(ly * 1000) / 1000, Math.round(ly * (p[1] / p[0]) * 1000) / 1000, f[iCon]]);
}
// The two stars of a close pair are at one distance; Hipparcos measured the fainter one less well (Alpha Centauri B
// comes out 0.23 light-year nearer than A). Each takes the better-measured distance of the pair.
for (const a of stars) for (const b of stars) {
  if (a === b || Math.abs(a[2] - b[2]) > 0.02 || Math.abs(a[1] - b[1]) * Math.cos(a[2] * Math.PI / 180) > 0.02) continue;
  if (b[5] < a[5] && Math.abs(a[4] - b[4]) < 3 * a[5] + 1) { a[4] = b[4]; a[5] = b[5]; }
}
stars.sort((a, b) => a[4] - b[4] || a[3] - b[3]);
const out = {
  source: 'Distances and their errors: Hipparcos, the new reduction (van Leeuwen 2007, VizieR I/311/hip2), parallax over 29 mas. Names, V magnitudes and constellations: HYG Database v4.4 (CC BY-SA 4.0).',
  magLimit: MAG_LIMIT, count: stars.length, stars,
};
await writeFile(join(ROOT, 'public', 'data', 'sky', 'birthday-stars.json'), JSON.stringify(out));
console.log(`${stars.length} stars to magnitude ${MAG_LIMIT}, ${stars[0][4]} to ${stars.at(-1)[4]} light-years`);
