/**
 * First-visit welcome: the site opens on Earth alone, and a short walk-through brings the rest of
 * the interface in one piece at a time, so nobody meets every panel and guide line at once.
 * The step list and the "what is showing at step n" rules are plain data so they can be tested.
 */
import { isEmbedSearch } from './embed';
import { engine, exitLook, goToLevel, resetView } from './engine';
import { selectImage, zoomFromHere } from './images/actions';
import { useImages } from './images/catalog';
import { decodeView } from './state/permalink';
import { CLEAR_VIEW_OFF, useApp, type LayerKey } from './state/store';

/** Parts of the interface that stay hidden until a step brings them in. */
export const UI_PARTS = ['gallery', 'timeline', 'topbar', 'scalehud', 'panels'] as const;
export type UiPart = (typeof UI_PARTS)[number];

export interface WelcomeStep {
  title: string;
  text: string;
  /** The same for the iPhone and Mac apps, whose controls are elsewhere. */
  app?: string;
  /** Interface parts this step brings in (they stay for the rest of the walk-through). */
  reveal?: UiPart[];
  /** Layer switches this step sets (they carry forward to later steps). */
  layers?: Partial<Record<LayerKey, boolean>>;
  /** The last step puts every layer back the way it was before the welcome began. */
  restoreLayers?: boolean;
  run: () => void;
}

/** Where the title screen and first step view Earth from, km: a little farther back than the usual opening. */
const TITLE_DISTANCE_KM = 56_000;
/** Back outside Earth on its sunlit side, nothing selected. */
const home = (distKm?: number) => { selectImage(null); resetView(); if (distKm) engine.cam.targetDist = distKm; };

export const WELCOME_STEPS: WelcomeStep[] = [
  // Step 0 is the title screen; its text is laid out by the Welcome component.
  { title: 'Welcome', text: '', run: () => home(TITLE_DISTANCE_KM) },
  {
    title: 'This is Earth, today',
    text: 'Day and night, the turn of the planet and the stars behind it start where they really are at this moment, with the clock running ten minutes to the second. Drag to look around. Scroll or pinch to zoom.',
    app: 'Day and night, the turn of the planet and the stars behind it start where they really are at this moment, with the clock running ten minutes to the second. Drag to look around, and pinch to zoom.',
    run: () => home(),
  },
  {
    title: 'Telescopes share the sky with it',
    text: 'Hubble and the space station circle a few hundred kilometers up. The marks on the ground are observatories. Click any name to fly to it.',
    layers: { labels: true, trails: true },
    run: () => home(),
  },
  {
    title: 'Roman is much farther out',
    text: 'Step back about a hundred times. Roman, Webb and Euclid loop around a point 1.5 million km from Earth, about four times as far as the Moon.',
    layers: { orbits: true, haloFrame: true },
    run: () => { exitLook(); selectImage(null); goToLevel(2); },
  },
  {
    title: 'Where they look',
    text: 'Images from Roman, Webb and Hubble are pinned to the sky exactly where they were taken. Here is Roman’s Orion Nebula, with Hubble’s closer view laid over its heart. Pick any image from the strip at the top; double-click one to zoom in like this.',
    app: 'Images from Roman, Webb and Hubble are pinned to the sky exactly where they were taken. Here is Roman’s Orion Nebula, with Hubble’s closer view laid over its heart. Pictures holds them all.',
    reveal: ['gallery'],
    layers: { images: true, footprints: true, lineOfSight: true },
    // Turn to the first image and narrow the view onto it, so it is seen sitting among its stars.
    run: () => { home(); const list = useImages.getState().images, im = list.find((i) => i.id === 'orion-nebula') ?? list[0]; if (im) zoomFromHere(im.id); },
  },
  {
    title: 'Time runs both ways',
    text: 'The clock along the bottom drives the whole model. Play, reverse, change speed, or jump to the day an image was taken.',
    app: 'The clock drives the whole model. Pause it, choose its speed, run it backward, or go to any date from the menu under the time.',
    reveal: ['timeline'],
    run: () => home(),
  },
  {
    title: 'From orbit to the edge of the universe',
    text: 'The zoom level menu at the top left steps from Earth orbit out to the edge of the observable universe. Search finds any object, and Tours explain what you are seeing.',
    app: 'The scale of distances steps from Earth orbit out to the edge of the observable universe. Search finds any object, Tours explain what you are seeing, and Tonight shows the sky above you.',
    reveal: ['topbar', 'scalehud'],
    run: () => home(),
  },
  {
    title: 'The rest is yours',
    text: 'On the left: places to go and every layer you can switch on or off. On the right: details of whatever is in view. Reset view brings you back here; Clear view hides everything but the sky.',
    app: 'The house brings you back here. The button with three dots holds the rest: places to go, layers, other ways to look, pictures and video. The last button hides every control and leaves only the sky.',
    reveal: ['panels'],
    restoreLayers: true,
    run: () => home(),
  },
];

/** Interface parts showing at a step: everything revealed at or before it. */
export function revealedAt(step: number, steps: WelcomeStep[] = WELCOME_STEPS): Set<UiPart> {
  const out = new Set<UiPart>();
  for (const s of steps.slice(0, step + 1)) for (const p of s.reveal ?? []) out.add(p);
  return out;
}

/** The quiet starting set: no guide lines, names or image outlines, just Earth, the stars and the Milky Way. */
const QUIET_OFF: LayerKey[] = [...CLEAR_VIEW_OFF, 'labels', 'images', 'targets3d'];

/** Layer switches at a step, given the switches that were set before the welcome began. */
export function layersAt(step: number, before: Record<LayerKey, boolean>, steps: WelcomeStep[] = WELCOME_STEPS): Record<LayerKey, boolean> {
  if (steps.slice(0, step + 1).some((s) => s.restoreLayers)) return { ...before };
  const layers = { ...before };
  for (const k of QUIET_OFF) layers[k] = false;
  for (const s of steps.slice(0, step + 1)) Object.assign(layers, s.layers);
  return layers;
}

const SEEN_KEY = 'cosmic-sightlines:welcomed';
let before: Record<LayerKey, boolean> | null = null;

/** True on a first visit that did not arrive through a shared view link. */
export function shouldWelcome(): boolean {
  if (typeof window === 'undefined') return false;
  if (isEmbedSearch(window.location.search)) return false;
  if (new URLSearchParams(window.location.search).get('kiosk') === '1') return false;
  // A link to the daily game goes straight to the game.
  if (new URLSearchParams(window.location.search).get('game') === '1') return false;
  if (decodeView(window.location.hash)) return false;
  if (new URLSearchParams(window.location.search).has('welcome')) return true;
  try { return window.localStorage.getItem(SEEN_KEY) === null; } catch { return true; }
}

function show(step: number): void {
  const app = useApp.getState();
  before ??= app.savedLayers ?? app.layers;
  app.set({ welcome: step, layers: layersAt(step, before) });
  WELCOME_STEPS[step].run();
}

export function startWelcome(instant = false): void {
  const app = useApp.getState();
  app.setClearView(false);
  useApp.getState().set({ tour: null, aboutOpen: false, skyMapOpen: false, viewer: null, pin: null });
  before = null;
  show(0);
  // On a fresh page the camera starts at the title distance instead of flying to it.
  if (instant) engine.cam.dist = engine.cam.targetDist;
}

export function welcomeStep(delta: number): void {
  const at = useApp.getState().welcome;
  if (at === null) return;
  const next = at + delta;
  if (next < 0) return;
  if (next >= WELCOME_STEPS.length) return endWelcome();
  show(next);
}

/** Finish or skip: everything comes back, at the opening view of Earth. */
export function endWelcome(): void {
  const app = useApp.getState();
  if (app.welcome === null) return;
  app.set({ welcome: null, layers: before ?? app.layers });
  before = null;
  selectImage(null);
  resetView();
  try { window.localStorage.setItem(SEEN_KEY, '1'); } catch { /* private browsing: the welcome simply shows again next time */ }
}
