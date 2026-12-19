#!/usr/bin/env node
/**
 * Where Roman, Webb and Hubble were really pointed, from the public observation archive (MAST, CAOM
 * observation table, no login).
 *
 *   npm run fetch:pointing              # all three
 *   npm run fetch:pointing -- roman     # one
 *   npm run fetch:pointing -- hubble --from=48000   # one, from an earlier start (MJD)
 *
 * Each archive row is one exposure (for Roman: one detector of one exposure) with its start and end
 * time (MJD, UTC), sky position and target name. Rows are merged into "pointings": runs of exposures
 * on the same patch of sky. Roman uses exposure-level rows only (calibration levels 1 and 2). For Webb
 * and Hubble the archive's table lists single exposures for only part of the time, so combined products
 * (level 3) are used too when they span half a day or less; a longer one mixes separate visits.
 *
 * Roman's rows give each detector's center, not the camera's. Detectors 02 and 10 sit opposite each
 * other about the center of the array (their midpoint is 61 arcseconds from it, from the aperture
 * file used for the camera outlines), so each exposure's pointing is the midpoint of those two.
 *
 * Writes public/data/pointing/<telescope>.bin and <telescope>.json. The binary is one 20-byte record
 * per pointing, little-endian: start and end (uint32 seconds since 1990-01-01 00:00 UTC), right
 * ascension and declination (float32 degrees, ICRS), then uint32 = name index (low 24 bits) + flags
 * (bit 24: calibration, not science). The JSON holds the name table and where the data came from.
 * Raw archive pages are kept in .cache/pointing so a re-run only asks for recent months.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'pointing');
const CACHE = join(ROOT, '.cache', 'pointing');
const API = 'https://mast.stsci.edu/api/v0/invoke';
/** MJD of 1990-01-01 00:00 UTC, the zero of the stored times. */
export const EPOCH_MJD = 47892;
const NOW_MJD = Date.now() / 86_400_000 + 40587;
/** `--offline` rebuilds the logs from the cached archive pages without asking the archive again. */
const OFFLINE = process.argv.includes('--offline');

const CRAFT = {
  roman: { collection: 'ROMAN', fromMjd: 61280, windowDays: 30, mergeDeg: 0.1, detectors: ['wfi02', 'wfi10'] },
  jwst: { collection: 'JWST', fromMjd: 59575, windowDays: 60, mergeDeg: 0.2, combined: true },
  // Hubble's archive goes back to 1990 (about 2.5 million rows). The default starts on 2026-08-01, the month Roman
  // launched; `--from=48000` fetches all of it (hours). The site knows Hubble's orbit only near the present anyway.
  hubble: { collection: 'HST', fromMjd: 61253, windowDays: 30, mergeDeg: 0.2, combined: true },
};
/** Target names that say nothing about where the telescope looked; a program title is used instead when there is one. */
export const GENERIC = new Set(['FIELD', 'ANY', 'NONE', 'UNKNOWN', 'N/A', '']);

export async function mast(request, tries = 4) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `request=${encodeURIComponent(JSON.stringify(request))}` });
      if (!res.ok) throw new Error(`MAST HTTP ${res.status}`);
      const json = await res.json();
      if (json.status !== 'COMPLETE') throw new Error(`MAST status ${json.status}: ${json.msg}`);
      return json;
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
}

/**
 * Every exposure-level row that starts in [a, b), as compact tuples: [t_min, t_max, ra, dec, target, title, calibration?, exposure key].
 * The archive's pages are not in a fixed order, so asking for page 2 can repeat rows from page 1 and
 * skip others. A span that does not fit on one page is therefore split in two and asked for again.
 */
const PAGE = 5000;
const MAX_COMBINED_DAYS = 0.5;
async function fetchWindow(c, a, b, detector) {
  const filters = [
    { paramName: 'obs_collection', values: [c.collection] },
    { paramName: 'calib_level', values: c.combined ? [1, 2, 3] : [1, 2] },
    { paramName: 't_min', values: [{ min: a, max: b }] },
  ];
  if (detector) filters.push({ paramName: 'obs_id', values: [], freeText: `%${detector}%` });
  const j = await mast({ service: 'Mast.Caom.Filtered', format: 'json', pagesize: PAGE, page: 1, params: { columns: 'obs_id,target_name,s_ra,s_dec,t_min,t_max,obs_title,intentType,calib_level', filters } });
  if (j.paging && j.paging.rowsFiltered > PAGE) {
    if (b - a < 1e-4) throw new Error(`more than ${PAGE} rows start within ${b - a} days of MJD ${a}`);
    const mid = (a + b) / 2;
    // The archive's range is inclusive at both ends; rows exactly on the split are dropped from the second half.
    const first = await fetchWindow(c, a, mid, detector);
    return [...first, ...(await fetchWindow(c, mid, b, detector)).filter((r) => r[0] !== mid)];
  }
  const rows = [];
  for (const r of j.data) {
    if (r.t_min == null || r.t_max == null || r.s_ra == null || r.s_dec == null) continue;
    // A combined product covers one target from its first exposure to its last; one that spans more than MAX_COMBINED_DAYS mixes separate visits and is left out.
    if (r.calib_level === 3 && r.t_max - r.t_min > MAX_COMBINED_DAYS) continue;
    rows.push([r.t_min, r.t_max, r.s_ra, r.s_dec, r.target_name ?? '', c.detectors ? r.obs_title ?? '' : '', r.intentType === 'calibration' ? 1 : 0, detector ? r.obs_id.replace(detector, 'wfi') : '']);
  }
  return rows;
}

async function rowsFor(key) {
  const c = CRAFT[key];
  await mkdir(join(CACHE, key), { recursive: true });
  const all = [];
  for (let a = c.fromMjd; a < NOW_MJD; a += c.windowDays) {
    const b = a + c.windowDays;
    const file = join(CACHE, key, `${a}.json`);
    let rows = null;
    // A window that ended more than 60 days ago will not change; newer ones are asked for again.
    if (OFFLINE || b < NOW_MJD - 60) { try { rows = JSON.parse(await readFile(file, 'utf8')); } catch { /* not fetched yet */ } }
    if (!rows) {
      rows = [];
      for (const det of c.detectors ?? [null]) rows.push(...await fetchWindow(c, a, b, det));
      await writeFile(file, JSON.stringify(rows));
      process.stdout.write(`  ${key} MJD ${a}-${b}: ${rows.length} rows\n`);
    }
    all.push(...rows);
  }
  return all;
}

const DEG = Math.PI / 180;
const unit = (ra, dec) => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
const raDec = (v) => { const n = Math.hypot(v[0], v[1], v[2]); return [((Math.atan2(v[1], v[0]) / DEG) + 360) % 360, Math.asin(v[2] / n) / DEG]; };

/** Roman: one row per exposure at the midpoint of its two opposite detectors (or the one that is there). */
function pairUp(rows) {
  const by = new Map();
  for (const r of rows) { const g = by.get(r[7]); if (g) g.push(r); else by.set(r[7], [r]); }
  return [...by.values()].filter((g) => {
    // The two detectors sit about 0.2 degrees apart. A pair far outside that has a placeholder position in one row
    // (the archive holds a few near RA 0.5, Dec -0.3), and the exposure is left out.
    if (g.length < 2) return true;
    const a = unit(g[0][2], g[0][3]), b = unit(g[1][2], g[1][3]);
    const sep = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG;
    return sep > 0.1 && sep < 0.3;
  }).map((g) => {
    const v = [0, 0, 0];
    for (const r of g) { const u = unit(r[2], r[3]); v[0] += u[0]; v[1] += u[1]; v[2] += u[2]; }
    const [ra, dec] = raDec(v);
    return [Math.min(...g.map((r) => r[0])), Math.max(...g.map((r) => r[1])), ra, dec, g[0][4], g[0][5], g[0][6], ''];
  });
}

/**
 * Merge exposures into pointings: an exposure joins the current pointing while it is within `mergeDeg`
 * of its mean direction and starts no later than `gapDays` after it ended.
 */
export function merge(rows, mergeDeg, gapDays = 20 / 1440) {
  rows.sort((p, q) => p[0] - q[0]);
  const out = [];
  let cur = null;
  const close = () => {
    if (!cur) return;
    const [ra, dec] = raDec(cur.v);
    let name = '', best = 0;
    for (const [k, n] of cur.names) if (n > best) { best = n; name = k; }
    out.push({ start: cur.start, end: cur.end, ra, dec, name, cal: cur.cal * 2 > cur.n });
    cur = null;
  };
  const cosR = Math.cos(mergeDeg * DEG);
  for (const r of rows) {
    const u = unit(r[2], r[3]);
    if (cur) {
      const n = Math.hypot(cur.v[0], cur.v[1], cur.v[2]);
      const same = (cur.v[0] * u[0] + cur.v[1] * u[1] + cur.v[2] * u[2]) / n >= cosR;
      if (!same || r[0] > cur.end + gapDays) close();
    }
    if (!cur) cur = { start: r[0], end: r[1], v: [0, 0, 0], n: 0, cal: 0, names: new Map() };
    cur.v[0] += u[0]; cur.v[1] += u[1]; cur.v[2] += u[2];
    cur.n++; cur.cal += r[6];
    cur.end = Math.max(cur.end, r[1]);
    const name = GENERIC.has(String(r[4]).toUpperCase()) && r[5] ? r[5] : r[4];
    cur.names.set(name, (cur.names.get(name) ?? 0) + 1);
  }
  close();
  // Pointings never overlap: one that runs into the next is cut where the next begins.
  for (let i = 0; i + 1 < out.length; i++) if (out[i].end > out[i + 1].start) out[i].end = out[i + 1].start;
  return out.filter((p) => p.end > p.start);
}

async function build(key) {
  const c = CRAFT[key];
  let rows = await rowsFor(key);
  const archiveRows = rows.length;
  // Internal exposures (darks, lamps) carry the archive's placeholder position RA 0, Dec 0: the telescope was not looking there.
  rows = rows.filter((r) => !(r[2] === 0 && r[3] === 0));
  const placeholderRows = archiveRows - rows.length;
  // Roman's archive does not mark its darks as calibration; the exposure key names the optical element.
  if (c.detectors) for (const r of rows) if (/dark/i.test(r[7])) r[6] = 1;
  if (c.detectors) rows = pairUp(rows);
  // Times are stored as whole seconds; a pointing that rounds to no length at all is dropped.
  const sec = (mjd) => Math.round((mjd - EPOCH_MJD) * 86_400);
  const blocks = merge(rows, c.mergeDeg).filter((p) => sec(p.end) > sec(p.start));
  const names = [], index = new Map();
  const buf = Buffer.alloc(blocks.length * 20);
  blocks.forEach((p, i) => {
    let n = index.get(p.name);
    if (n === undefined) { n = names.length; names.push(p.name); index.set(p.name, n); }
    const o = i * 20;
    buf.writeUInt32LE(Math.round((p.start - EPOCH_MJD) * 86_400), o);
    buf.writeUInt32LE(Math.round((p.end - EPOCH_MJD) * 86_400), o + 4);
    buf.writeFloatLE(p.ra, o + 8);
    buf.writeFloatLE(p.dec, o + 12);
    buf.writeUInt32LE((n & 0xffffff) | (p.cal ? 1 << 24 : 0), o + 16);
  });
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, `${key}.bin`), buf);
  let previous = null;
  try { previous = JSON.parse(await readFile(join(OUT, `${key}.json`), 'utf8')); } catch { /* first build */ }
  const meta = {
    telescope: key, fetchedUtc: (OFFLINE && previous?.fetchedUtc) || new Date().toISOString(),
    source: `MAST CAOM (Mast.Caom.Filtered: obs_collection=${c.collection}, calib_level ${c.combined ? '1, 2 and 3 (combined products up to half a day)' : '1 and 2'}${c.detectors ? `, detectors ${c.detectors.join(' and ')}` : ''})`,
    archiveRows, placeholderRows, pointings: blocks.length, mergeDeg: c.mergeDeg, epochMjd: EPOCH_MJD,
    firstMjd: blocks[0]?.start ?? null, lastMjd: blocks.at(-1)?.end ?? null,
    note: 'Times are UTC. A pointing is a run of exposures within mergeDeg of one another; the position is their mean. Roll about the line of sight is not recorded.',
    names,
  };
  await writeFile(join(OUT, `${key}.json`), JSON.stringify(meta));
  console.log(`${key}: ${archiveRows} archive rows -> ${blocks.length} pointings, ${names.length} names, ${(buf.length / 1e6).toFixed(2)} MB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = process.argv.slice(2).filter((a) => a in CRAFT);
  const from = process.argv.find((a) => a.startsWith('--from='));
  for (const key of want.length ? want : Object.keys(CRAFT)) {
    // Windows are counted from the start date, so a different start uses its own cache files.
    if (from && want.length === 1) CRAFT[key].fromMjd = Number(from.slice(7));
    await build(key);
  }
}
