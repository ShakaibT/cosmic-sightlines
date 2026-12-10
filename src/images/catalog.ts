/** The released images: manifest loading, derived geometry, exposure lists, and selection. */
import { create } from 'zustand';
import { PC_KM } from '../core/constants';
import { raDecToVec } from '../core/frames';
import { utToTt } from '../core/time';
import { DEG, type Vec3 } from '../core/vec';
import { engine } from '../engine';
import { ImageWcs, type AvmWcs, type DziInfo } from './wcs';

export interface ManifestImage {
  id: string; title: string; kind: 'image' | 'marker'; pageUrl: string; releaseDate?: string;
  preview?: { file: string; thumb?: string; width: number; height: number; sourceUrl: string };
  wcs: AvmWcs | null;
  tiles: (DziInfo & { stsciId: string; format: string; mirroredMaxLevel: number | null }) | null;
  position?: { ra: number; dec: number; source: string };
  fieldArcsec?: number;
  instrument?: string;
  /** Which telescope took it; absent means Roman. */
  telescope?: string;
  release: Partial<Record<'objectName' | 'objectDescription' | 'constellation' | 'distance' | 'dimensions' | 'exposureDates' | 'colours' | 'credit' | 'imageProcessing', string | null>> & { filters?: string[] | null; ra?: number | null; dec?: number | null };
  program: string | null;
  observation: { mjdStart: number; mjdEnd: number; exposures: number; exposureSeconds: number; filters: string[]; programExposures: number; source: string } | null;
  curated: { title?: string; summary?: string; distancePc?: number; distanceSource?: string; tier?: number; order?: number };
}

export interface Exposure { id: string; mjdStart: number; mjdEnd: number; exptime: number; filter: string; detectors: Record<string, number[]> }

export interface SkyImage {
  id: string; title: string; m: ManifestImage;
  wcs: ImageWcs | null;
  /** Unit vector to the centre of the frame (or the marker position). */
  dir: Vec3;
  /** Largest extent of the frame on the sky, radians. */
  sizeRad: number;
  /** Observation start, end and midpoint in TT days since J2000, from the archive; null if unpublished. */
  obs: { start: number; end: number; mid: number } | null;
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
  const o = m.observation;
  const obs = o ? { start: mjdUtcToTt(o.mjdStart), end: mjdUtcToTt(o.mjdEnd), mid: mjdUtcToTt((o.mjdStart + o.mjdEnd) / 2) } : null;
  return { id: m.id, title: m.curated.title ?? m.title, m, wcs, dir, sizeRad, obs, distanceKm: m.curated.distancePc ? m.curated.distancePc * PC_KM : null, color: COLORS[index % COLORS.length] };
}

interface ImageState {
  images: SkyImage[];
  selected: string | null;
  /** Exposure lists by image id, loaded on demand. */
  exposures: Record<string, Exposure[]>;
  /** Index of the exposure whose detector outlines are drawn for the selected image. */
  exposureIndex: number;
  error: string | null;
}
export const useImages = create<ImageState>(() => ({ images: [], selected: null, exposures: {}, exposureIndex: 0, error: null }));
export const imageById = (id: string | null): SkyImage | null => useImages.getState().images.find((i) => i.id === id) ?? null;

export async function loadImages(): Promise<void> {
  try {
    const r = await fetch('/data/images/images.json');
    if (!r.ok) throw new Error(`images.json: HTTP ${r.status}`);
    const manifest = (await r.json()) as { images: ManifestImage[] };
    const images = manifest.images.map(toSkyImage);
    engine.system.setTargets(images.filter((i) => i.distanceKm).map((i) => ({ id: i.id, label: i.title, dir: i.dir, distanceKm: i.distanceKm!, sizeKm: i.sizeRad * i.distanceKm! })));
    useImages.setState({ images });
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
