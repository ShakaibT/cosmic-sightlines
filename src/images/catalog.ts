/** The released images: manifest loading, derived geometry, exposure lists, and selection. */
import { create } from 'zustand';
import { PC_KM } from '../core/constants';
import { raDecToVec } from '../core/frames';
import { utToTt } from '../core/time';
import { DEG, type Vec3 } from '../core/vec';
import { engine } from '../engine';
import type { Comparison } from './compare';
import { ImageWcs, type AvmWcs, type DziInfo } from './wcs';

export interface ManifestImage {
  id: string; title: string; kind: 'image' | 'marker'; pageUrl: string; releaseDate?: string;
  preview?: { file: string; thumb?: string; width: number; height: number; sourceUrl: string };
  wcs: (AvmWcs & { approximate?: string | null }) | null;
  /** `local`: the pyramid was cut by this app from the full-resolution picture and is served from /pyramids; `original` is the source's size. */
  tiles: (DziInfo & { stsciId: string; format: string; mirroredMaxLevel: number | null; local?: boolean; rev?: string; /** Coarsest level stored; absent means level 0. */ minLevel?: number }) | null;
  original?: { width: number; height: number };
  license?: string | null;
  /** Whole-day observing dates read from a release page, for images with no archive exposure list. */
  dates?: { mjdStart: number; mjdEnd: number; source: string } | null;
  position?: { ra: number; dec: number; source: string };
  fieldArcsec?: number;
  instrument?: string;
  /** Which telescope took it; absent means Roman. */
  telescope?: Telescope;
  release: Partial<Record<'objectName' | 'objectDescription' | 'constellation' | 'distance' | 'dimensions' | 'exposureDates' | 'colors' | 'credit' | 'imageProcessing', string | null>> & { filters?: string[] | null; ra?: number | null; dec?: number | null };
  program: string | null;
  observation: { mjdStart: number; mjdEnd: number; exposures: number; exposureSeconds: number; filters: string[]; programExposures: number; source: string } | null;
  curated: { title?: string; summary?: string; distancePc?: number; distanceSource?: string; tier?: number; order?: number };
}

export type Telescope = 'Roman' | 'JWST' | 'Hubble' | 'Chandra' | 'Spitzer' | 'Euclid' | 'Rubin';
/**
 * The telescopes with pictures in the gallery. `craft` is the body the app can sit at to look from that
 * telescope, or null when it has none: Spitzer was switched off in January 2020 and its path is not in
 * the app, and Rubin stands on the ground. `light` is the kind of light the telescope's pictures here are made from.
 */
export const TELESCOPES: { key: Telescope; label: string; full: string; craft: string | null; light?: string; noCraft?: string }[] = [
  { key: 'Roman', label: 'Roman', full: 'Roman Space Telescope', craft: 'roman' },
  { key: 'JWST', label: 'Webb', full: 'James Webb Space Telescope', craft: 'jwst' },
  { key: 'Hubble', label: 'Hubble', full: 'Hubble Space Telescope', craft: 'hubble' },
  { key: 'Chandra', label: 'Chandra', full: 'Chandra X-ray Observatory', craft: 'chandra', light: 'X-ray light' },
  { key: 'Spitzer', label: 'Spitzer', full: 'Spitzer Space Telescope', craft: null, light: 'infrared light', noCraft: 'Spitzer was switched off in January 2020 and its path is not in this app, so there is no view from it.' },
  { key: 'Euclid', label: 'Euclid', full: 'Euclid space telescope', craft: 'euclid', light: 'visible and near-infrared light' },
  { key: 'Rubin', label: 'Rubin', full: 'Vera C. Rubin Observatory', craft: null, light: 'visible light', noCraft: 'Rubin stands on Cerro Pachón in Chile; “Earth” looks from a ground observatory.' },
];
export const telescopeInfo = (t: Telescope) => TELESCOPES.find((x) => x.key === t)!;

export interface Exposure { id: string; mjdStart: number; mjdEnd: number; exptime: number; filter: string; detectors: Record<string, number[]> }

export interface SkyImage {
  id: string; title: string; m: ManifestImage;
  telescope: Telescope;
  wcs: ImageWcs | null;
  /** Unit vector to the center of the frame (or the marker position). */
  dir: Vec3;
  /** Largest extent of the frame on the sky, radians. */
  sizeRad: number;
  /** Observation start, end and midpoint in TT days since J2000; null if unpublished. `exact` is false when only whole days are known. */
  obs: { start: number; end: number; mid: number; exact: boolean } | null;
  /** Distance used to place the target in 3D, km. */
  distanceKm: number | null;
  color: string;
}

const MJD_J2000 = 51544.5;
/** MJD (UTC) to TT days since J2000. */
export const mjdUtcToTt = (mjd: number): number => utToTt(mjd - MJD_J2000);
const COLORS = ['#ff8f6b', '#ffd166', '#ff6bb5', '#8fd3ff', '#9be08a', '#c79bff', '#ffffff'];

export function toSkyImage(m: ManifestImage, index = 0): SkyImage {
  const wcs = m.wcs ? new ImageWcs(m.wcs) : null;
  const dir = wcs ? wcs.center : raDecToVec(m.position!.ra * DEG, m.position!.dec * DEG);
  const sizeRad = wcs ? Math.max(...wcs.fieldSize) : ((m.fieldArcsec ?? 10) / 3600) * DEG;
  const o = m.observation ?? m.dates ?? null;
  const obs = o ? { start: mjdUtcToTt(o.mjdStart), end: mjdUtcToTt(o.mjdEnd), 
    // Dates read from a release page can list visits months apart; the middle of such a span is a day nothing was observed, so the first day stands for it.
    mid: mjdUtcToTt(!m.observation && o.mjdEnd - o.mjdStart > 2 ? o.mjdStart + 0.5 : (o.mjdStart + o.mjdEnd) / 2), exact: !!m.observation } : null;
  return { id: m.id, title: m.curated.title ?? m.title, m, telescope: m.telescope ?? 'Roman', wcs, dir, sizeRad, obs, distanceKm: m.curated.distancePc ? m.curated.distancePc * PC_KM : null, color: COLORS[index % COLORS.length] };
}

interface ImageState {
  images: SkyImage[];
  selected: string | null;
  /** Which telescope's images the gallery and the sky show; null shows all. */
  only: Telescope | null;
  /** Exposure lists by image id, loaded on demand. */
  exposures: Record<string, Exposure[]>;
  /** Index of the exposure whose detector outlines are drawn for the selected image. */
  exposureIndex: number;
  /** Two overlapping images being compared across a divider, or null. */
  compare: Comparison | null;
  error: string | null;
  /** Result of the sky-survey check (`npm run check:sky`) by image id. */
  checks: Record<string, SkyCheck>;
}
/** How an image's place and orientation on the sky were confirmed independently of its published astrometry. */
export interface SkyCheck { id: string; survey: string; match: number; bestOtherWayMatch: number; confirmed: 'survey' | 'landmark'; landmark: string | null }
export const useImages = create<ImageState>(() => ({ images: [], selected: null, only: null, exposures: {}, exposureIndex: 0, compare: null, error: null, checks: {} }));
/** Whether an image passes the telescope filter. */
export const shown = (im: SkyImage, only: Telescope | null): boolean => only === null || im.telescope === only;
export const imageById = (id: string | null): SkyImage | null => useImages.getState().images.find((i) => i.id === id) ?? null;

export async function loadImages(): Promise<void> {
  try {
    const r = await fetch('/data/images/images.json', { cache: 'no-cache' }); // always checked against the server: it must match the tiles it describes
    if (!r.ok) throw new Error(`images.json: HTTP ${r.status}`);
    const manifest = (await r.json()) as { images: ManifestImage[] };
    const images = manifest.images.map(toSkyImage);
    engine.system.setTargets(images.filter((i) => i.distanceKm).map((i) => ({ id: i.id, label: i.title, dir: i.dir, distanceKm: i.distanceKm!, sizeKm: i.sizeRad * i.distanceKm! })));
    useImages.setState({ images });
    // The independent check's results are shown on each image panel; the images work without them.
    void fetch('/data/images/sky-check.json', { cache: 'no-cache' }).then((c) => (c.ok ? c.json() : null)).then((c: { images: SkyCheck[] } | null) => {
      if (c) useImages.setState({ checks: Object.fromEntries(c.images.map((x) => [x.id, x])) });
    }).catch(() => undefined);
  } catch (e) {
    useImages.setState({ error: (e as Error).message });
  }
}

export async function loadExposures(id: string): Promise<void> {
  const st = useImages.getState();
  const im = st.images.find((i) => i.id === id);
  if (!im?.m.observation || st.exposures[id]) return;
  const r = await fetch(`/data/images/exposures/${id}.json`);
  if (!r.ok) return;
  const j = (await r.json()) as { exposures: Exposure[] };
  useImages.setState({ exposures: { ...useImages.getState().exposures, [id]: j.exposures } });
}

export interface SurveyRegion { key: string; name: string; color: string; plannedExposures: number; approxAreaSqDeg: number; cells: [number, number][] }
let surveys: Promise<{ cellDeg: number; surveys: SurveyRegion[] }> | null = null;
export const loadSurveys = () => (surveys ??= fetch('/data/sky/surveys.json').then((r) => r.json()));
