/**
 * Things to try: every tour, way of looking and notable place, as one list. The site and the apps show one
 * suggestion at a time from it, chosen to suit what is on screen and to favor what the visitor has not tried;
 * search finds the same list by name. Nothing here adds a control: it points at what is already there.
 */
import { create } from 'zustand';
import { dateToTt } from './core/time';
import { engine, exitLook, focusOn, goToLevel, goToTier, setTime } from './engine';
import { BODY_BY_ID } from './ephem/system';
import { startGame, useGame } from './game/game';
import { selectImage, startCompare } from './images/actions';
import { imageById, telescopeInfo, useImages } from './images/catalog';
import { overlapping } from './images/compare';
import { isHole } from './sky/blackholes';
import { openBirthday, useBirthday } from './sky/birthdaySky';
import { visitHole } from './sky/holeVisit';
import { setMeasure, useMeasure } from './sky/identify';
import { openLineup, useLineup } from './sky/lineup';
import { LADDER } from './sky/sizes';
import { visitSystem } from './sky/visit';
import { useApp } from './state/store';
import { allTours, isPictureTour, startTour } from './tours';
import { hasTried, markTried } from './tried';
import { goToEclipse } from './ui/Eclipses';

export interface Idea {
  id: string;
  title: string;
  /** One line on what it is. */
  note: string;
  kind: 'Guided tour' | 'Way to look' | 'Place to go' | 'Side by side';
  /** An SF Symbol, for the iPhone and Mac apps. */
  icon: string;
  /** Other words a person might search for it by. */
  words?: string;
  thumb?: string;
  /** The app panel that does this, where the apps open it their own way (see PANELS in appBridge.ts). */
  panel?: string;
  /** Zoom levels (1 to 8) at which it suits what is on screen. */
  at?: number[];
  /** Kinds of body in focus it suits. */
  near?: (focus: string) => boolean;
  go: () => void;
}

const kindOf = (focus: string): string | undefined => BODY_BY_ID.get(focus)?.kind;
const app = () => useApp.getState();

const WAYS: Idea[] = [
  { id: 'night', title: 'Tonight’s sky where you live', note: 'Stand on the ground and see what is overhead tonight.', kind: 'Way to look', icon: 'moon.stars', words: 'night sky tonight stargazing planets visible location', at: [1], go: () => app().set({ nightOpen: true }) },
  { id: 'game', title: 'Daily game: where in the sky?', note: 'A new telescope picture every day. Find its place in five guesses.', kind: 'Way to look', icon: 'puzzlepiece', words: 'game play puzzle daily guess quiz', panel: 'game', at: [1], go: () => startGame() },
  { id: 'birthday', title: 'Your birthday sky', note: 'What Hubble, Webb and Roman were looking at on your birthday.', kind: 'Way to look', icon: 'gift', words: 'birthday birth date born star light', panel: 'birthday', at: [1, 4], go: () => openBirthday() },
  { id: 'lineup', title: 'Size line-up', note: 'Planets, moons and giant stars side by side at one true scale.', kind: 'Way to look', icon: 'circle.grid.2x1', words: 'sizes compare size scale bigger largest stars how big', panel: 'lineup', at: [3], near: (f) => ['planet', 'moon', 'dwarf', 'star'].includes(kindOf(f) ?? '') && f !== 'earth', go: () => { selectImage(null); void openLineup(LADDER, 0); } },
  { id: 'skymap', title: 'Sky map', note: 'The whole sky on one flat map, with every picture marked.', kind: 'Way to look', icon: 'map', words: 'map all sky atlas chart', panel: 'skymap', at: [1, 2], go: () => app().set({ skyMapOpen: true }) },
  { id: 'measure', title: 'Name and measure', note: 'Click anything on the sky to learn its name, or measure between two points.', kind: 'Way to look', icon: 'ruler', words: 'measure identify name what is this angle distance ruler', panel: 'measure', go: () => setMeasure(true) },
];

const PLACES: Idea[] = [
  { id: 'sgra', title: 'The Milky Way’s black hole', note: 'Fly to Sagittarius A* and see its shadow bend the sky.', kind: 'Place to go', icon: 'circle.circle', words: 'black hole sagittarius event horizon', at: [5, 6], go: () => { visitHole('sgra'); } },
  { id: 'trappist', title: 'Seven Earth-sized planets', note: 'Fly to TRAPPIST-1 and watch its planets go round.', kind: 'Place to go', icon: 'sparkles', words: 'exoplanets planets other stars trappist habitable', at: [4], go: () => { void visitSystem('TRAPPIST-1').catch(() => undefined); } },
  { id: 'eclipse', title: 'The next eclipse of the Sun', note: 'Jump ahead to the day and see the Moon’s shadow on Earth.', kind: 'Place to go', icon: 'moonphase.new.moon', words: 'eclipse solar shadow totality', at: [1, 2], near: (f) => f === 'moon', go: () => { exitLook(); setTime(dateToTt(new Date())); goToEclipse('solar', 1); } },
  { id: 'saturn', title: 'Saturn and its rings', note: 'Fly to Saturn, drawn where it is today.', kind: 'Place to go', icon: 'circle.dashed', words: 'saturn rings planet', at: [3], go: () => { exitLook(); focusOn('saturn'); } },
  { id: 'voyager', title: 'Where is Voyager 1 now?', note: 'The farthest thing people have made, and how long its signal takes.', kind: 'Place to go', icon: 'antenna.radiowaves.left.and.right', words: 'voyager probe farthest spacecraft', at: [3, 4], go: () => startTour('voyagers') },
  { id: 'edge', title: 'The edge of the visible universe', note: 'Step all the way out, to the oldest light there is.', kind: 'Place to go', icon: 'circle.hexagongrid', words: 'universe edge cosmic microwave background observable', at: [6, 7], go: () => { exitLook(); goToLevel(8); } },
];

/** Pairs of pictures worth setting side by side, tried in order until one is in the gallery. */
const PAIRS: [string, string, string][] = [['orion-nebula', 'hubble-orion', 'Orion'], ['hubble-crab', 'chandra-crab', 'the Crab Nebula'], ['hubble-pillars', 'jwst-pillars', 'the Pillars of Creation']];
function compareIdeas(): Idea[] {
  const pair = PAIRS.find(([a, b]) => imageById(a) && imageById(b));
  if (!pair) return [];
  const [a, b, name] = pair;
  return [{ id: 'compare', title: `Two telescopes on ${name}`, note: `${telescopeInfo(imageById(a)!.telescope).label}’s picture and ${telescopeInfo(imageById(b)!.telescope).label}’s, either side of a line you can drag.`, kind: 'Side by side', icon: 'rectangle.split.2x1', words: 'compare side by side versus hubble webb roman difference', thumb: imageById(a)!.m.preview?.thumb, at: [1], go: () => { if (engine.cam.mode !== 'look') { exitLook(); goToTier(1); } startCompare(a, b); } }];
}

/** Where each main tour suits what is on screen. */
const TOUR_AT: Record<string, { at: number[]; near?: (f: string) => boolean; icon: string; words?: string }> = {
  powers: { at: [1, 8], icon: 'arrow.up.left.and.arrow.down.right', words: 'zoom out scale' },
  journey: { at: [1, 2], icon: 'airplane.departure', near: (f) => f === 'roman', words: 'launch' },
  'why-l2': { at: [2], icon: 'scope', near: (f) => ['roman', 'jwst', 'euclid', 'sel2'].includes(f), words: 'lagrange' },
  'roman-day': { at: [2], icon: 'clock', near: (f) => f === 'roman' },
  scale: { at: [3, 4, 6], icon: 'ruler', words: 'light year distance' },
  wavelengths: { at: [1], icon: 'rainbow', words: 'infrared x-ray xray wavelength spectrum' },
  motions: { at: [3, 5], icon: 'arrow.triangle.2.circlepath', words: 'orbit spin rotation' },
  planets: { at: [3], icon: 'globe.europe.africa', near: (f) => kindOf(f) === 'planet' && f !== 'earth', words: 'mercury venus mars jupiter saturn uranus neptune solar system' },
  moons: { at: [3], icon: 'moon', near: (f) => ['moon', 'dwarf'].includes(kindOf(f) ?? ''), words: 'io europa titan triton pluto charon ceres moon' },
  voyagers: { at: [3, 4], icon: 'antenna.radiowaves.left.and.right', near: (f) => kindOf(f) === 'probe', words: 'voyager pioneer new horizons probe' },
  'black-holes': { at: [5, 6, 7], icon: 'circle.circle', near: isHole, words: 'sagittarius m87 event horizon' },
  'other-suns': { at: [4], icon: 'sparkles', near: (f) => f === 'exo', words: 'exoplanets trappist proxima kepler' },
  eclipses: { at: [1, 2], icon: 'moonphase.new.moon', near: (f) => f === 'moon', words: 'eclipse solar lunar shadow' },
  'star-life': { at: [1, 5], icon: 'sun.max', words: 'nebula supernova stars birth death' },
  'many-eyes': { at: [1], icon: 'rectangle.split.2x1', words: 'crab compare hubble webb chandra spitzer' },
  fleet: { at: [1, 2], icon: 'scope', near: (f) => kindOf(f) === 'spacecraft', words: 'telescopes hubble webb roman euclid chandra tess rubin' },
};

function tourIdea(id: string): Idea | null {
  const t = allTours().find((x) => x.id === id);
  if (!t) return null;
  const more = TOUR_AT[id];
  return { id: `tour:${id}`, title: isPictureTour(t) ? `Tour: ${t.title}` : t.title, note: `${t.blurb} ${t.steps.length} stops.`, kind: 'Guided tour', icon: more?.icon ?? 'point.topleft.down.to.point.bottomright.curvepath', words: `tour guided ${more?.words ?? ''}`, thumb: t.thumb, at: more?.at, near: more?.near, go: () => startTour(id) };
}

let listed: { tours: unknown; ideas: Idea[] } | null = null;
/** Every idea but the tours of single pictures, which are offered from their pictures. */
export function ideas(): Idea[] {
  const tours = allTours();
  if (listed?.tours !== tours) listed = { tours, ideas: [...tours.filter((t) => !isPictureTour(t)).map((t) => tourIdea(t.id)!), ...WAYS, ...PLACES, ...compareIdeas()] };
  return listed.ideas;
}
export const ideaById = (id: string): Idea | null => ideas().find((i) => i.id === id) ?? (id.startsWith('tour:image:') ? tourIdea(id.slice(5)) : null);

/** Do it, and remember that it has been tried. */
export function runIdea(id: string): void {
  const idea = ideaById(id);
  if (!idea) return;
  markTried(id);
  idea.go();
}

export interface Showing { level: number; focus: string; picture: string | null }
export const showing = (): Showing => ({ level: app().level, focus: app().focus, picture: useImages.getState().selected });

/**
 * Ideas in the order to offer them: first what suits the thing in view (the tour of a chosen picture, the
 * line-up beside a planet), then what suits the distance, then the rest; within each, untried before tried.
 * `turn` moves the rest round, so that a new day (or a press of "another") starts somewhere else.
 */
export function suggest(now: Showing, turn = 0): Idea[] {
  const all = ideas(), out: Idea[] = [], add = (list: (Idea | null)[]) => { for (const i of list) if (i && !out.some((o) => o.id === i.id)) out.push(i); };
  const fresh = (list: Idea[]) => [...list.filter((i) => !hasTried(i.id)), ...list.filter((i) => hasTried(i.id))];
  const im = imageById(now.picture);
  if (im?.wcs && im.m.tiles) {
    const mapped = useImages.getState().images, other = overlapping(im, mapped).find((o) => o.telescope !== im.telescope);
    add(fresh([tourIdea(`image:${im.id}`), other ? { id: `compare:${im.id}:${other.id}`, title: `Beside ${telescopeInfo(other.telescope).label}’s view`, note: `${telescopeInfo(other.telescope).label} photographed this sky too. Put the two side by side.`, kind: 'Side by side' as const, icon: 'rectangle.split.2x1', thumb: other.m.preview?.thumb, go: () => { startCompare(im.id, other.id); } } : null].filter((i): i is Idea => !!i)));
  }
  add(fresh(all.filter((i) => i.near?.(now.focus))));
  const rest = all.filter((i) => !out.some((o) => o.id === i.id)), k = rest.length ? ((turn % rest.length) + rest.length) % rest.length : 0;
  const turned = [...rest.slice(k), ...rest.slice(0, k)];
  const here = turned.filter((i) => i.at?.includes(now.level)), other = turned.filter((i) => !i.at?.includes(now.level));
  add([...here.filter((i) => !hasTried(i.id)), ...other.filter((i) => !hasTried(i.id)), ...here.filter((i) => hasTried(i.id)), ...other.filter((i) => hasTried(i.id))]);
  return out;
}
/** A number that changes once a day, so the first suggestion is not the same every visit. */
export const today = (): number => Math.floor(Date.now() / 86_400_000);

/** What to offer at the end of a tour: its own picks, in order. */
export function afterTour(tourId: string): Idea[] {
  const t = allTours().find((x) => x.id === tourId);
  return (t?.next ?? []).map((id) => ideaById(id)).filter((i): i is Idea => !!i).slice(0, 2);
}

const OFF_KEY = 'cosmic-sightlines:suggest-off';
/** Whether suggestions are shown at all (the visitor can switch them off in Settings), and how far "another" has turned the list. */
export const useDiscover = create<{ on: boolean; turn: number }>(() => ({ on: (() => { try { return window.localStorage.getItem(OFF_KEY) === null; } catch { return true; } })(), turn: 0 }));
export function setSuggestions(on: boolean): void {
  useDiscover.setState({ on });
  try { if (on) window.localStorage.removeItem(OFF_KEY); else window.localStorage.setItem(OFF_KEY, '1'); } catch { /* private browsing: for this visit only */ }
}

/** Note what gets used by any route, so it is not suggested as new. Returns a function that stops watching. */
export function watchTried(): () => void {
  const stops = [
    useGame.subscribe((s) => { if (s.on) markTried('game'); }),
    useLineup.subscribe((s) => { if (s.open) markTried('lineup'); }),
    useBirthday.subscribe((s) => { if (s.open) markTried('birthday'); }),
    useMeasure.subscribe((s) => { if (s.on) markTried('measure'); }),
    useImages.subscribe((s) => { if (s.compare) markTried('compare'); }),
    useApp.subscribe((s, was) => {
      if (s.skyMapOpen && !was.skyMapOpen) markTried('skymap');
      if (s.night && !was.night) markTried('night');
      if (s.focus !== was.focus) { if (s.focus === 'sgra') markTried('sgra'); if (s.focus === 'saturn') markTried('saturn'); if (s.focus === 'exo') markTried('trappist'); }
      if (s.level === 8 && was.level !== 8) markTried('edge');
    }),
  ];
  return () => { for (const stop of stops) stop(); };
}
