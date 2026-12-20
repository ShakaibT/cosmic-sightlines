/**
 * The simulated system: which nodes exist, and where each one is at a given instant.
 * Pure TypeScript (no rendering), so it is unit-testable.
 */
import { GM_EARTH, GM_SUN, EARTH_MOON_MASS_RATIO, MPC_KM, PC_KM, R0_PC, Z_SUN_PC, R_EARTH_EQ_KM, R_MOON_KM, R_SUN_KM } from '../core/constants';
import { expansionFactor, sunFromGalacticCenterKm } from '../core/galactic';
import { geodeticToEarthFixed, icrsToEarthFixed, ICRS_TO_ECLIPTIC, ICRS_TO_GALACTIC } from '../core/frames';
import { NodeGraph } from '../core/nodes';
import { ttToUt } from '../core/time';
import { add, apply, cross, DEG, dot, length, normalize, scale, sub, transpose, type Mat3, type Vec3 } from '../core/vec';
import type { TleTrack, TleQuality } from './tle';
import { bodyPosition, ephemerisIsReal, jupiterMoons, type BodyKey } from './bodies';
import type { HorizonsTrack } from './horizons';
import { smallBodyPosition, type SmallBodyOrbit } from './kepler';
import { holeById, holeFromSunKm, HOLES } from '../sky/blackholes';

export interface BodyInfo {
  id: string;
  parent: string | null;
  label: string;
  kind: 'star' | 'planet' | 'moon' | 'dwarf' | 'comet' | 'asteroid' | 'probe' | 'spacecraft' | 'site' | 'point' | 'galactic';
  radiusKm?: number;
  color: string;
  /** Tiers (1-6) in which the marker and label are shown. */
  tiers: [number, number];
  /** File in public/textures, if the body is drawn textured. */
  texture?: string;
  /** Where a position that is not from the planetary theory comes from: a JPL Horizons table, an orbit element set, the astronomy library's theory of Jupiter's moons, or (comets and asteroids) orbital elements moved along a two-body orbit. */
  source?: 'horizons' | 'tle' | 'jupiterMoons' | 'elements';
  /** Spacecraft: longest dimension in km, for the schematic model and the closest zoom. */
  sizeKm?: number;
  /** Ground site: geodetic latitude and longitude in degrees (east positive), height in km. */
  geodetic?: [number, number, number];
}

/**
 * Radii in km. Sun, Earth, Jupiter: IAU 2015 Resolution B3. Moon: JPL Horizons. Other planets:
 * NASA NSSDC Planetary Fact Sheet (equatorial diameter / 2). Only Earth is drawn flattened.
 */
export const BODIES: BodyInfo[] = [
  { id: 'galcenter', parent: null, label: 'Galactic center', kind: 'galactic', color: '#ffcf8a', tiers: [5, 6] },
  { id: 'ssb', parent: 'galcenter', label: 'Solar system', kind: 'point', color: '#ffe9a8', tiers: [4, 5] },
  { id: 'sun', parent: 'ssb', label: 'Sun', kind: 'star', radiusKm: R_SUN_KM, color: '#ffe9a8', tiers: [1, 3], texture: 'sun.jpg' },
  { id: 'mercury', parent: 'ssb', label: 'Mercury', kind: 'planet', radiusKm: 2439.5, color: '#a9a39b', tiers: [3, 3], texture: 'mercury.jpg' },
  { id: 'venus', parent: 'ssb', label: 'Venus', kind: 'planet', radiusKm: 6052, color: '#e6d3a3', tiers: [3, 3], texture: 'venus.jpg' },
  { id: 'earth', parent: 'ssb', label: 'Earth', kind: 'planet', radiusKm: R_EARTH_EQ_KM, color: '#6fa8ff', tiers: [2, 3] },
  { id: 'mars', parent: 'ssb', label: 'Mars', kind: 'planet', radiusKm: 3396, color: '#e0764f', tiers: [3, 3], texture: 'mars.jpg' },
  { id: 'jupiter', parent: 'ssb', label: 'Jupiter', kind: 'planet', radiusKm: 71_492, color: '#d9b48f', tiers: [3, 3], texture: 'jupiter.jpg' },
  { id: 'saturn', parent: 'ssb', label: 'Saturn', kind: 'planet', radiusKm: 60_268, color: '#e3cf9c', tiers: [3, 3], texture: 'saturn.jpg' },
  { id: 'uranus', parent: 'ssb', label: 'Uranus', kind: 'planet', radiusKm: 25_559, color: '#a8e0e6', tiers: [3, 3], texture: 'uranus.jpg' },
  { id: 'neptune', parent: 'ssb', label: 'Neptune', kind: 'planet', radiusKm: 24_764, color: '#6f8cff', tiers: [3, 3], texture: 'neptune.jpg' },
  { id: 'moon', parent: 'earth', label: 'Moon', kind: 'moon', radiusKm: R_MOON_KM, color: '#c9c9c9', tiers: [1, 2], texture: 'moon.jpg' },
  { id: 'sel2', parent: 'earth', label: 'Sun–Earth L2', kind: 'point', color: '#8f9bb3', tiers: [2, 2] },
  { id: 'roman', parent: 'earth', label: 'Roman', kind: 'spacecraft', color: '#ff5fa2', tiers: [1, 3], source: 'horizons', sizeKm: 0.0127 },
  { id: 'jwst', parent: 'earth', label: 'JWST', kind: 'spacecraft', color: '#ffb347', tiers: [2, 2], source: 'horizons', sizeKm: 0.0212 },
  { id: 'euclid', parent: 'earth', label: 'Euclid', kind: 'spacecraft', color: '#5fd0ff', tiers: [2, 2], source: 'horizons', sizeKm: 0.0047 },
  { id: 'tess', parent: 'earth', label: 'TESS', kind: 'spacecraft', color: '#9be08a', tiers: [1, 2], source: 'horizons', sizeKm: 0.0039 },
  { id: 'chandra', parent: 'earth', label: 'Chandra', kind: 'spacecraft', color: '#c79bff', tiers: [1, 2], source: 'horizons', sizeKm: 0.0138 },
  { id: 'hubble', parent: 'earth', label: 'Hubble', kind: 'spacecraft', color: '#7df0d0', tiers: [1, 1], source: 'tle', sizeKm: 0.0132 },
  { id: 'iss', parent: 'earth', label: 'ISS', kind: 'spacecraft', color: '#f2f2f2', tiers: [1, 1], source: 'tle', sizeKm: 0.109 },
  { id: 'gaia', parent: 'sun', label: 'Gaia', kind: 'spacecraft', color: '#ffe36e', tiers: [3, 3], source: 'horizons', sizeKm: 0.010 },
  // Moons, dwarf planets and deep-space probes. A probe's size is the longest side of its NASA model. Radii are the mean radii on each body's JPL Horizons data sheet (read 2026-12-10);
  // Eris, Makemake and Haumea have none there and are drawn as dots only.
  { id: 'io', parent: 'jupiter', label: 'Io', kind: 'moon', radiusKm: 1821.49, color: '#e8d27a', tiers: [3, 3], source: 'jupiterMoons', texture: 'io.jpg' },
  { id: 'europa', parent: 'jupiter', label: 'Europa', kind: 'moon', radiusKm: 1560.8, color: '#d9c9b0', tiers: [3, 3], source: 'jupiterMoons', texture: 'europa.jpg' },
  { id: 'ganymede', parent: 'jupiter', label: 'Ganymede', kind: 'moon', radiusKm: 2631.2, color: '#a89f94', tiers: [3, 3], source: 'jupiterMoons', texture: 'ganymede.jpg' },
  { id: 'callisto', parent: 'jupiter', label: 'Callisto', kind: 'moon', radiusKm: 2410.3, color: '#7d7468', tiers: [3, 3], source: 'jupiterMoons', texture: 'callisto.jpg' },
  { id: 'titan', parent: 'saturn', label: 'Titan', kind: 'moon', radiusKm: 2575.5, color: '#e0a94f', tiers: [3, 3], source: 'horizons', texture: 'titan.jpg' },
  { id: 'iapetus', parent: 'saturn', label: 'Iapetus', kind: 'moon', radiusKm: 734.5, color: '#b5ada0', tiers: [3, 3], source: 'horizons', texture: 'iapetus.jpg' },
  { id: 'triton', parent: 'neptune', label: 'Triton', kind: 'moon', radiusKm: 1352.6, color: '#d8c8c0', tiers: [3, 3], source: 'horizons', texture: 'triton.jpg' },
  // The center of mass of Pluto and Charon: a hidden node that carries both round the Sun.
  { id: 'plutobary', parent: 'sun', label: 'Pluto system', kind: 'point', color: '#d9b99b', tiers: [9, 9], source: 'horizons' },
  { id: 'pluto', parent: 'plutobary', label: 'Pluto', kind: 'dwarf', radiusKm: 1188.3, color: '#d9b99b', tiers: [3, 3], source: 'horizons', texture: 'pluto.jpg' },
  { id: 'charon', parent: 'pluto', label: 'Charon', kind: 'moon', radiusKm: 606, color: '#a8a39e', tiers: [3, 3], source: 'horizons', texture: 'charon.jpg' },
  { id: 'ceres', parent: 'sun', label: 'Ceres', kind: 'dwarf', radiusKm: 469.7, color: '#9c9a94', tiers: [3, 3], source: 'horizons', texture: 'ceres.jpg' },
  { id: 'eris', parent: 'sun', label: 'Eris', kind: 'dwarf', color: '#e6e6e6', tiers: [3, 3], source: 'horizons' },
  { id: 'makemake', parent: 'sun', label: 'Makemake', kind: 'dwarf', color: '#d6a38a', tiers: [3, 3], source: 'horizons' },
  { id: 'haumea', parent: 'sun', label: 'Haumea', kind: 'dwarf', color: '#e0e0e0', tiers: [3, 3], source: 'horizons' },
  { id: 'voyager1', parent: 'sun', label: 'Voyager 1', kind: 'probe', color: '#ffd166', tiers: [3, 4], source: 'horizons', sizeKm: 0.0169 },
  { id: 'voyager2', parent: 'sun', label: 'Voyager 2', kind: 'probe', color: '#ffd166', tiers: [3, 4], source: 'horizons', sizeKm: 0.0169 },
  { id: 'newhorizons', parent: 'sun', label: 'New Horizons', kind: 'probe', color: '#ffd166', tiers: [3, 4], source: 'horizons', sizeKm: 0.003 },
  { id: 'pioneer10', parent: 'sun', label: 'Pioneer 10', kind: 'probe', color: '#ffd166', tiers: [3, 4], source: 'horizons', sizeKm: 0.0082 },
  { id: 'pioneer11', parent: 'sun', label: 'Pioneer 11', kind: 'probe', color: '#ffd166', tiers: [3, 4], source: 'horizons', sizeKm: 0.0082 },
  // Comets and asteroids, moved along two-body orbits from JPL Horizons elements (see ephem/kepler.ts). Drawn as points: no shapes or tails.
  { id: 'halley', parent: 'sun', label: 'Halley’s Comet', kind: 'comet', color: '#9fe3ff', tiers: [3, 3], source: 'elements' },
  { id: 'encke', parent: 'sun', label: 'Comet Encke', kind: 'comet', color: '#9fe3ff', tiers: [3, 3], source: 'elements' },
  { id: 'chury', parent: 'sun', label: 'Comet 67P', kind: 'comet', color: '#9fe3ff', tiers: [3, 3], source: 'elements' },
  { id: 'halebopp', parent: 'sun', label: 'Comet Hale–Bopp', kind: 'comet', color: '#9fe3ff', tiers: [3, 3], source: 'elements' },
  { id: 'neowise', parent: 'sun', label: 'Comet NEOWISE', kind: 'comet', color: '#9fe3ff', tiers: [3, 3], source: 'elements' },
  { id: 'oumuamua', parent: 'sun', label: '1I/ʻOumuamua', kind: 'comet', color: '#ff9de1', tiers: [3, 3], source: 'elements' },
  { id: 'borisov', parent: 'sun', label: '2I/Borisov', kind: 'comet', color: '#ff9de1', tiers: [3, 3], source: 'elements' },
  { id: 'atlas3i', parent: 'sun', label: '3I/ATLAS', kind: 'comet', color: '#ff9de1', tiers: [3, 3], source: 'elements' },
  { id: 'vesta', parent: 'sun', label: 'Vesta', kind: 'asteroid', color: '#c2b8a3', tiers: [3, 3], source: 'elements' },
  { id: 'pallas', parent: 'sun', label: 'Pallas', kind: 'asteroid', color: '#c2b8a3', tiers: [3, 3], source: 'elements' },
  { id: 'psyche', parent: 'sun', label: 'Psyche', kind: 'asteroid', color: '#c2b8a3', tiers: [3, 3], source: 'elements' },
  { id: 'eros', parent: 'sun', label: 'Eros', kind: 'asteroid', color: '#c2b8a3', tiers: [3, 3], source: 'elements' },
  { id: 'bennu', parent: 'sun', label: 'Bennu', kind: 'asteroid', color: '#c2b8a3', tiers: [3, 3], source: 'elements' },
  { id: 'ryugu', parent: 'sun', label: 'Ryugu', kind: 'asteroid', color: '#c2b8a3', tiers: [3, 3], source: 'elements' },
  { id: 'apophis', parent: 'sun', label: 'Apophis', kind: 'asteroid', color: '#c2b8a3', tiers: [3, 3], source: 'elements' },
  // Ground observatories: coordinates and sources in PLAN.md section 4.5.
  { id: 'rubin', parent: 'earth', label: 'Rubin', kind: 'site', color: '#ff9d6e', tiers: [1, 1], geodetic: [-30.244633, -70.749417, 2.647] },
  { id: 'keck', parent: 'earth', label: 'Keck', kind: 'site', color: '#ff9d6e', tiers: [1, 1], geodetic: [19.825947, -155.474719, 4.16] },
  { id: 'vlt', parent: 'earth', label: 'VLT', kind: 'site', color: '#ff9d6e', tiers: [1, 1], geodetic: [-24.627622, -70.405075, 2.635] },
  { id: 'alma', parent: 'earth', label: 'ALMA', kind: 'site', color: '#ff9d6e', tiers: [1, 1], geodetic: [-23.022894, -67.754928, 5.059] },
];
export const TELESCOPES = BODIES.filter((b) => b.kind === 'spacecraft' || b.kind === 'site');
const SITES = BODIES.filter((b) => b.kind === 'site').map((b) => ({ id: b.id, fixed: geodeticToEarthFixed(b.geodetic![0] * DEG, b.geodetic![1] * DEG, b.geodetic![2]) }));
const CRAFT = BODIES.filter((b) => b.kind === 'spacecraft');
/** Moons, dwarf planets and probes placed from a Horizons table, and the keys of those tables. */
export const TABLED = BODIES.filter((b) => b.kind !== 'spacecraft' && b.source === 'horizons');
export const TABLED_KEYS = TABLED.map((b) => b.id);
const JUPITER_MOONS = ['io', 'europa', 'ganymede', 'callisto'] as const;
/** Comets and asteroids, placed from orbital elements. */
export const SMALL_BODIES = BODIES.filter((b) => b.source === 'elements');
/**
 * Time for one trip round the parent, in days, for the moons whose orbits are drawn. Jupiter's moons, Titan,
 * Iapetus, Triton and Charon: the revolution periods on their JPL Horizons data sheets (read 2026-12-10).
 */
export const MOON_PERIOD_DAYS: Record<string, number> = { io: 1.769138, europa: 3.551181, ganymede: 7.154553, callisto: 16.689018, titan: 15.945421, iapetus: 79.33, triton: 5.876854, charon: 6.3872 };

/** Saturn's main rings, km from the planet's center. NASA NSSDC Saturnian Rings Fact Sheet. */
export const SATURN_RINGS = { cInner: 74_658, bInner: 91_975, bOuter: 117_507, aInner: 122_340, aOuter: 136_780 };
/**
 * Radial extent assumed for the Solar System Scope ring texture. APPROXIMATE: the texture carries no
 * scale, so it is fitted so that its dense B-ring edge and outer A-ring edge land on the radii above.
 */
export const SATURN_RING_TEXTURE_KM = { inner: 69_300, outer: 141_000 };

export const BODY_BY_ID = new Map(BODIES.map((b) => [b.id, b]));
const PLANET_KEYS: BodyKey[] = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];

const GAL_TO_ICRS = transpose(ICRS_TO_GALACTIC);
/** Sun relative to the Galactic center at J2000 (km, ICRS axes). It moves: see core/galactic.ts. */
export const SUN_FROM_GALCENTER_KM: Vec3 = apply(GAL_TO_ICRS, [-R0_PC * PC_KM, 0, Z_SUN_PC * PC_KM]);

/**
 * The seven layers of motion. Each can be frozen on its own, which is done by evaluating that
 * layer at the moment it was frozen instead of at the simulation time.
 */
export type MotionKey = 'rotation' | 'orbiters' | 'halo' | 'helio' | 'precession' | 'stars' | 'galactic' | 'expansion';
export type MotionClock = (motion: MotionKey) => number;
const CRAFT_MOTION: Record<string, MotionKey> = { roman: 'halo', jwst: 'halo', euclid: 'halo', gaia: 'helio' };

/** Something Roman imaged, placed in 3D at its literature distance. */
export interface Target { id: string; label: string; dir: Vec3; distanceKm: number; sizeKm: number }
/** Beyond this distance a target is carried by the cosmic expansion (it is not bound to the Local Group). */
const EXPANDING_BEYOND_KM = 3 * MPC_KM;

/**
 * Distance of the collinear L2 point beyond the secondary, as a fraction of the primary-secondary
 * separation, from the circular restricted three-body problem.
 */
export function l2Fraction(mu: number): number {
  let g = Math.cbrt(mu / 3);
  for (let i = 0; i < 50; i++) {
    const f = (1 - mu) / (1 + g) ** 2 + mu / g ** 2 - (1 - mu + g);
    const df = (-2 * (1 - mu)) / (1 + g) ** 3 - (2 * mu) / g ** 3 - 1;
    const step = f / df;
    g -= step;
    if (Math.abs(step) < 1e-15) break;
  }
  return g;
}
const GM_EARTH_MOON = GM_EARTH * (1 + 1 / EARTH_MOON_MASS_RATIO);
export const SUN_EARTH_L2_FRACTION = l2Fraction(GM_EARTH_MOON / (GM_SUN + GM_EARTH_MOON));

const ECLIPTIC_POLE: Vec3 = apply(transpose(ICRS_TO_ECLIPTIC), [0, 0, 1]);
/**
 * Axes of the frame that rotates with the Sun-Earth line, as columns of a rotation to ICRS:
 * x from the Sun through Earth (toward L2), z the ecliptic pole of J2000, y completing the set
 * (roughly Earth's direction of travel). APPROXIMATION: Earth's orbit plane is taken as the J2000
 * ecliptic, which it leaves by under a degree over thousands of years.
 */
export function sunEarthFrame(ttDays: number): Mat3 {
  const r = sub(bodyPosition('earth', ttDays).pos, bodyPosition('sun', ttDays).pos);
  const z = ECLIPTIC_POLE;
  const x = normalize(sub(r, scale(z, dot(r, z))));
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

export interface SystemStatus {
  /** Sun, Moon and planets come from the published ephemeris (false: schematic circular motion). */
  ephemerisReal: boolean;
  /** Roman's position comes from the Horizons trajectory (false: outside the fetched span, hidden). */
  romanAvailable: boolean;
  /** Per spacecraft: has a position at this instant. */
  available: Record<string, boolean>;
  /** Per element-set satellite: how far the element set is being stretched (see ephem/tle.ts). */
  tleQuality: Record<string, TleQuality | null>;
  /** Changes whenever `available` or `tleQuality` change; cheap to compare each frame. */
  key: string;
}

export class SolarSystem {
  readonly graph = new NodeGraph(BODIES);
  /** Horizons trajectories by spacecraft id, added as they load. */
  readonly tracks: Record<string, HorizonsTrack> = {};
  /** Orbital elements of comets and asteroids by id, once loaded. */
  readonly orbits: Record<string, SmallBodyOrbit> = {};
  /** SGP4 element sets by spacecraft id. */
  readonly tles: Record<string, TleTrack> = {};
  status: SystemStatus = { ephemerisReal: true, romanAvailable: false, available: {}, tleQuality: {}, key: '' };

  /** The black holes that can be visited, each fixed relative to the Galactic center at its measured direction and distance from the Sun. */
  private readonly holes = HOLES.map((h) => ({ id: h.id, base: add(SUN_FROM_GALCENTER_KM, holeFromSunKm(h)), expands: h.expands }));

  constructor() {
    this.graph.set('ssb', SUN_FROM_GALCENTER_KM);
    for (const h of this.holes) { this.graph.add({ id: h.id, parent: 'galcenter' }); this.graph.set(h.id, h.base); }
    this.update(0);
  }

  readonly targets = new Map<string, Target & { base: Vec3; expands: boolean }>();
  /** Factor by which distances to unbound galaxies differ from today's (1 at the present). */
  expansion = 1;
  /** Register image targets as nodes (`target:<id>`), fixed relative to the Galactic center at their present position. */
  setTargets(list: Target[]): void {
    for (const t of list) {
      const node = `target:${t.id}`;
      const base = add(SUN_FROM_GALCENTER_KM, scale(t.dir, t.distanceKm));
      this.graph.add({ id: node, parent: 'galcenter' });
      this.graph.set(node, base);
      this.targets.set(node, { ...t, base, expands: t.distanceKm > EXPANDING_BEYOND_KM });
    }
  }
  /** The name of the star whose planetary system is open (node `exo`, see src/sky/visit.ts). */
  exoLabel = 'another star';
  labelOf(id: string): string {
    if (id === 'eye') return 'your viewpoint';
    if (id === 'observer') return 'your place on Earth';
    if (id === 'exo') return this.exoLabel;
    if (id === 'lineup') return 'Size line-up';
    const hole = holeById(id);
    if (hole) return hole.label;
    return BODY_BY_ID.get(id)?.label ?? this.targets.get(id)?.label ?? id;
  }

  get roman(): HorizonsTrack | null {
    return this.tracks.roman ?? null;
  }
  set roman(track: HorizonsTrack | null) {
    if (track) this.tracks.roman = track;
    else delete this.tracks.roman;
  }

  /** A spacecraft's position relative to its parent node (km, ICRS axes), or null if unknown then. */
  craftPosition(id: string, ttDays: number): Vec3 | null {
    return this.tracks[id]?.positionAt(ttDays) ?? this.tles[id]?.positionAt(ttDays) ?? null;
  }

  /** @param at the time each layer of motion is evaluated at; defaults to `ttDays` for all of them. */
  update(ttDays: number, at: MotionClock = () => ttDays): void {
    const g = this.graph;
    g.set('ssb', sunFromGalacticCenterKm(at('galactic')));
    this.expansion = expansionFactor(at('expansion'));
    for (const t of this.targets.values()) if (t.expands) g.set(`target:${t.id}`, scale(t.base, this.expansion));
    for (const h of this.holes) if (h.expands) g.set(h.id, scale(h.base, this.expansion));
    for (const key of PLANET_KEYS) g.set(key, bodyPosition(key, at('helio')).pos);
    g.set('moon', bodyPosition('moon', at('orbiters')).pos);

    // L2 on the Sun-to-Earth line. Approximation: circular three-body value scaled by the
    // instantaneous Sun-Earth distance, measured from Earth rather than the Earth-Moon barycenter.
    const sunToEarth = sub(g.local('earth'), g.local('sun'));
    g.set('sel2', scale(sunToEarth, SUN_EARTH_L2_FRACTION));

    const available: Record<string, boolean> = {};
    const tleQuality: Record<string, TleQuality | null> = {};
    let key = '';
    for (const c of CRAFT) {
      const t = at(CRAFT_MOTION[c.id] ?? 'orbiters');
      const pos = this.craftPosition(c.id, t);
      if (pos) g.set(c.id, pos);
      available[c.id] = pos !== null;
      if (this.tles[c.id]) tleQuality[c.id] = pos ? this.tles[c.id].quality(t) : null;
      key += pos ? (tleQuality[c.id] === 'frozen' ? 'f' : '1') : '0';
    }
    // Jupiter's four large moons from the library's theory; the other moons, dwarf planets and probes from their tables.
    const moons = jupiterMoons(at('helio'));
    for (const id of JUPITER_MOONS) g.set(id, moons[id]);
    for (const b of TABLED) {
      let pos = this.tracks[b.id]?.positionAt(at('helio')) ?? null;
      // Outside the years its own swing is tabled for, Pluto is put at the center of mass (up to about 2,100 km off).
      if (!pos && b.id === 'pluto' && available.plutobary) pos = [0, 0, 0];
      if (pos) g.set(b.id, pos);
      available[b.id] = pos !== null;
      key += pos ? '1' : '0';
    }
    for (const b of SMALL_BODIES) {
      const orbit = this.orbits[b.id];
      if (orbit) g.set(b.id, smallBodyPosition(orbit, at('helio')));
      available[b.id] = !!orbit;
      key += orbit ? '1' : '0';
    }
    // A moon is only as available as the body it circles.
    if (!available.pluto) available.charon = false;
    // The center of mass is never offered as a place to go.
    available.plutobary = false;
    // Ground sites ride on the rotating Earth.
    const toIcrs = transpose(icrsToEarthFixed(at('precession'), ttToUt(at('rotation'))).matrix);
    for (const site of SITES) g.set(site.id, apply(toIcrs, site.fixed));

    const real = ephemerisIsReal(at('helio'));
    this.status = { ephemerisReal: real, romanAvailable: available.roman, available, tleQuality, key: key + (real ? 'r' : 's') };
  }

  /** A moon's position relative to the body it circles at any time (km, ICRS axes), for drawing its orbit; null if unknown then. */
  moonPosition(id: string, ttDays: number): Vec3 | null {
    if ((JUPITER_MOONS as readonly string[]).includes(id)) return jupiterMoons(ttDays)[id as (typeof JUPITER_MOONS)[number]];
    return this.tracks[id]?.positionAt(ttDays) ?? null;
  }

  distance(a: string, b: string): number {
    return length(this.graph.relative(a, b));
  }
}

