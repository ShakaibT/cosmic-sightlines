/**
 * Detector layouts of the cameras the app compares, from STScI's Science Instrument Aperture Files
 * (the files the observatories themselves are planned with), as published in the pysiaf repository.
 *
 *   npm run build:footprints
 *
 * Writes src/telescopes/footprints.generated.ts: for each camera, one polygon per detector, as offsets
 * east and north of the camera's centre in arcseconds, turned so the first detector's own "up" axis
 * points north. Downloads are kept in .cache/siaf/.
 *
 * Frames. An aperture's corners are given in its "ideal" frame (arcseconds from its reference point).
 * They go to the telescope's V2, V3 frame by
 *   v2 = V2Ref + parity * x * cos(a) + y * sin(a),   v3 = V3Ref - parity * x * sin(a) + y * cos(a)
 * with a = V3IdlYAngle. V1 is the boresight and (V1, V2, V3) is right-handed, so with V3 toward north,
 * V2 points east. tests/footprints.test.ts checks the result for Roman against the detector outlines the
 * archive publishes for real exposures.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cache = join(root, '.cache', 'siaf');
const BASE = 'https://raw.githubusercontent.com/spacetelescope/pysiaf/main/pysiaf/prd_data';
const FILES = {
  roman: 'Roman/PRDOPSRSOC-016/roman_siaf.xml',
  nircam: 'JWST/PRDOPSSOC-075/SIAFXML/SIAFXML/NIRCam_SIAF.xml',
  miri: 'JWST/PRDOPSSOC-075/SIAFXML/SIAFXML/MIRI_SIAF.xml',
  hst: 'HST/siaf.dat-Latest',
};

async function load(key) {
  const file = join(cache, FILES[key].split('/').pop());
  if (!existsSync(file)) {
    mkdirSync(cache, { recursive: true });
    const r = await fetch(`${BASE}/${FILES[key]}`);
    if (!r.ok) throw new Error(`${FILES[key]}: HTTP ${r.status}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return readFileSync(file, 'utf8');
}

/** Apertures of a JWST- or Roman-style SIAF XML file, by name. */
function xmlApertures(text) {
  const out = new Map();
  for (const entry of text.split('<SiafEntry>').slice(1)) {
    const tag = (t) => new RegExp(`<${t}>([^<]*)</${t}>`).exec(entry)?.[1];
    const num = (t) => Number(tag(t));
    const name = tag('AperName');
    if (!name || !tag('XIdlVert1')) continue;
    out.set(name, {
      name, v2: num('V2Ref'), v3: num('V3Ref'), parity: num('VIdlParity'), angle: num('V3IdlYAngle'),
      corners: [1, 2, 3, 4].map((i) => [num(`XIdlVert${i}`), num(`YIdlVert${i}`)]),
    });
  }
  return out;
}

/**
 * Apertures of Hubble's fixed-column siaf.dat, by name. Each aperture is a run of records told apart by
 * the letters at the end of the line: the first (..AJ) has the name and V2, V3; the third starts with
 * the parity; the two ending AQ hold the four corners; the one ending AN starts with the angles of the
 * ideal x and y axes from V3.
 */
function hstApertures(text) {
  const out = new Map();
  const lines = text.split('\n');
  const nums = (s) => (s.match(/[+-]\d[\d.]*(?:E[+-]\d+)?/g) ?? []).map(Number);
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Z][A-Z0-9-]*)\s+([+-][\d.]+)\s+([+-][\d.]+)\s*(QUAD|RECT|CIRC|PICK)/.exec(lines[i]);
    if (!m || m[4] !== 'QUAD') continue;
    const block = [];
    for (let j = i + 1; j < lines.length && block.length < 40; j++) { block.push(lines[j]); if (/\sAN\s*$/.test(lines[j])) break; }
    const q = block.filter((l) => /AQ\s*$/.test(l)).flatMap(nums);
    const an = block.find((l) => /\sAN\s*$/.test(l));
    const parity = Number(/^\s*([+-]?1)/.exec(block[1] ?? '')?.[1]);
    if (q.length !== 8 || !an || !parity) continue;
    out.set(m[1], { name: m[1], v2: Number(m[2]), v3: Number(m[3]), parity, angle: nums(an)[1], corners: [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]] });
  }
  return out;
}

const DEG = Math.PI / 180;
const toV = (a) => a.corners.map(([x, y]) => {
  const c = Math.cos(a.angle * DEG), s = Math.sin(a.angle * DEG);
  return [a.v2 + a.parity * x * c + y * s, a.v3 - a.parity * x * s + y * c];
});
const area = (p) => Math.abs(p.reduce((sum, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return sum + x * v - u * y; }, 0)) / 2;

/** Detector polygons [east, north] in arcseconds about the layout's centre, first detector's "up" to north. */
function layout(apertures, names) {
  const aps = names.map((n) => { const a = apertures.get(n); if (!a) throw new Error(`aperture ${n} not found`); return a; });
  // With V3 north, V2 is east and the first detector's ideal y axis sits at position angle `angle`; turn it back to north.
  const c = Math.cos(aps[0].angle * DEG), s = Math.sin(aps[0].angle * DEG);
  let polys = aps.map((a) => toV(a).map(([e, n]) => [e * c - n * s, e * s + n * c]));
  const all = polys.flat();
  const mid = (k) => (Math.min(...all.map((p) => p[k])) + Math.max(...all.map((p) => p[k]))) / 2;
  const [ce, cn] = [mid(0), mid(1)];
  polys = polys.map((p) => p.map(([e, n]) => [Math.round((e - ce) * 100) / 100, Math.round((n - cn) * 100) / 100]));
  return { detectors: names, polygons: polys, areaArcsec2: Math.round(polys.reduce((t, p) => t + area(p), 0)) };
}

const roman = xmlApertures(await load('roman'));
const nircam = xmlApertures(await load('nircam'));
const miri = xmlApertures(await load('miri'));
const hst = hstApertures(await load('hst'));

const two = (i) => String(i).padStart(2, '0');
const data = {
  wfi: layout(roman, Array.from({ length: 18 }, (_, i) => `WFI${two(i + 1)}_FULL`)),
  nircam: layout(nircam, ['NRCA1_FULL', 'NRCA2_FULL', 'NRCA3_FULL', 'NRCA4_FULL', 'NRCB1_FULL', 'NRCB2_FULL', 'NRCB3_FULL', 'NRCB4_FULL']),
  nircamLong: layout(nircam, ['NRCA5_FULL', 'NRCB5_FULL']),
  miri: layout(miri, ['MIRIM_ILLUM']),
  acs: layout(hst, ['JWFC1', 'JWFC2']),
  uvis: layout(hst, ['IUVIS1', 'IUVIS2']),
  ir: layout(hst, ['IIR']),
};

for (const [k, v] of Object.entries(data)) console.log(k.padEnd(11), String(v.polygons.length).padStart(2), 'detectors', (v.areaArcsec2 / 3600).toFixed(2).padStart(8), 'sq arcmin');
const header = `// Generated by scripts/build-footprints.mjs from STScI's Science Instrument Aperture Files (pysiaf prd_data:\n// ${Object.values(FILES).join(', ')}). Do not edit by hand.\n// Per camera: one polygon per detector, [east, north] offsets from the layout centre in arcseconds, first detector's "up" to north.\n`;
writeFileSync(join(root, 'src', 'telescopes', 'footprints.generated.ts'), `${header}export const LAYOUTS: Record<string, { detectors: string[]; polygons: [number, number][][]; areaArcsec2: number }> = ${JSON.stringify(data)};\n`);
