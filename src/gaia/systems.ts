/**
 * Stars whose orbit about an unseen companion was fitted from Gaia DR4 epoch astrometry: the known
 * systems (pipeline/gaia_pipeline/systems.py), any candidates (candidates.py), and which is open.
 */
import { create } from 'zustand';
import { readCandidates, type ScanCoverage } from './candidates';
import type { OrbitShape, ThieleInnes } from './orbit';

export const SYSTEMS_FILE = '/data/gaia/systems.json';
export const CANDIDATES_FILE = '/data/gaia/candidates.json';
export const COVERAGE_FILE = '/data/gaia/scan-coverage.json';

export interface Measured { value: number; error: number }
export interface Compared { value: number; error: number; difference: number; sigmas: number | null; flag: boolean }
export interface ComparisonRow { key: string; label: string; unit: string; fit: Measured | null; published: (Compared | null)[] }
export interface PublishedSource { label: string; cite: string; url: string; table: string; uses: string }
export type CheckStatus = 'unchecked' | 'in_review' | 'supported' | 'refuted';
export interface CrossCheck { status: CheckStatus; checks: { what: string; result: 'pass' | 'fail' | 'inconclusive'; note: string }[] }
export interface Transits { tDays: number[]; scanAngleDeg: number[]; parallaxFactor: number[]; ccds: number[]; wobbleMas: number[]; errorMas: number[]; modelMas: number[]; residualMas: number[]; residualNoOrbitMas: number[] }
export interface FitQuality {
  measurements: number; transits: number; degreesOfFreedom: number; rmsMas: number; chi2: number; orbitsCovered: number;
  extraNoiseMas?: number; chi2WithQuotedErrors?: number; chi2NoOrbit?: number; spanDays?: number; clipped?: number; leftOut?: Record<string, number>;
}
export interface WobbleSystem {
  id: string; name: string; what: string; kind: 'known' | 'candidate';
  sourceId: string; dr3SourceId?: string;
  crossmatch?: { table: string; angularDistanceMas: number; sameIdentifier: boolean };
  ra: number; dec: number; distancePc: number | null; g: number | null; bpRp: number | null;
  /** Parsecs at J2000 and parsecs per year, in the viewer's frame, like the star file; null when the distance is not known. */
  position: [number, number, number] | null; velocity: [number, number, number] | null;
  starMass: { value: number; error: number; source: string } | null;
  fit: {
    parameters: Record<string, Measured>;
    thieleInnes: ThieleInnes;
    parallaxBiasMas: number;
    /** Semi-major axis of the star's orbit about the center of mass, in astronomical units; null without a distance. */
    orbitAu: number | null;
    quality: FitQuality;
    periodScan?: { period: number[]; chi2: number[] };
    caution: string | null;
  };
  published: PublishedSource[];
  comparison: ComparisonRow[];
  /** Per-crossing measurements; without them the panel shows the orbit and the numbers but no data plots. */
  transits: Transits | null;
  /** Candidates only: a person's notes and the state of any cross-checks. */
  notes?: string;
  crossCheck?: CrossCheck;
}
export interface SystemsFile { source: string; acknowledgment: string; generatedUtc: string; epoch: string; conventions: string; flagSigma: number; failed: { name: string; problem: string }[]; systems: WobbleSystem[] }

interface WobbleState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  file: SystemsFile | null;
  error: string | null;
  /** Candidates from the optional file: empty when the file is absent or lists none. */
  candidates: WobbleSystem[];
  /** Whether a candidates file was found at all, and what was wrong with any entry left out. */
  candidatesFound: boolean;
  candidateProblems: string[];
  coverage: ScanCoverage | null;
  /** Id of the system or candidate whose wobble view is open. */
  open: string | null;
  /** Whether the candidates list and sky map are open. */
  list: boolean;
}
export const useWobble = create<WobbleState>(() => ({ status: 'idle', file: null, error: null, candidates: [], candidatesFound: false, candidateProblems: [], coverage: null, open: null, list: false }));

/** A JSON file that may not be there. The dev server answers a missing file with the app's own page, so the content is checked, not the status alone. */
async function optionalJson(url: string): Promise<unknown | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return JSON.parse(await r.text());
  } catch {
    return null;
  }
}

export async function loadSystems(): Promise<void> {
  if (useWobble.getState().status !== 'idle') return;
  useWobble.setState({ status: 'loading' });
  try {
    const r = await fetch(SYSTEMS_FILE);
    if (!r.ok) throw new Error(`${SYSTEMS_FILE}: HTTP ${r.status} (run python -m gaia_pipeline.systems in pipeline/)`);
    const file = (await r.json()) as SystemsFile;
    for (const s of file.systems) { s.kind = 'known'; s.transits ??= null; }
    useWobble.setState({ status: 'ready', file });
  } catch (e) {
    useWobble.setState({ status: 'error', error: (e as Error).message });
    return;
  }
  const [cand, cov] = await Promise.all([optionalJson(CANDIDATES_FILE), optionalJson(COVERAGE_FILE)]);
  const read = cand === null ? null : readCandidates(cand);
  const c = cov as ScanCoverage | null;
  useWobble.setState({
    candidates: read?.candidates ?? [], candidatesFound: read !== null, candidateProblems: read?.problems ?? [],
    coverage: c && Array.isArray(c.cells) && c.cellDeg > 0 ? c : null,
  });
}

/** Known systems first, then candidates. */
export function everySystem(s: Pick<WobbleState, 'file' | 'candidates'>): WobbleSystem[] {
  return [...(s.file?.systems ?? []), ...s.candidates];
}

/** The fitted orbit of a system in the shape the orbit arithmetic takes. */
export function orbitOf(s: WobbleSystem): OrbitShape {
  const p = s.fit.parameters;
  return { period: p.period.value, eccentricity: p.eccentricity.value, tPeriastron: p.t_periastron.value, ti: s.fit.thieleInnes };
}

/** Where a system is at a time, parsecs: years are from J2000 on the stars' clock. Null when its distance is not known. */
export function systemAt(s: WobbleSystem, years: number): [number, number, number] | null {
  if (!s.position) return null;
  const v = s.velocity ?? [0, 0, 0];
  return [s.position[0] + v[0] * years, s.position[1] + v[1] * years, s.position[2] + v[2] * years];
}

/**
 * The center of mass's drift in astronomical units per year, as [east, north, away from us], from
 * the fitted proper motion and parallax and the velocity along the line of sight in the file.
 * Null when the fit has no proper motion or no usable parallax.
 */
export function driftAuPerYear(s: WobbleSystem): [number, number, number] | null {
  const p = s.fit.parameters;
  if (!p.parallax || !p.pm_east || !p.pm_north) return null;
  const plx = p.parallax.value - s.fit.parallaxBiasMas;
  if (!(plx > 0.05)) return null;
  let radial = 0;
  if (s.position && s.velocity) {
    const d = Math.hypot(...s.position), v = s.velocity;
    radial = ((s.position[0] * v[0] + s.position[1] * v[1] + s.position[2] * v[2]) / d) * 206264.80624709636;
  }
  return [p.pm_east.value / plx, p.pm_north.value / plx, radial];
}

/** Scene labels of the systems: the canvas writes each one's place on the page every frame. */
export const systemLabels = new Map<string, HTMLElement>();
