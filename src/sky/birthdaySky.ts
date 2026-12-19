/**
 * Your birthday sky as part of the site: what is loaded, what is showing, and the moves of the camera.
 * The rules are in birthday.ts. The date typed here is kept only in this page's memory: it is not stored
 * on the device and is never written into a link.
 */
import { create } from 'zustand';
import { raDecToVec } from '../core/frames';
import { goToLevel, lookToward } from '../engine';
import { selectImage } from '../images/actions';
import { useImages } from '../images/catalog';
import { isPhone } from '../quality';
import { useApp } from '../state/store';
import { useSky } from './data';
import { ageYears, CRAFTS, countWithin, dayKey, dayKeyIn, flying, galleryMatch, orderPicks, parseBirthDate, pickStar, tidyTarget, todayOf, type BirthDate, type Craft, type GalleryPlace, type Pick, type StarChoice, type StarRow, type YearPick } from './birthday';
import { vecToRaDec } from './measure';

const DEG = Math.PI / 180;

interface BirthdayState {
  open: boolean;
  date: BirthDate | null;
  /** Whether the share card may show the year. Off unless the visitor ticks it. */
  withYear: boolean;
  loading: boolean;
  /** Set when a file could not be fetched. */
  error: string | null;
  /** What each telescope looked at on the day itself; absent for a telescope not yet flying. */
  onDay: Partial<Record<Craft, Pick[]>>;
  /** The same day of the year in other years, newest first. */
  otherYears: Partial<Record<Craft, YearPick[]>>;
  age: number;
  star: StarChoice | null;
  /** Stars of the site's catalog inside the light bubble; null until the catalog is in. */
  inBubble: number | null;
  /** The light bubble is drawn round the Sun. */
  bubble: boolean;
  /** What the card will name: the last observation flown to. */
  seen: { craft: Craft; target: string; year: number } | null;
}
const EMPTY = { date: null, loading: false, error: null, onDay: {}, otherYears: {}, age: 0, star: null, inBubble: null, bubble: false, seen: null };
export const useBirthday = create<BirthdayState>(() => ({ open: false, withYear: false, ...EMPTY }));

let stars: Promise<StarRow[]> | null = null;
const loadStars = (): Promise<StarRow[]> => (stars ??= fetch('/data/sky/birthday-stars.json').then((r) => { if (!r.ok) throw new Error(`stars: HTTP ${r.status}`); return r.json(); }).then((j: { stars: StarRow[] }) => j.stars).catch((e) => { stars = null; throw e; }));
const files = new Map<string, Promise<{ days: Record<string, unknown> } | null>>();
/** A file of the observing log; null when the site has none for that telescope and year. */
const loadFile = (name: string) => {
  let f = files.get(name);
  if (!f) { f = fetch(`/data/birthday/${name}.json`).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : null)).catch(() => null); files.set(name, f); }
  return f;
};

/** Where the gallery's pictures are, for marking an observation that became one of them. */
export const galleryPlaces = (): GalleryPlace[] => useImages.getState().images.map((im) => { const p = vecToRaDec(im.dir); return { id: im.id, title: im.title, ra: p.ra / DEG, dec: p.dec / DEG }; });

export function openBirthday(): void { useBirthday.setState({ open: true }); }
export function closeBirthday(): void {
  if (useBirthday.getState().seen || useBirthday.getState().star) useApp.getState().set({ pin: null });
  useBirthday.setState({ open: false, withYear: false, ...EMPTY });
}
export const setWithYear = (withYear: boolean): void => useBirthday.setState({ withYear });

let asked = 0;
/** Take a date from the date box and load what the telescopes saw and the star. Returns false for a date that cannot be used. */
export async function setBirthDate(text: string, now = new Date()): Promise<boolean> {
  const today = todayOf(now), date = parseBirthDate(text, today);
  if (!date) { useBirthday.setState({ ...EMPTY }); return false; }
  const mine = ++asked, key = dayKey(date), age = ageYears(date, today);
  useBirthday.setState({ ...EMPTY, date, age, loading: true });
  try {
    const gallery = galleryPlaces();
    const onDay: Partial<Record<Craft, Pick[]>> = {}, otherYears: Partial<Record<Craft, YearPick[]>> = {};
    await Promise.all(CRAFTS.map(async (craft) => {
      if (flying(craft, date.y, today.y)) {
        const year = await loadFile(`${craft}-${date.y}`);
        if (year) onDay[craft] = orderPicks((year.days[dayKeyIn(key, date.y)] as Pick[] | undefined) ?? [], gallery);
      }
      const across = await loadFile(`${craft}-days`);
      if (across) {
        // 29 February is looked up as itself in leap years and as 28 February in the rest.
        const rows = [...((across.days[key] as YearPick[] | undefined) ?? []), ...(key === '02-29' ? ((across.days['02-28'] as YearPick[] | undefined) ?? []).filter((r) => r[0] % 4 !== 0) : [])];
        otherYears[craft] = rows.filter((r) => r[0] !== date.y).sort((a, b) => b[0] - a[0]);
      }
    }));
    const list = await loadStars();
    if (mine !== asked) return true;
    const table = useSky.getState().stars;
    useBirthday.setState({ loading: false, onDay, otherYears, star: pickStar(list, age), inBubble: table ? countWithin(table.pos, table.n, age) : null });
  } catch (e) {
    if (mine === asked) useBirthday.setState({ loading: false, error: (e as Error).message });
  }
  return true;
}

/** Turn the view to a place on the sky and mark it. From far outside the solar system the view first comes home. */
function flyTo(raDeg: number, decDeg: number, label: string): void {
  if (useApp.getState().level > 3) goToLevel(1);
  const dir = raDecToVec(raDeg * DEG, decDeg * DEG);
  useApp.getState().set({ pin: { label, dir } });
  lookToward(dir);
}

/** Fly to something a telescope looked at. If the place is one of the gallery's pictures, that picture is opened. */
export function showObservation(craft: Craft, year: number, name: string, ra: number, dec: number): void {
  const target = tidyTarget(name);
  useBirthday.setState({ seen: { craft, target, year }, bubble: false });
  const picture = galleryMatch(ra, dec, galleryPlaces());
  flyTo(ra, dec, target);
  // On a phone the picture's sheet would cover this panel; the list already names the picture.
  if (picture && !isPhone()) selectImage(picture.id);
}

export function showStar(): void {
  const c = useBirthday.getState().star;
  if (!c) return;
  useBirthday.setState({ bubble: false });
  flyTo(c.star[1], c.star[2], c.star[0]);
}

/** Step out to the Sun's neighborhood with the light bubble drawn. */
export function showBubble(): void {
  useBirthday.setState({ bubble: true });
  useApp.getState().set({ pin: null });
  goToLevel(4);
}
