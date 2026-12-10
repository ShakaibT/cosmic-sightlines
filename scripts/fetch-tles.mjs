#!/usr/bin/env node
/**
 * Snapshot the current orbital element sets for Hubble and the ISS from CelesTrak into
 * public/data/tle/snapshot.json. The app uses this snapshot and refreshes it live in the browser
 * (CelesTrak allows cross-origin requests) when it is more than a few days old.
 *
 *   npm run fetch:tles
 *
 * Format: CelesTrak "GP" data in OMM JSON, read by satellite.js json2satrec.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'tle');
const SATS = { hubble: 20580, iss: 25544 };
const url = (n) => `https://celestrak.org/NORAD/elements/gp.php?CATNR=${n}&FORMAT=JSON`;

const sets = {};
for (const [key, catnr] of Object.entries(SATS)) {
  const res = await fetch(url(catnr));
  if (!res.ok) throw new Error(`CelesTrak HTTP ${res.status} for ${catnr}`);
  const [omm] = await res.json();
  if (!omm || omm.NORAD_CAT_ID !== catnr) throw new Error(`unexpected reply for ${catnr}`);
  sets[key] = omm;
  console.log(`${key}: ${omm.OBJECT_NAME}, epoch ${omm.EPOCH}`);
}
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'snapshot.json'), JSON.stringify({ fetchedUtc: new Date().toISOString(), source: 'https://celestrak.org/NORAD/elements/gp.php?CATNR=<id>&FORMAT=JSON', sets }, null, 2));
