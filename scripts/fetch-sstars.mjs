#!/usr/bin/env node
/**
 * The stars that circle the black hole at the center of the Milky Way: the orbits of Gillessen et al.
 * 2017 (ApJ 837, 30), table 3, read from VizieR (J/ApJ/837/30/table3).
 *
 *   npm run fetch:sstars
 *
 * Writes src/sky/sstars.generated.ts. S111 is left out: its orbit is open (it is passing through), so
 * it has no period to be moved by. The Harvard mirror is used because CDS has not answered from here.
 */
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL_T3 = 'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=J/ApJ/837/30/table3&-out.all&-out.max=unlimited';

const res = await fetch(URL_T3);
if (!res.ok) throw new Error(`VizieR HTTP ${res.status}`);
const lines = (await res.text()).split('\n').filter((l) => l && !l.startsWith('#'));
const head = lines[0].split('\t').map((s) => s.trim());
const col = (name) => { const i = head.indexOf(name); if (i < 0) throw new Error(`no column ${name}`); return i; };
const C = { star: col('Star'), a: col('a'), e: col('e'), i: col('i'), node: col('Omega'), w: col('w'), tp: col('Tp'), per: col('Per'), sp: col('SpT'), k: col('Kmag') };
const rows = [];
for (const line of lines.slice(3)) {
  const f = line.split('\t').map((s) => s.trim());
  if (!f[C.star]) continue;
  const n = (k) => Number(f[C[k]]);
  if (!(n('e') < 1) || !(n('per') > 0) || !(n('a') > 0)) { console.log(`left out: ${f[C.star]} (open orbit)`); continue; }
  for (const k of ['a', 'e', 'i', 'node', 'w', 'tp', 'per', 'k']) if (!Number.isFinite(n(k))) throw new Error(`${f[C.star]}: bad ${k}`);
  rows.push([f[C.star], n('a'), n('e'), n('i'), n('node'), n('w'), n('tp'), n('per'), f[C.sp] === 'e' ? 'e' : f[C.sp] === 'l' ? 'l' : '', n('k')]);
}
if (rows.length < 35) throw new Error(`only ${rows.length} orbits read`);
const out = `// Written by scripts/fetch-sstars.mjs on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand.
// Gillessen et al. 2017, ApJ 837, 30, table 3, from VizieR J/ApJ/837/30/table3.
/** [name, semi-major axis (arcsec), eccentricity, inclination, position angle of the ascending node, longitude of pericenter (deg), year of a closest approach, period (years), 'e' early-type or 'l' late-type or '' not classed, K magnitude] */
export type SStar = [string, number, number, number, number, number, number, number, 'e' | 'l' | '', number];
export const S_STARS: SStar[] = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
await writeFile(join(ROOT, 'src', 'sky', 'sstars.generated.ts'), out);
console.log(`${rows.length} orbits written`);
