import { UI2 } from '../ui2';
import { chooseQuality, savedQuality, thisDevice, type Quality } from '../quality';
import type { MotionKey } from '../ephem/system';
import { create } from 'zustand';
import { RATES } from '../core/time';
import { TIERS } from '../core/scale';
import type { HorizonsMeta } from '../ephem/horizons';
import type { SurveyId } from '../sky/surveys';

export const LAYERS = {
  stars: 'Stars',
  starNames: 'Star names',
  milkyWay: 'Milky Way panorama',
  survey: 'Survey sky (other wavelengths, zoom detail)',
  constellations: 'Constellation lines',
  constellationNames: 'Constellation names',
  grid: 'RA/Dec grid',
  equator: 'Celestial equator',
  ecliptic: 'Ecliptic',
  galactic: 'Galactic plane',
  orbits: 'Orbit lines',
  eclipticPlane: 'Ecliptic plane grid',
  atmosphere: 'Earth atmosphere',
  clouds: 'Earth clouds',
  earthGrid: 'Earth lat/long grid',
  labels: 'Body labels',
  trails: 'Spacecraft orbits',
  haloFrame: 'L2 orbits in rotating frame',
  models: 'Spacecraft models',
  forRoman: 'Roman field of regard',
  forJwst: 'JWST field of regard',
  hubbleSky: 'Sky blocked by Earth (Hubble)',
  galaxyModel: 'Milky Way model',
  sunOrbit: 'Sun’s path round the Galaxy',
  localGroup: 'Local Group galaxies',
  galaxyMap: 'Galaxy map (2MRS)',
  horizon: 'Edge of the observable universe',
  targets3d: 'Roman targets at their distances',
  images: 'Telescope images on the sky',
  footprints: 'Image outlines',
  detectors: 'Detector outlines on the selected image',
  compare: 'Camera fields of view, with the Moon',
  lineOfSight: 'Line of sight from Roman',
  lightTime: 'Light-travel times (how old the light is)',
  smallBodies: 'Comets and asteroids',
  planetHosts: 'Stars known to have planets',
  earthDetail: 'Earth close-up imagery',
  gaiaStars: 'Gaia DR4 stars within 100 parsecs',
} as const;
export type LayerKey = keyof typeof LAYERS;
/** Guide lines, grids, zones and annotations that clear view switches off (and puts back afterward). */
export const CLEAR_VIEW_OFF: LayerKey[] = ['equator', 'ecliptic', 'galactic', 'grid', 'earthGrid', 'eclipticPlane', 'orbits', 'trails', 'haloFrame', 'constellations', 'constellationNames', 'starNames', 'forRoman', 'forJwst', 'hubbleSky', 'footprints', 'detectors', 'compare', 'lineOfSight', 'sunOrbit', 'lightTime', 'planetHosts'];

/** Parts of the interface that clear view hides unless the visitor chooses to keep them. */
export const CLEAR_PARTS = { timeline: 'Timeline and clock', scalehud: 'Scale bar', gallery: 'Image strip', readout: 'Details panel' } as const;
export type ClearPart = keyof typeof CLEAR_PARTS;
/** Layers the visitor can choose to keep or drop in clear view. Body labels are kept unless they say otherwise. */
export const CLEAR_VIEW_CHOICES: LayerKey[] = [...CLEAR_VIEW_OFF, 'labels'];
const CLEAR_KEEP_DEFAULT: Record<string, boolean> = { labels: true };
const CLEAR_KEEP_KEY = 'cosmic-sightlines:clear-keep', LEFT_KEY = 'cosmic-sightlines:left-open';
function stored<T>(key: string, fallback: T): T {
  try { const v = window.localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
}
function store(key: string, value: unknown): void {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* private browsing: the choice lasts for this visit only */ }
}
/**
 * The layers a tour step is shown with: every guide line, zone and annotation off, so the scene is clean,
 * then only what the step asks for. Body labels stay on so things can be told apart.
 */
export function tourLayers(layers: Record<LayerKey, boolean>, show: readonly LayerKey[]): Record<LayerKey, boolean> {
  const out = { ...layers };
  for (const k of CLEAR_VIEW_OFF) out[k] = false;
  // Also the lines out to Roman's targets and the comets and asteroids, which crowd a scene that is about something else.
  out.targets3d = false;
  out.smallBodies = false;
  out.labels = true;
  for (const k of show) out[k] = true;
  return out;
}

/** The layers as clear view shows them: every choice the visitor has not kept is switched off. */
export function clearViewLayers(layers: Record<LayerKey, boolean>, keep: Record<string, boolean>): Record<LayerKey, boolean> {
  const out = { ...layers };
  for (const k of CLEAR_VIEW_CHOICES) if (!keep[k]) out[k] = false;
  return out;
}

export interface AppState {
  layers: Record<LayerKey, boolean>;
  toggleLayer: (k: LayerKey) => void;
  /** Telescopes switched off by the user (by id). */
  hidden: Record<string, boolean>;
  toggleTelescope: (id: string) => void;
  /** Per spacecraft: has a position at the current instant. */
  available: Record<string, boolean>;
  tleQuality: Record<string, 'nominal' | 'frozen' | null>;
  statusKey: string;
  /** Bumped whenever a trajectory or element set finishes loading. */
  dataVersion: number;
  tleFetchedUtc: string | null;
  /** When the comet and asteroid orbits were fetched from JPL Horizons. */
  smallBodiesFetchedUtc: string | null;
  viewMode: 'orbit' | 'look';
  /** Rendering quality: pixel density, bloom and anti-aliasing. */
  quality: Quality;
  /** The visitor picked the quality themselves, so it is not lowered when drawing is slow. */
  qualityChosen: boolean;
  /** Active guided tour and the step it is on. */
  tour: { id: string; step: number } | null;
  /** What a tour puts back when it ends: the layers, survey and clock setting from before it began. */
  tourSaved: { layers: Record<LayerKey, boolean>; survey: SurveyId; autoRate: boolean; rateIndex: number } | null;
  /** While a tour step is about particular spacecraft, the only ones whose paths are drawn; null for all. */
  trailOnly: string[] | null;
  /** Kiosk mode: whether a visitor has paused the tours, the seconds the step on screen stays up, and when it went up. */
  kiosk: { paused: boolean; dwell: number; since: number } | null;
  aboutOpen: boolean;
  /** Night-sky mode: whether the camera is standing on the ground, the place it stands at, and whether the place chooser is open. */
  night: boolean;
  nightPlace: { name: string; lat: number; lon: number } | null;
  nightOpen: boolean;
  /** Step of the first-visit welcome (0 is its title screen), or null when it is not running. */
  welcome: number | null;
  /** Clear view: panels hidden and guide lines off, leaving only the simulation. */
  clearView: boolean;
  savedLayers: Record<LayerKey, boolean> | null;
  setClearView: (on: boolean) => void;
  /** What clear view keeps on screen: layer keys and interface parts. Remembered on this device. */
  clearKeep: Record<string, boolean>;
  setClearKeep: (k: LayerKey | ClearPart, on: boolean) => void;
  /** Image shown in the full-screen deep-zoom viewer. */
  viewer: string | null;
  /** A search result marked on the sky. */
  pin: { label: string; dir: [number, number, number] } | null;
  /** Side panels shown (they start hidden in a narrow window). */
  leftOpen: boolean;
  rightOpen: boolean;
  /** Layers of motion that are frozen, with the instant (TT days) each was frozen at. */
  frozen: Partial<Record<MotionKey, number>>;
  toggleMotion: (k: MotionKey, ttDays: number) => void;
  skyMapOpen: boolean;
  playing: boolean;
  direction: 1 | -1;
  rateIndex: number;
  /** When on, the clock rate follows the active scale tier. */
  autoRate: boolean;
  /** Which all-sky survey supplies the detailed background. */
  survey: SurveyId;
  tier: number;
  /** Stop in the zoom menu the camera is at now (1-based index into ZOOM_LEVELS). */
  level: number;
  focus: string;
  ephemerisReal: boolean;
  romanAvailable: boolean;
  rotationClamped: boolean;
  romanMeta: HorizonsMeta | null;
  loadError: string | null;
  set: (patch: Partial<AppState>) => void;
  setRateIndex: (i: number, manual?: boolean) => void;
  setTier: (tier: number) => void;
  /** Show the sky at another wavelength; switches the survey layer on if it was off. */
  setSurvey: (id: SurveyId) => void;
}

export const nearestRateIndex = (rate: number): number => {
  let best = 0;
  for (let i = 0; i < RATES.length; i++)
    if (Math.abs(Math.log(RATES[i].rate / rate)) < Math.abs(Math.log(RATES[best].rate / rate))) best = i;
  return best;
};

export const useApp = create<AppState>((set, get) => ({
  layers: {
    stars: true, starNames: false, milkyWay: true, survey: true, constellations: false, constellationNames: false, grid: false,
    equator: true, ecliptic: true, galactic: true, orbits: true, eclipticPlane: false, atmosphere: true, clouds: true,
    earthGrid: false, labels: true, trails: true, haloFrame: true, models: true, forRoman: false, forJwst: false, hubbleSky: false,
    galaxyModel: true, sunOrbit: true, localGroup: true, galaxyMap: true, horizon: true, targets3d: true,
    images: true, footprints: true, detectors: false, compare: false, lineOfSight: true, lightTime: true, smallBodies: true, planetHosts: true, earthDetail: true, gaiaStars: false,
  },
  toggleLayer: (k) => set({ layers: { ...get().layers, [k]: !get().layers[k] } }),
  hidden: {},
  toggleTelescope: (id) => set({ hidden: { ...get().hidden, [id]: !get().hidden[id] } }),
  available: {},
  tleQuality: {},
  statusKey: '',
  dataVersion: 0,
  tleFetchedUtc: null,
  smallBodiesFetchedUtc: null,
  viewMode: 'orbit',
  quality: typeof window === 'undefined' ? 'high' : (savedQuality() ?? chooseQuality(thisDevice())),
  qualityChosen: typeof window !== 'undefined' && savedQuality() !== null,
  tour: null,
  kiosk: null,
  trailOnly: null,
  tourSaved: null,
  aboutOpen: false,
  night: false,
  nightPlace: null,
  nightOpen: false,
  welcome: null,
  clearView: false,
  savedLayers: null,
  setClearView: (on) => {
    const s = get();
    if (on === s.clearView) return;
    if (on) set({ clearView: true, savedLayers: s.layers, layers: clearViewLayers(s.layers, s.clearKeep) });
    else set({ clearView: false, layers: s.savedLayers ?? s.layers, savedLayers: null });
  },
  clearKeep: typeof window === 'undefined' ? CLEAR_KEEP_DEFAULT : { ...CLEAR_KEEP_DEFAULT, ...stored<Record<string, boolean>>(CLEAR_KEEP_KEY, {}) },
  setClearKeep: (k, on) => {
    const s = get(), clearKeep = { ...s.clearKeep, [k]: on };
    store(CLEAR_KEEP_KEY, clearKeep);
    // Changed while in clear view: the view follows at once.
    set(s.clearView && s.savedLayers ? { clearKeep, layers: clearViewLayers(s.savedLayers, clearKeep) } : { clearKeep });
  },
  viewer: null,
  pin: null,
  // On a wide screen the left menu stays as the visitor left it last time.
  leftOpen: typeof window === 'undefined' || (!UI2 && window.innerWidth >= 1150 && stored(LEFT_KEY, true)),
  rightOpen: typeof window === 'undefined' || (!UI2 && window.innerWidth >= 1150),
  frozen: {},
  toggleMotion: (k, ttDays) => {
    const frozen = { ...get().frozen };
    if (k in frozen) delete frozen[k];
    else frozen[k] = ttDays;
    set({ frozen });
  },
  skyMapOpen: false,
  playing: true,
  direction: 1,
  rateIndex: nearestRateIndex(TIERS[0].rate),
  autoRate: true,
  survey: 'dss',
  tier: 1,
  level: 1,
  focus: 'earth',
  ephemerisReal: true,
  romanAvailable: false,
  rotationClamped: false,
  romanMeta: null,
  loadError: null,
  set: (patch) => set(patch),
  setRateIndex: (i, manual = true) =>
    set({ rateIndex: Math.max(0, Math.min(RATES.length - 1, i)), ...(manual ? { autoRate: false } : {}) }),
  setSurvey: (id) => set({ survey: id, layers: { ...get().layers, survey: true } }),
  setTier: (tier) => {
    if (tier === get().tier) return;
    set({ tier, ...(get().autoRate ? { rateIndex: nearestRateIndex(TIERS[tier - 1].rate) } : {}) });
  },
}));

if (typeof window !== 'undefined') useApp.subscribe((s, was) => { if (!UI2 && s.leftOpen !== was.leftOpen && window.innerWidth >= 1150 && s.welcome === null) store(LEFT_KEY, s.leftOpen); });
