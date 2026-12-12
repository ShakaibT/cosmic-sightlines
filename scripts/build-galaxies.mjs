/**
 * Build the galaxy data for the outer tiers.
 *
 *   npm run build:galaxies
 *
 * 1. Local Group and nearby dwarfs: McConnachie 2012 (AJ 144, 4), January 2021 public update,
 *    from the Canadian Astronomy Data Centre. Position, distance modulus, heliocentric velocity,
 *    V magnitude. -> public/data/sky/localgroup.json
 * 2. Large-scale structure: 2MASS Redshift Survey (Huchra et al. 2012, ApJS 199, 26), catalogue
 *    v2.4. Heliocentric velocities are moved to the CMB frame with the Planck 2018 solar dipole
 *    and turned into distances with Hubble's law (H0 = 67.4 km/s/Mpc, Planck 2018).
 *    -> public/data/sky/galaxies.bin (Float32 x, y, z in Mpc, ICRS axes, Sun at the origin; then
 *    absolute K magnitude) and galaxies.json (provenance).
 *
 * Downloads are cached in .cache/galaxies/ and treated as data only.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'galaxies');
const OUT = join(ROOT, 'public', 'data', 'sky');
const LG_URL = 'https://www.cadc-ccda.hia-iha.nrc-cnrc.gc.ca/files/vault/PANDAS/NearbyGals/NearbyGalaxies_Jan2021_PUBLIC.fits';
const TMRS_URL = 'http://tdc-www.harvard.edu/2mrs/2mrs_v240.tgz';
const DEG = Math.PI / 180;
const H0 = 67.4; // km/s/Mpc, Planck 2018 VI
/** Sun's velocity relative to the CMB: Planck 2018 I, 369.82 km/s toward galactic (l, b) = (264.021, 48.253) deg. */
const DIPOLE = { v: 369.82, l: 264.021 * DEG, b: 48.253 * DEG };

async function cached(url, name) {
  await mkdir(CACHE, { recursive: true });
  const path = join(CACHE, name);
  if (!existsSync(path)) {
    console.log(`downloading ${url}`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    await writeFile(path, Buffer.from(await r.arrayBuffer()));
  }
  return path;
}

/** Read the first binary-table extension of a FITS file (only the A, E and I column types used here). */
function readFitsTable(buf) {
  const header = (off) => {
    const cards = {};
    for (;;) {
      for (let i = 0; i < 2880; i += 80) {
        const c = buf.toString('latin1', off + i, off + i + 80);
        if (c.startsWith('END')) return { cards, next: off + 2880 };
        const m = /^(\S+)\s*=\s*('([^']*)'|[^/]*)/.exec(c);
        if (m) cards[m[1]] = (m[3] ?? m[2]).trim();
      }
      off += 2880;
    }
  };
  const h = header(header(0).next);
  const rowLen = Number(h.cards.NAXIS1), rows = Number(h.cards.NAXIS2), n = Number(h.cards.TFIELDS);
  const cols = [];
  let o = 0;
  for (let i = 1; i <= n; i++) {
    const f = /^(\d*)([AEI])/.exec(h.cards[`TFORM${i}`]);
    if (!f) throw new Error(`unsupported FITS column type ${h.cards[`TFORM${i}`]}`);
    const count = Number(f[1] || 1), size = f[2] === 'A' ? count : f[2] === 'E' ? 4 : 2;
    cols.push({ name: h.cards[`TTYPE${i}`], type: f[2], offset: o, size });
    o += size;
  }
  const out = [];
  for (let r = 0; r < rows; r++) {
    const base = h.next + r * rowLen, row = {};
    for (const c of cols)
      row[c.name] = c.type === 'A' ? buf.toString('latin1', base + c.offset, base + c.offset + c.size).trim() : c.type === 'E' ? buf.readFloatBE(base + c.offset) : buf.readInt16BE(base + c.offset);
    out.push(row);
  }
  return out;
}
const sexa = (s) => {
  const neg = s.trim().startsWith('-');
  const [a, b, c] = s.replace(/[+-]/, '').trim().split(/[\s:]+/).map(Number);
  return (neg ? -1 : 1) * (a + b / 60 + c / 3600);
};

// ---- Local Group ----
const rows = readFitsTable(await readFile(await cached(LG_URL, 'NearbyGalaxies_Jan2021_PUBLIC.fits')));
const local = [];
for (const r of rows) {
  const dmod = r.dmod;
  if (!(dmod > 0 && dmod < 90)) continue; // 99.99 marks "not measured"
  const distKpc = 10 ** (dmod / 5 + 1) / 1000;
  const good = (x) => Math.abs(x) < 900;
  const ra = sexa(r.RA) * 15, dec = sexa(r.Dec);
  if (!Number.isFinite(ra) || !Number.isFinite(dec)) throw new Error(`cannot read coordinates of ${r.GalaxyName}`);
  local.push({
    name: r.GalaxyName.replace(/^\*/, '').trim(),
    ra: +ra.toFixed(5), dec: +dec.toFixed(5),
    distKpc: +distKpc.toFixed(1),
    vHelio: good(r.vh) ? +r.vh.toFixed(1) : null,
    absMagV: good(r.Vmag) && r.Vmag < 90 ? +(r.Vmag - dmod).toFixed(2) : null,
  });
}
// The public catalogue file leaves out the Andromeda galaxy itself. Its row comes from the published
// paper (McConnachie 2012, Table 2: distance modulus 24.47 ± 0.07, heliocentric velocity -300.0 km/s) and its
// position from the 2MRS catalogue entry 00424433+4116074. No V magnitude is given there, so none is stored.
if (!local.some((g) => g.name === 'Andromeda'))
  local.push({ name: 'Andromeda', ra: 10.68471, dec: 41.26875, distKpc: +(10 ** (24.47 / 5 + 1) / 1000).toFixed(1), vHelio: -300.0, absMagV: null, addedFromPaper: true });
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, 'localgroup.json'), JSON.stringify({
  source: 'McConnachie 2012, AJ 144, 4; January 2021 public update (CADC)', url: LG_URL, builtUtc: new Date().toISOString(),
  note: 'Distance from the catalogue distance modulus. absMagV = apparent V minus distance modulus (no extinction correction).',
  galaxies: local,
}));
console.log(`Local Group: ${local.length} of ${rows.length} catalogue rows have a distance`);

// ---- 2MRS ----
const tgz = await cached(TMRS_URL, '2mrs_v240.tgz');
const text = execFileSync('tar', ['xzOf', tgz, 'catalog/2mrs_1175_done.dat'], { maxBuffer: 64 * 1024 * 1024 }).toString('latin1');
const apex = [Math.cos(DIPOLE.b) * Math.cos(DIPOLE.l), Math.cos(DIPOLE.b) * Math.sin(DIPOLE.l), Math.sin(DIPOLE.b)];
// Local Group frame: Karachentsev & Makarov 1996, AJ 111, 794 (the Sun moves at 316 km/s toward l = 93, b = -4).
const LG = { v: 316, l: 93 * DEG, b: -4 * DEG };
const lgApex = [Math.cos(LG.b) * Math.cos(LG.l), Math.cos(LG.b) * Math.sin(LG.l), Math.sin(LG.b)];
const NEAR_KMS = 3000, FAR_KMS = 6000, MIN_KMS = 200;
/** Comoving distance in Mpc at redshift z, flat matter + dark energy (Planck 2018 Om = 0.315), Simpson's rule. */
const OM = 0.315, C_KMS = 299_792.458;
function comovingMpc(z) {
  const f = (x) => 1 / Math.sqrt(OM * (1 + x) ** 3 + 1 - OM), n = 16, h = z / n;
  let sum = f(0) + f(z);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * f(i * h);
  return (C_KMS / H0) * sum * h / 3;
}
const pts = [];
let total = 0, tooNear = 0;
for (const line of text.split('\n')) {
  if (!line || line.startsWith('#')) continue;
  total++;
  const f = line.trim().split(/\s+/);
  const ra = Number(f[1]) * DEG, dec = Number(f[2]) * DEG, l = Number(f[3]) * DEG, b = Number(f[4]) * DEG, k = Number(f[5]), v = Number(f[24]);
  if (!Number.isFinite(v) || !Number.isFinite(k)) continue;
  const vCmb = v + DIPOLE.v * (Math.cos(b) * Math.cos(l) * apex[0] + Math.cos(b) * Math.sin(l) * apex[1] + Math.sin(b) * apex[2]);
  const vLg = v + LG.v * (Math.cos(b) * Math.cos(l) * lgApex[0] + Math.cos(b) * Math.sin(l) * lgApex[1] + Math.sin(b) * lgApex[2]);
  // Nearby, the Local Group shares most of our motion toward the microwave-background dipole, so velocities in the
  // background's frame put galaxies within about 40 Mpc up to three times too far or lose them. The Local Group
  // frame is used below NEAR_KMS, the background's frame above FAR_KMS, and a mix of the two in between.
  const w = Math.min(1, Math.max(0, (vLg - NEAR_KMS) / (FAR_KMS - NEAR_KMS)));
  const vFlow = (1 - w) * vLg + w * vCmb;
  // Below about 200 km/s (3 Mpc) a galaxy's own motion is as large as the Hubble flow, so the distance would be meaningless.
  if (vFlow < MIN_KMS) { tooNear++; continue; }
  const d = comovingMpc(vFlow / C_KMS);
  pts.push(d * Math.cos(dec) * Math.cos(ra), d * Math.cos(dec) * Math.sin(ra), d * Math.sin(dec), k - 5 * Math.log10(d * 1e5));
}
await writeFile(join(OUT, 'galaxies.bin'), Buffer.from(new Float32Array(pts).buffer));
await writeFile(join(OUT, 'galaxies.json'), JSON.stringify({
  source: '2MASS Redshift Survey, Huchra et al. 2012, ApJS 199, 26; catalogue v2.4', url: TMRS_URL, builtUtc: new Date().toISOString(),
  count: pts.length / 4, catalogueRows: total, droppedBelow200KmS: tooNear, frames: { localGroup: { kmS: LG.v, lDeg: 93, bDeg: -4, belowKmS: NEAR_KMS }, cmbAboveKmS: FAR_KMS }, h0: H0, dipole: { kmS: DIPOLE.v, lDeg: 264.021, bDeg: 48.253 },
  layout: 'Float32 little-endian: x, y, z (Mpc, ICRS axes, Sun at origin), absolute K magnitude',
  note: 'Distances are comoving distances at the redshift of the flow velocity (flat matter + dark energy, Om 0.315): Local Group frame below 3,000 km/s, CMB frame above 6,000 km/s, a linear mix between. Peculiar velocities are not corrected, so clusters are stretched along the line of sight.',
}));
console.log(`2MRS: ${pts.length / 4} galaxies written, ${tooNear} dropped below 200 km/s, of ${total}`);
