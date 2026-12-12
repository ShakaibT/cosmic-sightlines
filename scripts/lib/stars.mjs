/**
 * Star motions: the arithmetic for turning catalogue rows (position, parallax, proper motion,
 * radial velocity) into a place and a straight-line velocity in space. No files, no network.
 * Positions are ICRS in parsecs from the Sun; velocities are parsecs per Julian year.
 */

/** Radians per year for one milliarcsecond per year. */
export const MAS_YR = Math.PI / 180 / 3600 / 1000;
/** Parsecs per year for one kilometre per second. */
export const KMS_PC_YR = (86400 * 365.25) / 3.0856775814913673e13;
/** A star with no usable parallax is drawn far away, in the right direction. */
export const FAR_PC = 100000;
/** Bytes per star in stars.bin. */
export const RECORD = 32;

/** Unit vectors at a sky position: outward, toward increasing right ascension, toward north. */
export function basis(raRad, decRad) {
  const cr = Math.cos(raRad), sr = Math.sin(raRad), cd = Math.cos(decRad), sd = Math.sin(decRad);
  return { p: [cd * cr, cd * sr, sd], e: [-sr, cr, 0], n: [-sd * cr, -sd * sr, cd] };
}

/**
 * Velocity in space, pc/yr. `pmRa` is the proper motion in right ascension times cos(declination),
 * as Hipparcos and Gaia both give it, in mas/yr. With no radial velocity the star is given none:
 * it then moves across the sky correctly at first, but its distance does not change.
 */
export function spaceVelocity(raRad, decRad, distPc, pmRa, pmDec, rvKms) {
  const { p, e, n } = basis(raRad, decRad);
  const a = distPc * pmRa * MAS_YR, b = distPc * pmDec * MAS_YR, r = Number.isFinite(rvKms) ? rvKms * KMS_PC_YR : 0;
  return [a * e[0] + b * n[0] + r * p[0], a * e[1] + b * n[1] + r * p[1], a * e[2] + b * n[2] + r * p[2]];
}

/** Where a star is after some years (negative for the past), moving in a straight line. */
export const moved = (pos, vel, years) => [pos[0] + vel[0] * years, pos[1] + vel[1] * years, pos[2] + vel[2] * years];

/**
 * A Gaia DR3 row as a star at epoch J2000. Gaia gives positions for 2016.0, so the star is run
 * back 16 years along its own motion. A parallax under five times its error gives no distance.
 */
export function fromGaia({ ra, dec, parallax, parallaxOverError, pmra, pmdec, rv }) {
  if (!Number.isFinite(pmra) || !Number.isFinite(pmdec)) return null;
  const known = Number.isFinite(parallax) && parallax > 0 && parallaxOverError > 5;
  const dist = known ? 1000 / parallax : FAR_PC;
  const raRad = (ra * Math.PI) / 180, decRad = (dec * Math.PI) / 180, { p } = basis(raRad, decRad);
  const vel = spaceVelocity(raRad, decRad, dist, pmra, pmdec, known ? rv : NaN);
  const pos = moved([p[0] * dist, p[1] * dist, p[2] * dist], vel, -16);
  return { pos, vel, known, hasRv: known && Number.isFinite(rv), dist: Math.hypot(...pos) };
}

/** Least-squares polynomial through points, lowest power first. */
export function fitPoly(xs, ys, degree) {
  const n = degree + 1, A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (let k = 0; k < xs.length; k++) {
    const pw = [1];
    for (let i = 1; i < 2 * n; i++) pw.push(pw[i - 1] * xs[k]);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += pw[i + j]; A[i][n] += pw[i] * ys[k]; }
  }
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}
export const poly = (c, x) => c.reduceRight((acc, k) => acc * x + k, 0);

/** Absolute magnitude from apparent magnitude and distance. */
export const absMag = (mag, distPc) => mag - 5 * Math.log10(distPc / 10);

/**
 * Pack stars, brightest first, 32 bytes each (little-endian): x, y, z (pc, float32); vx, vy, vz
 * (pc/yr, float32); apparent and absolute magnitude (thousandths, int16); r, g, b; flags
 * (bit 0 distance known, bit 1 radial velocity measured, bit 2 proper motion measured).
 */
export function packStars(rows) {
  const buf = Buffer.alloc(rows.length * RECORD);
  const i16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 1000)));
  rows.forEach((r, i) => {
    const o = i * RECORD;
    for (let k = 0; k < 3; k++) { buf.writeFloatLE(r.pos[k], o + 4 * k); buf.writeFloatLE(r.vel[k], o + 12 + 4 * k); }
    buf.writeInt16LE(i16(r.mag), o + 24); buf.writeInt16LE(i16(r.abs), o + 26);
    buf.writeUInt8(r.rgb[0], o + 28); buf.writeUInt8(r.rgb[1], o + 29); buf.writeUInt8(r.rgb[2], o + 30);
    buf.writeUInt8((r.known ? 1 : 0) | (r.hasRv ? 2 : 0) | (r.hasPm ? 4 : 0), o + 31);
  });
  return buf;
}
