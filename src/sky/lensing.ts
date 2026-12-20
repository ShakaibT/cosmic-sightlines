/**
 * How a black hole that does not spin bends light: the Schwarzschild solution, exactly, for a viewer
 * who hangs still at some distance from it. No drawing and no browser in this file.
 *
 * Units: lengths are in gravitational radii, GM/c² (so the event horizon is at 2, light can circle at
 * 3, and the critical impact parameter is √27). Angles are radians.
 *
 * The path of light obeys (du/dφ)² = 1/b² − u² + 2u³, with u = 1/r and b the impact parameter. The
 * angle swept between u = 0 and some u is an elliptic integral; for b above the critical value it is
 * written in Darwin's form (C. Darwin 1959, Proc. R. Soc. A 249, 180) and worked out with Carlson's
 * R_F. tests/lensing.test.ts sets it beside a plain numerical integration and the two textbook limits.
 *
 * SIMPLIFIED: real black holes spin; the viewer's own speed and the slowing of time near the hole are
 * left out; only what a still viewer would see is worked out.
 */

/** The impact parameter below which light falls in: √27 gravitational radii. */
export const B_CRIT = Math.sqrt(27);
/** The event horizon and the radius at which light can circle, in gravitational radii. */
export const HORIZON = 2, PHOTON_SPHERE = 3;

/** Carlson's symmetric elliptic integral of the first kind, by his duplication rule. */
export function carlsonRF(x: number, y: number, z: number): number {
  for (let i = 0; i < 60; i++) {
    const lambda = Math.sqrt(x * y) + Math.sqrt(y * z) + Math.sqrt(z * x);
    x = (x + lambda) / 4; y = (y + lambda) / 4; z = (z + lambda) / 4;
    const mean = (x + y + z) / 3, dx = 1 - x / mean, dy = 1 - y / mean, dz = 1 - z / mean;
    if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < 1e-9) {
      const e2 = dx * dy - dz * dz, e3 = dx * dy * dz;
      return (1 - e2 / 10 + e3 / 14 + (e2 * e2) / 24 - (3 * e2 * e3) / 44) / Math.sqrt(mean);
    }
  }
  return 1 / Math.sqrt((x + y + z) / 3);
}
/** The incomplete elliptic integral F(φ, k) for 0 ≤ φ ≤ π/2, given sin φ and k². */
const ellipticF = (sinPhi: number, k2: number): number => sinPhi * carlsonRF(1 - sinPhi * sinPhi, 1 - k2 * sinPhi * sinPhi, 1);

/** The closest approach (in gravitational radii) of light with impact parameter b > √27: the largest root of r³ − b²r + 2b² = 0. */
export function closestApproach(b: number): number {
  if (!(b > B_CRIT)) return Number.NaN;
  return ((2 * b) / Math.sqrt(3)) * Math.cos(Math.acos(-B_CRIT / b) / 3);
}

/** Darwin's quantities for a path whose closest approach is p. */
function darwin(p: number): { scale: number; k2: number; sinInf: number; sinAt: (u: number) => number } {
  const q = Math.sqrt((p - 2) * (p + 6));
  const span = q - p + 6;
  return {
    scale: 2 * Math.sqrt(p / q),
    k2: span / (2 * q),
    sinInf: Math.sqrt((q - p + 2) / span),
    // u = ((Q − P + 6) sin²ζ − (Q − P + 2)) / 4P
    sinAt: (u: number) => Math.sqrt(Math.min(1, Math.max(0, (4 * p * u + q - p + 2) / span))),
  };
}

/** A 24-point Gauss–Legendre rule on [−1, 1], for the paths that have no closest approach. */
const GL_X = [0.0640568928626056, 0.1911188674736163, 0.3150426796961634, 0.4337935076260451, 0.5454214713888396, 0.6480936519369755, 0.7401241915785544, 0.820001985973903, 0.8864155270044011, 0.9382745520027328, 0.9747285559713095, 0.9951872199970213];
const GL_W = [0.1279381953467522, 0.1258374563468283, 0.1216704729278034, 0.1155056680537256, 0.1074442701159656, 0.0976186521041139, 0.0861901615319533, 0.0733464814110803, 0.0592985849154368, 0.0442774388174198, 0.0285313886289337, 0.0123412297999872];
function gauss(f: (x: number) => number, a: number, b: number): number {
  const half = (b - a) / 2, mid = (a + b) / 2;
  let sum = 0;
  for (let i = 0; i < GL_X.length; i++) sum += GL_W[i] * (f(mid - half * GL_X[i]) + f(mid + half * GL_X[i]));
  return sum * half;
}

/**
 * The angle round the hole that light sweeps between far away (u = 0) and the radius 1/u, on a path
 * of impact parameter b, without passing its closest approach on the way. For b > √27, u must not
 * exceed 1/closestApproach(b).
 */
export function sweep(b: number, u: number): number {
  if (u <= 0) return 0;
  if (b > B_CRIT) {
    const d = darwin(closestApproach(b));
    return d.scale * (ellipticF(d.sinAt(u), d.k2) - ellipticF(d.sinInf, d.k2));
  }
  // No turning point: the integrand is smooth, cut into pieces so that the rule holds close to the critical path too.
  const f = (x: number) => 1 / Math.sqrt(Math.max(1e-300, 1 / (b * b) - x * x + 2 * x * x * x));
  let total = 0;
  const pieces = 8;
  for (let i = 0; i < pieces; i++) total += gauss(f, (u * i) / pieces, (u * (i + 1)) / pieces);
  return total;
}

/**
 * The total bending of light that comes in from far away, passes the hole with impact parameter b and
 * leaves to far away again. Infinite at √27 and below (the light does not leave).
 */
export function deflection(b: number): number {
  if (!(b > B_CRIT)) return Infinity;
  const d = darwin(closestApproach(b));
  return 2 * d.scale * (ellipticF(1, d.k2) - ellipticF(d.sinInf, d.k2)) - Math.PI;
}

/** The impact parameter of light that reaches a still viewer at radius r, seen at the angle psi from the middle of the hole. */
export const impactAt = (r: number, psi: number): number => (r * Math.sin(psi)) / Math.sqrt(1 - 2 / r);

/** The angle from the middle of the hole to the edge of its shadow, for a still viewer at radius r > 3. */
export function shadowAngle(r: number): number {
  return Math.asin(Math.min(1, (B_CRIT / r) * Math.sqrt(1 - 2 / r)));
}

/**
 * How far the light arriving at the angle psi from the middle of the hole has been turned, for a still
 * viewer at radius r (> 3): the light seen there left the sky at the angle psi − bend(r, psi), measured
 * the same way, a negative angle meaning the far side of the hole. Infinite inside the shadow.
 */
export function bend(r: number, psi: number): number {
  const s = Math.sin(psi);
  if (s <= 0) return 0;
  const b = impactAt(r, psi), u = 1 / r;
  if (psi > Math.PI / 2) return sweep(b, u) - (Math.PI - psi);
  if (!(b > B_CRIT)) return Infinity;
  const d = darwin(closestApproach(b));
  const whole = 2 * d.scale * (ellipticF(1, d.k2) - ellipticF(d.sinInf, d.k2));
  const tail = d.scale * (ellipticF(d.sinAt(u), d.k2) - ellipticF(d.sinInf, d.k2));
  return whole - tail - (Math.PI - psi);
}

/**
 * The table the sky's shaders read. `bends[i]` is the bending at the angle psi where
 * psi / shadow − 1 = exp(logMin + (logMax − logMin) i / (n − 1)): even steps in the logarithm, because
 * the bending grows like a logarithm toward the shadow's edge. `images[j]` is where the main image of a
 * point of sky appears: the angle psi at which a point truly at the angle beta from the hole is seen,
 * for beta = π exp(betaLog (1 − j / (m − 1))), again even steps in the logarithm (close behind the hole
 * the image moves fastest).
 */
export interface LensTable { r: number; shadow: number; logMin: number; logMax: number; betaLog: number; bends: Float32Array; images: Float32Array }

export const LENS_N = 1024, LENS_M = 256;
/** The nearest to the shadow's edge the table goes, as a share of the shadow's angle. Closer in, the sky is repeated in rings too thin to draw. */
const EDGE = 1e-6;
/** The smallest true angle from the hole in the table of images is π e^BETA_LOG; anything nearer the line behind the hole is drawn on the ring. */
export const BETA_LOG = -16;

export function lensTable(r: number, n = LENS_N, m = LENS_M): LensTable {
  const shadow = shadowAngle(r), logMin = Math.log(EDGE), logMax = Math.log(Math.PI / shadow - 1);
  const bends = new Float32Array(n), psis = new Float64Array(n), from = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    psis[i] = Math.min(Math.PI, shadow * (1 + Math.exp(logMin + ((logMax - logMin) * i) / (n - 1))));
    const d = i === n - 1 ? 0 : bend(r, psis[i]);
    bends[i] = d;
    from[i] = psis[i] - d;
  }
  // The main image: `from` rises steadily with psi, from far below zero at the shadow's edge to π looking straight away.
  const images = new Float32Array(m);
  let k = 0;
  for (let j = 0; j < m; j++) {
    const beta = Math.PI * Math.exp(BETA_LOG * (1 - j / (m - 1)));
    while (k < n - 2 && from[k + 1] < beta) k++;
    const t = from[k + 1] > from[k] ? (beta - from[k]) / (from[k + 1] - from[k]) : 0;
    images[j] = psis[k] + (psis[k + 1] - psis[k]) * Math.min(1, Math.max(0, t));
  }
  return { r, shadow, logMin, logMax, betaLog: BETA_LOG, bends, images };
}

/** Read the table as the shader does: the bending at psi, by a straight line between two entries. */
export function bendFromTable(t: LensTable, psi: number): number {
  const x = psi / t.shadow - 1;
  if (x <= 0) return Infinity;
  const n = t.bends.length, f = Math.min(n - 1, Math.max(0, ((Math.log(x) - t.logMin) / (t.logMax - t.logMin)) * (n - 1)));
  const i = Math.min(n - 2, Math.floor(f));
  return t.bends[i] + (t.bends[i + 1] - t.bends[i]) * (f - i);
}

/** The angle at which a point of sky truly at beta from the hole has its main image, from the table. */
export function imageFromTable(t: LensTable, beta: number): number {
  const m = t.images.length, f = Math.min(m - 1, Math.max(0, (1 - Math.log(Math.max(beta, 1e-30) / Math.PI) / t.betaLog) * (m - 1)));
  const j = Math.min(m - 2, Math.floor(f));
  return t.images[j] + (t.images[j + 1] - t.images[j]) * (f - j);
}
