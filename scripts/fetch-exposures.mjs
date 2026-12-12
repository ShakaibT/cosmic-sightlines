#!/usr/bin/env node
/**
 * Fetch the Roman exposures behind each released image from the MAST archive (CAOM observation
 * table, public, no login).
 *
 *   npm run fetch:exposures                 # every image in images.json that has a programme number
 *   npm run fetch:exposures -- fornax-a     # one image
 *
 * Each archive row is one detector of one exposure, with its start and end time (MJD, UTC), filter
 * and sky outline (s_region). Rows are grouped into exposures. A programme can contain other fields,
 * so only exposures whose detectors fall inside the released image's frame are kept.
 *
 * Writes public/data/images/exposures/<image id>.json (every kept exposure with its detector
 * outlines) and fills the image's "observation" block in images.json (first start, last end, count,
 * filters), which drives the timeline markers and the "where was Roman" calculation.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'images', 'exposures');
const API = 'https://mast.stsci.edu/api/v0/invoke';

async function query(program, page) {
  const request = {
    service: 'Mast.Caom.Filtered', format: 'json', pagesize: 5000, page,
    params: {
      columns: 'obs_id,s_ra,s_dec,t_min,t_max,t_exptime,filters,calib_level,dataproduct_type,s_region',
      filters: [{ paramName: 'obs_collection', values: ['ROMAN'] }, { paramName: 'proposal_id', values: [String(program)] }],
    },
  };
  const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `request=${encodeURIComponent(JSON.stringify(request))}` });
  if (!res.ok) throw new Error(`MAST HTTP ${res.status}`);
  const json = await res.json();
  if (json.status !== 'COMPLETE') throw new Error(`MAST status ${json.status}: ${json.msg}`);
  return json;
}

const round = (x, n) => Number(x.toFixed(n));
function parseRegion(s) {
  const m = /^POLYGON\s+(?:ICRS\s+)?(.*)$/i.exec((s ?? '').trim());
  if (!m) return null;
  const n = m[1].trim().split(/\s+/).map(Number);
  if (n.length < 8 || n.some(Number.isNaN)) return null;
  return n.map((v) => round(v, 6));
}

const DEG = Math.PI / 180;
/** Inverse of the image's gnomonic (TAN) astrometry; mirrors src/images/wcs.ts. */
function insideFrame(wcs, raDeg, decDeg) {
  const ra0 = wcs.referenceValue[0] * DEG, dec0 = wcs.referenceValue[1] * DEG, ra = raDeg * DEG, dec = decDeg * DEG;
  const d = Math.sin(dec0) * Math.sin(dec) + Math.cos(dec0) * Math.cos(dec) * Math.cos(ra - ra0);
  if (d <= 0) return false;
  const xi = (Math.cos(dec) * Math.sin(ra - ra0)) / d;
  const eta = (Math.cos(dec0) * Math.sin(dec) - Math.sin(dec0) * Math.cos(dec) * Math.cos(ra - ra0)) / d;
  const c = Math.cos(wcs.rotation * DEG), s = Math.sin(wcs.rotation * DEG), s1 = wcs.scale[0] * DEG, s2 = wcs.scale[1] * DEG;
  const m = [s1 * c, -s2 * s, s1 * s, s2 * c], det = m[0] * m[3] - m[1] * m[2];
  const dx = (m[3] * xi - m[1] * eta) / det, dy = (-m[2] * xi + m[0] * eta) / det;
  const x = dx - 0.5 + wcs.referencePixel[0], y = wcs.referenceDimension[1] + 0.5 - wcs.referencePixel[1] - dy;
  return x >= 0 && y >= 0 && x <= wcs.referenceDimension[0] && y <= wcs.referenceDimension[1];
}

async function run(image) {
  const program = image.program;
  const rows = [];
  for (let page = 1; ; page++) {
    const j = await query(program, page);
    rows.push(...j.data);
    if (!j.paging || page >= j.paging.pagesFiltered) break;
  }
  const exposures = new Map();
  for (const r of rows) {
    const m = /^(r\d+_\d+)_wfi(\d\d)_/.exec(r.obs_id ?? '');
    const poly = parseRegion(r.s_region);
    if (!m || r.calib_level !== 2 || !poly) continue;
    let e = exposures.get(m[1]);
    if (!e) exposures.set(m[1], (e = { id: m[1], mjdStart: r.t_min, mjdEnd: r.t_max, exptime: round(r.t_exptime, 2), filter: r.filters, detectors: {} }));
    e.mjdStart = Math.min(e.mjdStart, r.t_min);
    e.mjdEnd = Math.max(e.mjdEnd, r.t_max);
    e.detectors[m[2]] = poly;
  }
  const all = [...exposures.values()].sort((a, b) => a.mjdStart - b.mjdStart);
  const list = all.filter((e) => {
    const polys = Object.values(e.detectors);
    let inside = 0;
    for (const p of polys) if (insideFrame(image.wcs, (p[0] + p[4]) / 2, (p[1] + p[5]) / 2)) inside++;
    return inside >= polys.length / 2;
  });
  await mkdir(OUT, { recursive: true });
  const source = 'MAST CAOM (Mast.Caom.Filtered: obs_collection=ROMAN, proposal_id, calib_level 2). Times are MJD in UTC; outlines are RA, Dec pairs in degrees (ICRS).';
  await writeFile(join(OUT, `${image.id}.json`), JSON.stringify({ image: image.id, program: String(program), fetchedUtc: new Date().toISOString(), source, exposures: list }));
  const filters = [...new Set(list.map((e) => e.filter))].sort();
  image.observation = list.length
    ? { mjdStart: list[0].mjdStart, mjdEnd: list.at(-1).mjdEnd, exposures: list.length, exposureSeconds: Math.round(list.reduce((s, e) => s + e.exptime, 0)), filters, programExposures: all.length, source: 'MAST archive (CAOM), level-2 exposures inside the image frame', fetchedUtc: new Date().toISOString() }
    : null;
  console.log(`${image.id} (programme ${program}): ${rows.length} archive rows, ${all.length} exposures, ${list.length} inside the frame; MJD ${list[0]?.mjdStart.toFixed(4)} to ${list.at(-1)?.mjdEnd.toFixed(4)}; ${filters.join(', ')}`);
}

const MANIFEST = join(ROOT, 'public', 'data', 'images', 'images.json');
const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
const only = process.argv.slice(2);
// Roman pictures only: the query asks the Roman archive, so a Webb or Hubble programme number would come back empty.
for (const image of manifest.images) if (image.telescope === 'Roman' && image.program && image.wcs && (!only.length || only.includes(image.id))) await run(image);
await writeFile(MANIFEST, JSON.stringify(manifest, null, 2));
