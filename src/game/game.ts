/**
 * The daily game as it runs in the app: it takes over the view, hides everything that would name the
 * picture, takes the visitor's marks on the sky, and at the end hands back to the ordinary site with the
 * picture open. The rules are in `daily.ts`; nothing here leaves the browser.
 */
import { copyText, siteAddress } from '../appMode';
import { create } from 'zustand';
import type { Vec3 } from '../core/vec';
import { engine, enterLook, exitLook, exitNightSky, lookToward, setFocus } from '../engine';
import { imageById, useImages, type SkyImage } from '../images/catalog';
import { clearOfFocus, selectImage, zoomFromHere } from '../images/actions';
import { setMeasure, useMeasure } from '../sky/identify';
import { vecToRaDec } from '../sky/measure';
import { useSky } from '../sky/data';
import { tourLayers, useApp, type LayerKey } from '../state/store';
import { endTour } from '../tours';
import { endWelcome } from '../welcome';
import { APP_NAME } from '../ui/credits';
import { afterDay, dayNumber, finished, found, hintAfter, MAX_GUESSES, puzzleFor, readSaved, resultText, scoreGuess, type Guess, type Stats, type Target, NO_STATS } from './daily';
import { SCHEDULE } from './schedule.generated';

const KEY = 'cosmic-sightlines:game';
/** Where the visitor sits while playing: a point well clear of Earth, so nothing hides part of the sky. */
export const SEAT = 'gameseat';
const SEAT_KM: Vec3 = [0, 0, 3_000_000];
/** How wide the view opens, degrees. */
const GAME_FOV = 70;

interface GameState {
  on: boolean;
  /** 'daily' is the day's puzzle, saved and counted; 'practice' is any other picture, kept nowhere. */
  mode: 'daily' | 'practice';
  day: number;
  /** The picture to find. Never shown on the page while the game is being played. */
  id: string | null;
  guesses: Guess[];
  /** A mark placed on the sky and not yet confirmed. */
  pending: Vec3 | null;
  /** Constellation lines and names off. */
  hard: boolean;
  /** The constellation was asked for. */
  hinted: boolean;
  /** The picture, as a local address that does not carry its file name; null until it has loaded. */
  thumb: string | null;
  stats: Stats;
  /** Set once the picture has been shown in place. */
  revealed: boolean;
  note: string | null;
}
export const useGame = create<GameState>(() => ({ on: false, mode: 'daily', day: 0, id: null, guesses: [], pending: null, hard: false, hinted: false, thumb: null, stats: NO_STATS, revealed: false, note: null }));

/** Whether a click on the sky places a mark now. */
export const guessing = (): boolean => { const g = useGame.getState(); return g.on && !!g.id && !finished(g.guesses); };
export const gameOver = (): boolean => finished(useGame.getState().guesses);

const targetOf = (im: SkyImage): Target => ({ dir: im.dir, contains: (d) => (im.wcs ? im.wcs.contains(d) : false) });
const playable = (im: SkyImage): boolean => !!im.wcs && !!im.m.preview && im.m.kind === 'image';
const today = (): number => dayNumber(Date.now());
/** Whether `?game=1` is in the address: the link the copied result carries. */
export const isGameSearch = (search: string): boolean => new URLSearchParams(search).get('game') === '1';
/** The address the result links to: the game, not the answer. */
export const gameUrl = (): string => `${siteAddress().origin}${siteAddress().pathname}?game=1`;

function load(day: number) {
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(KEY); } catch { /* private browsing: nothing kept */ }
  return readSaved(raw, day);
}
function save(): void {
  const g = useGame.getState();
  if (g.mode !== 'daily') return;
  try { window.localStorage.setItem(KEY, JSON.stringify({ day: g.day, guesses: g.guesses.map((x) => x.dir), hard: g.hard, hinted: g.hinted, stats: g.stats })); } catch { /* private browsing */ }
}

let before: { layers: Record<LayerKey, boolean>; leftOpen: boolean; rightOpen: boolean; playing: boolean } | null = null;
const gameLayers = (base: Record<LayerKey, boolean>, hard: boolean): Record<LayerKey, boolean> => {
  const out = tourLayers(base, hard ? [] : ['constellations', 'constellationNames']);
  // Everything that draws or names a telescope picture is off until the reveal.
  out.images = false; out.footprints = false; out.detectors = false; out.compare = false; out.lineOfSight = false; out.lightTime = false; out.planetHosts = false;
  out.starNames = !hard;
  return out;
};

let thumbFor: string | null = null;
/** Fetch the picture and show it from memory, so neither its address nor its file name is on the page. */
async function loadThumb(im: SkyImage): Promise<void> {
  const p = im.m.preview;
  if (!p) return;
  thumbFor = im.id;
  try {
    const r = await fetch(p.file);
    if (!r.ok) throw new Error(String(r.status));
    const url = URL.createObjectURL(await r.blob());
    if (thumbFor !== im.id || !useGame.getState().on) { URL.revokeObjectURL(url); return; }
    const old = useGame.getState().thumb;
    useGame.setState({ thumb: url });
    if (old) URL.revokeObjectURL(old);
  } catch { useGame.setState({ note: 'The picture could not be loaded. Check the connection and open the game again.' }); }
}

/** Take the seat: out past the Moon, looking the way the camera was already facing, with a clean sky. */
function sit(hard: boolean): void {
  const app = useApp.getState();
  if (app.tour) endTour();
  if (app.welcome !== null) endWelcome();
  if (engine.night.on) exitNightSky();
  if (useMeasure.getState().on) setMeasure(false);
  selectImage(null);
  useImages.setState({ compare: null, only: null });
  const now = useApp.getState();
  before ??= { layers: now.savedLayers ?? now.layers, leftOpen: now.leftOpen, rightOpen: now.rightOpen, playing: now.playing };
  now.setClearView(false);
  useApp.getState().set({ layers: gameLayers(before.layers, hard), leftOpen: false, rightOpen: false, pin: null, aboutOpen: false, skyMapOpen: false, nightOpen: false, viewer: null, playing: false });
  const { system } = engine;
  if (!system.graph.has(SEAT)) system.graph.add({ id: SEAT, parent: 'earth' });
  system.graph.set(SEAT, SEAT_KM);
  const d = engine.camDir;
  if (engine.cam.mode === 'look') exitLook();
  enterLook(SEAT, [-d[0], -d[1], -d[2]], GAME_FOV);
}

/** Start (or come back to) the day's puzzle, or a practice round with some other picture. */
export function startGame(mode: 'daily' | 'practice' = 'daily'): void {
  const images = useImages.getState().images.filter(playable);
  if (!images.length) {
    // The picture list has not arrived yet: start as soon as it does.
    const off = useImages.subscribe((s) => { if (s.images.length) { off(); startGame(mode); } });
    return;
  }
  const day = today(), saved = load(day);
  const daily = puzzleFor(day, SCHEDULE, (id) => images.some((im) => im.id === id));
  let id = daily;
  if (mode === 'practice') {
    const pool = images.filter((im) => im.id !== daily && im.id !== useGame.getState().id);
    id = pool[Math.floor(Math.random() * pool.length)]?.id ?? daily;
  }
  const im = imageById(id);
  if (!im) return;
  const target = targetOf(im);
  const guesses = mode === 'daily' ? saved.guesses.map((dir) => scoreGuess(dir, target)) : [];
  const hard = mode === 'daily' ? saved.hard : useGame.getState().hard;
  sit(hard);
  const old = useGame.getState().thumb;
  if (old) URL.revokeObjectURL(old);
  useGame.setState({ on: true, mode, day, id, guesses, pending: null, hard, hinted: mode === 'daily' && saved.hinted, thumb: null, stats: saved.stats, revealed: false, note: null });
  void loadThumb(im);
  // A day already finished opens on its answer.
  if (finished(guesses)) reveal();
}

/** A round with a chosen picture that is counted and kept nowhere: what a recorded demonstration of the game plays. */
export function startDemo(id: string): boolean {
  const im = imageById(id);
  if (!im || !playable(im)) return false;
  sit(false);
  const old = useGame.getState().thumb;
  if (old) URL.revokeObjectURL(old);
  useGame.setState({ on: true, mode: 'practice', day: today(), id, guesses: [], pending: null, hard: false, hinted: false, thumb: null, revealed: false, note: null });
  void loadThumb(im);
  return true;
}
/** Today's picture, so that a demonstration can avoid giving it away. */
export const todaysPicture = (): string | null => puzzleFor(today(), SCHEDULE);

/** A click or tap on the sky: put the mark there. It counts only when confirmed. */
export function gameClick(dir: Vec3): void {
  if (guessing()) useGame.setState({ pending: dir });
}
/** Mark the middle of the view (for keyboards and for screens too small to tap precisely). */
export function markCenter(): void {
  const d = engine.camDir;
  gameClick([-d[0], -d[1], -d[2]]);
}

/** Count the mark as a guess. */
export function confirmGuess(): void {
  const g = useGame.getState(), im = imageById(g.id);
  if (!guessing() || !g.pending || !im) return;
  const guesses = [...g.guesses, scoreGuess(g.pending, targetOf(im))];
  const done = finished(guesses);
  useGame.setState({ guesses, pending: null, stats: done && g.mode === 'daily' ? afterDay(g.stats, g.day, found(guesses)) : g.stats });
  save();
  if (done) reveal();
}
/** What to say about a guess that missed. */
export function hintFor(guess: Guess): string {
  const im = imageById(useGame.getState().id);
  return im ? hintAfter(guess, targetOf(im)) : '';
}

/** Play without constellation lines and names. Only before the first guess, so the result is honest about it. */
export function setHard(hard: boolean): void {
  const g = useGame.getState();
  if (!g.on || g.guesses.length) return;
  useGame.setState({ hard });
  if (before) useApp.getState().set({ layers: gameLayers(before.layers, hard) });
  save();
}

/** The constellation the picture's middle lies in, by the nearest constellation figure; null before the figures have loaded. */
export function constellationOf(dir: Vec3): string | null {
  let best: { name: string; cos: number } | null = null;
  for (const c of useSky.getState().constellations) {
    for (const line of c.lines) for (const p of line) {
      const ra = (p[0] * Math.PI) / 180, dec = (p[1] * Math.PI) / 180;
      const cos = Math.cos(dec) * Math.cos(ra) * dir[0] + Math.cos(dec) * Math.sin(ra) * dir[1] + Math.sin(dec) * dir[2];
      if (!best || cos > best.cos) best = { name: c.name, cos };
    }
  }
  return best?.name ?? null;
}
/** Ask for the hint: the constellation, or failing that which half of the sky. It is noted in the result. */
export function takeHint(): string | null {
  const g = useGame.getState(), im = imageById(g.id);
  if (!g.on || !im) return null;
  if (!g.hinted) { useGame.setState({ hinted: true }); save(); }
  const named = im.m.release.constellation ?? constellationOf(im.dir);
  const { dec } = vecToRaDec(im.dir);
  return named ? `It is in or beside the constellation ${named}.` : `It is in the ${dec >= 0 ? 'northern' : 'southern'} half of the sky.`;
}

/** Show the answer: the picture goes back on the sky and the view turns to it, where it sits. */
export function reveal(): void {
  const g = useGame.getState(), im = imageById(g.id);
  if (!g.on || !im || g.revealed) return;
  useGame.setState({ revealed: true, pending: null });
  const app = useApp.getState();
  if (before) app.set({ layers: { ...gameLayers(before.layers, g.hard), images: true, footprints: true } });
  useImages.setState({ selected: im.id, exposureIndex: 0 });
  engine.cam.targetFov = Math.max(2, Math.min(40, (im.sizeRad / (Math.PI / 180)) * 2.6));
  lookToward(im.dir);
}

/** The result as text, to copy or share. */
export function resultOf(): string {
  const g = useGame.getState();
  return resultText(g.day, g.guesses, { hard: g.hard, hinted: g.hinted, url: gameUrl(), site: APP_NAME });
}
export async function copyResult(): Promise<boolean> {
  try { await copyText(resultOf()); return true; } catch { return false; }
}

/** Leave the game: the panels and layers come back as they were. After the reveal the picture stays open, as anywhere else on the site. */
export function leaveGame(): void {
  const g = useGame.getState();
  if (!g.on) return;
  const keep = g.revealed ? g.id : null;
  if (g.thumb) URL.revokeObjectURL(g.thumb);
  thumbFor = null;
  useGame.setState({ on: false, id: null, guesses: [], pending: null, thumb: null, revealed: false, note: null });
  const app = useApp.getState();
  if (before) app.set({ layers: before.layers, leftOpen: before.leftOpen, rightOpen: before.rightOpen || !!keep, playing: before.playing });
  before = null;
  // Back to the usual place beside Earth, facing the same way. After the reveal the camera is put where Earth
  // is not between it and the picture, and a frame later (once it is there) the picture is zoomed in place.
  if (engine.cam.focus === SEAT) {
    const d = engine.camDir, im = imageById(keep);
    exitLook();
    setFocus('earth');
    const c = engine.cam;
    c.blend = [0, 0, 0];
    c.dist = c.targetDist = 40_000;
    const look: Vec3 = im ? clearOfFocus(im.dir) : [-d[0], -d[1], -d[2]];
    c.lookTarget = null;
    c.az = Math.atan2(-look[1], -look[0]);
    c.el = -Math.asin(Math.max(-1, Math.min(1, look[2])));
    if (keep) requestAnimationFrame(() => requestAnimationFrame(() => { if (!useGame.getState().on) zoomFromHere(keep); }));
  }
}
export { MAX_GUESSES };
