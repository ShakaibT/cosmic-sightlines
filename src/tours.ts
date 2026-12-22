/** Guided tours: short sequences of steps, each of which sets the view up and explains it. */
import { AU_KM, C_KM_S, GPC_KM, LY_KM, OBSERVABLE_RADIUS_GPC, PC_KM, R0_PC } from './core/constants';
import { constellationOf } from './sky/constellation';
import { vecToRaDec } from './core/frames';
import { formatDistance } from './core/scale';
import { dateToTt, formatInstant } from './core/time';
import { DEG } from './core/vec';
import { engine, enterLook, exitLook, goToTier, lookToward, setTime } from './engine';
import { BODY_BY_ID } from './ephem/system';
import { endCompare, goToObservation, selectImage, showInDepth, startCompare, viewFromRoman, viewFromSite, viewFromTelescope } from './images/actions';
import { imageById, telescopeInfo, useImages, type SkyImage } from './images/catalog';
import { overlapping } from './images/compare';
import { altAz, craftToSun } from './images/observing';
import { clearViewLayers, tourLayers, useApp, type LayerKey } from './state/store';
import { markTried } from './tried';
import { animate, closeIn, layer } from './tourKit';
import { JWST_FIELD_OF_REGARD, ROMAN_FIELD_OF_REGARD, sunAngleDeg } from './telescopes/pointing';
import { MOTIONS, showMotion } from './ui/Motions';
import { MORE_TOURS } from './moreTours';
import { lookAtPicture, WORLD_TOURS } from './worldTours';

export interface TourStep {
  title: string;
  text: () => string;
  run: () => void;
  /** Guide lines, zones and annotations this step needs. A tour starts from a clean scene and each step shows only these. */
  show?: LayerKey[];
  /** With the trails layer shown, the spacecraft whose paths this step is about; the other paths are left out. */
  trails?: string[];
  /** Seconds the step's animation takes, when it plays a set stretch of time: kiosk mode waits at least this long. */
  seconds?: number;
}
export interface Tour {
  id: string; title: string; blurb: string; steps: TourStep[];
  /** A picture that stands for the tour in a list. */
  thumb?: string;
  /** What to offer when the tour is over: ideas from discover.ts by id (`tour:<id>` for another tour). */
  next?: string[];
  /** Puts back anything the tour changed that its steps do not themselves undo. */
  leave?: () => void;
}

/** A distance in light-years, rounded the way a person would say it. */
export function lightYears(km: number): string {
  const ly = km / LY_KM;
  const sig = (x: number) => Number(x.toPrecision(2)).toLocaleString('en-US');
  if (ly >= 1e9) return `${sig(ly / 1e9)} billion light-years`;
  if (ly >= 1e6) return `${sig(ly / 1e6)} million light-years`;
  return `${sig(ly)} light-years`;
}
const pause = () => useApp.getState().set({ playing: false });

const powersOfTen: Tour = {
  id: 'powers', title: 'Powers of ten', blurb: 'From Earth orbit to the edge of the observable universe in six steps.',
  steps: [
    { title: 'Earth and its nearest telescopes', run: () => goToTier(1), show: ['trails'],
      text: () => 'Hubble and the space station skim a few hundred kilometers above the ground, close enough that Earth fills about a third of their sky. The ground observatories ride the planet’s spin.' },
    { title: 'Out to L2', run: () => goToTier(2), show: ['trails', 'haloFrame'],
      text: () => 'Step back about a hundred times. Roman, JWST and Euclid loop round the L2 point, 1.5 million km from Earth on the side away from the Sun: about four times as far as the Moon.' },
    { title: 'The solar system', run: () => goToTier(3), show: ['orbits'],
      text: () => `Earth is one astronomical unit from the Sun; light crosses that in ${(AU_KM / C_KM_S / 60).toFixed(1)} minutes. Roman goes round the Sun with Earth, so the part of the sky it can reach changes through the year.` },
    { title: 'The Sun’s neighborhood', run: () => goToTier(4), show: ['starNames'],
      text: () => 'The catalog stars are now at their measured distances, a few to a few thousand light-years away. The Orion Nebula, the nearest nebula among Roman’s first images, is about ' + lightYears(414 * PC_KM) + ' off.' },
    { title: 'The Milky Way', run: () => goToTier(5), show: ['sunOrbit'],
      text: () => `The Sun sits ${lightYears(R0_PC * PC_KM)} from the center of the Galaxy, a little above the middle of the disk. Roman’s Milky Way Core image looks toward the center, while Orion and Carina lie in our own part of the disk; the Large Magellanic Cloud is a satellite galaxy just outside.` },
    { title: 'Other galaxies', run: () => goToTier(6),
      text: () => 'The Local Group: the Milky Way, Andromeda and their dwarf companions. Zoom out and the dots become the 2MASS Redshift Survey’s map of galaxies, with Fornax A and Abell 3128 marked, and finally the edge of the observable universe about ' + lightYears(OBSERVABLE_RADIUS_GPC * GPC_KM) + ' away.' },
  ],
};

const sevenMotions: Tour = {
  id: 'motions', title: 'Seven motions', blurb: 'Every layer of motion, from Earth’s spin to the expansion of space, one at a time.',
  steps: MOTIONS.map((m) => ({ title: `${m.name} (${m.period})`, text: m.explain, run: () => showMotion(m) })),
};

/** The full Moon's width, arcseconds. */
const MOON_ARCSEC = 1896;
/** A frame's width in words: full Moons for a wide one, arcminutes for a narrow one. */
export function frameWidth(rad: number): string {
  const arcsec = (rad / DEG) * 3600, moons = arcsec / MOON_ARCSEC;
  if (moons >= 0.95) return `${moons.toFixed(1)} full Moons wide`;
  return `${(arcsec / 60).toFixed(arcsec < 600 ? 1 : 0)} arcminutes wide: the full Moon is ${moons > 0.3 ? (1 / moons).toFixed(1) : Math.round(1 / moons)} times wider`;
}
/** A distance a release page gives in words ("6,500 light-years (2,000 parsecs)"), in light-years; null when it gives none that can be read. */
export function releaseLightYears(text: string | null | undefined): number | null {
  const m = /([\d][\d,.]*)\s*(thousand|million|billion)?\s*light[- ]?years/i.exec(text ?? '');
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, '')) * ({ thousand: 1e3, million: 1e6, billion: 1e9 }[m[2]?.toLowerCase() ?? ''] ?? 1);
  return Number.isFinite(n) && n > 0 ? n : null;
}
/** Where a distance in light-years puts something, in a phrase. */
const whereabouts = (ly: number): string => (ly < 30_000 ? 'inside our own part of the Milky Way' : ly < 90_000 ? 'still inside the Milky Way, but far across it' : ly < 400_000 ? 'just outside the Milky Way, among its satellite galaxies' : ly < 1e8 ? 'far beyond the Milky Way, among the nearer galaxies' : 'so far that its light set out before the dinosaurs died');
const angleBetweenDeg = (a: SkyImage, b: SkyImage): number => Math.acos(Math.max(-1, Math.min(1, a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] + a.dir[2] * b.dir[2]))) / DEG;
const names = (list: string[]): string => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/**
 * One picture's tour. Every picture with a place on the sky gets one; the steps are the ones its own data
 * can support. Roman's have the exposure list and a measured distance, Webb's a date and a place on its
 * orbit, and a picture another telescope has also taken is set beside that one.
 */
function imageTour(im: SkyImage, all: SkyImage[]): Tour {
  const c = vecToRaDec(im.dir), tel = telescopeInfo(im.telescope), name = tel.label, roman = im.telescope === 'Roman';
  const when = im.obs ? formatInstant(im.obs.mid).slice(0, 10) : '';
  const fit = Math.max(0.05, Math.min(40, (im.sizeRad / DEG) * 1.9));
  // Another telescope's picture of the same sky, the one nearest in size; and the pictures close by.
  const other = overlapping(im, all).find((o) => o.telescope !== im.telescope) ?? null;
  const near = all.filter((o) => o.id !== im.id && o.id !== other?.id && o.wcs).map((o) => ({ o, deg: angleBetweenDeg(im, o) })).sort((x, y) => x.deg - y.deg);
  const ly = im.distanceKm ? null : releaseLightYears(im.m.release.distance);
  const steps: TourStep[] = [];

  steps.push({ title: 'Where on the sky', show: ['constellations', 'constellationNames', 'footprints'],
    run: () => { pause(); layer('images', true); selectImage(im.id); enterLook('earth', im.dir, 70); engine.cam.fov = engine.cam.targetFov = 70; animate(closeIn(Math.max(fit * 2.5, 6), 0.12)); },
    text: () => { const con = im.m.release.constellation ?? constellationOf(im.dir); return `${im.m.curated.summary ?? ''} You are looking out from Earth${con ? ` toward the constellation ${con}` : ''}, at right ascension ${(c.ra / DEG / 15).toFixed(2)} h and declination ${(c.dec / DEG).toFixed(1)}°. The view is closing in on the outlined frame, which is ${frameWidth(im.wcs!.fieldSize[0])}.`; } });

  if (im.obs && (tel.craft === 'roman' || tel.craft === 'jwst')) {
    const craft = tel.craft, lim = roman ? ROMAN_FIELD_OF_REGARD : JWST_FIELD_OF_REGARD;
    steps.push({ title: `When, and where ${name} was`, run: () => { exitLook(); selectImage(im.id); goToObservation(im.id); goToTier(2); lookToward(im.dir); if (roman) layer('lineOfSight', true); layer(roman ? 'forRoman' : 'forJwst', true); },
      text: () => {
        const track = roman ? engine.system.roman : engine.system.tracks[craft], p = track?.positionAt(im.obs!.mid), toSun = track ? craftToSun(track, im.obs!.mid) : null;
        return `The clock is now at ${when}, ${im.obs!.exact ? 'the middle of the observation' : 'the first day the release page gives for the observations'}. ${p ? `${name} was ${formatDistance(Math.hypot(...p))} from Earth, looping round L2.` : ''}${roman ? ' The white line is its line of sight.' : ''} ${toSun ? `The target was ${sunAngleDeg(im.dir, toSun).toFixed(0)}° from the Sun, inside the ${lim.min}°–${lim.max}° band ${name} is allowed to point in (the unshaded part of the sky).` : `${name} may only point between ${lim.min}° and ${lim.max}° from the Sun, the unshaded part of the sky, so that its sunshield keeps it cold.`}`;
      } });
  }

  const size = im.m.tiles ? `${im.m.tiles.width.toLocaleString('en-US')} × ${im.m.tiles.height.toLocaleString('en-US')}` : 'many thousands of';
  const made = `${im.m.release.filters?.length ? ` It was built from exposures through ${im.m.release.filters.length === 1 ? 'one filter' : `${im.m.release.filters.length} filters`}${tel.light ? `, in ${tel.light}` : ''}.` : tel.light ? ` It is made from ${tel.light}.` : ''}`;
  if (tel.craft) steps.push({ title: `Through ${name}’s eyes`, run: () => { layer('forRoman', false); layer('forJwst', false); layer('compare', false); layer('detectors', false); pause(); if (!viewFromTelescope(im.id)) lookAtPicture(im, 30); },
    text: () => `${useApp.getState().focus === tel.craft ? `You are now at ${name}’s position, looking at the target${im.telescope === 'Hubble' ? ' (Hubble is shown where it is at the clock’s time, not where it was on the day)' : ''}.` : `This is the view toward the target, as ${name} framed it.`} The picture is placed by the astrometry published with it. Scroll or pinch to zoom: the full image is ${size} pixels.${made}` });
  else steps.push({ title: 'Up close', run: () => lookAtPicture(im, 30),
    text: () => `This is the frame as ${name} took it, placed on the sky by the astrometry published with it. ${tel.noCraft ?? ''} Scroll or pinch to zoom: the full image is ${size} pixels.${made}` });

  if (roman && im.m.observation) steps.push({ title: 'One exposure, eighteen detectors', run: () => { viewFromRoman(im.id); layer('detectors', true); layer('compare', true); },
    text: () => `The white squares are the 18 detectors of one real exposure, from the archive. The mosaic was built from ${im.m.observation?.exposures ?? 'many'} of them through ${im.m.observation?.filters.length ?? 'several'} filters. At the center, for scale: the fields of Hubble’s cameras, JWST’s NIRCam, and the full Moon. Step through exposures with the slider in the panel.` });

  if (other) steps.push({ title: `Beside ${telescopeInfo(other.telescope).label}’s view`, run: () => { pause(); layer('detectors', false); layer('compare', false); if (engine.cam.mode !== 'look') { exitLook(); goToTier(1); } if (!startCompare(im.id, other.id)) lookAtPicture(other, 30); },
    text: () => `${telescopeInfo(other.telescope).label} has photographed this patch of sky too. Left of the line is ${name}’s picture; right of it, ${telescopeInfo(other.telescope).label}’s${telescopeInfo(other.telescope).light ? `, in ${telescopeInfo(other.telescope).light}` : ''}. Drag the line to wipe between them. ${other.m.curated.summary ?? ''}` });

  if (roman && im.obs) steps.push({ title: 'From the ground', run: () => { endCompare(); layer('compare', false); layer('detectors', false); viewFromSite(im.id, 'rubin'); },
    text: () => { const s = BODY_BY_ID.get('rubin')!.geodetic!; const a = altAz(im.dir, s[0], s[1], engine.tt); return `The same patch of sky from Rubin Observatory in Chile at that moment: ${a.alt > 0 ? `${a.alt.toFixed(0)}° above the horizon` : `${(-a.alt).toFixed(0)}° below the horizon, so out of reach`}. A ground telescope has to wait for night, weather and the target to rise; Roman has none of those limits, only the Sun angle.`; } });

  steps.push({ title: 'Its neighbors on the sky', show: ['footprints', 'constellations'],
    run: () => { endCompare(); pause(); layer('images', true); selectImage(im.id); const wide = Math.max(24, Math.min(70, (near[0]?.deg ?? 10) * 3)); enterLook('earth', im.dir, wide); engine.cam.fov = engine.cam.targetFov = wide; },
    text: () => { const close = near.filter((n) => n.deg < 12).slice(0, 4); return close.length ? `Step back and the frame is one of several in this part of the sky. Within 12° of it ${close.length === 1 ? 'is' : 'are'} ${names(close.map((n) => `${n.o.title} (${telescopeInfo(n.o.telescope).label})`))}. Each outline is a picture you can open; their names are on the sky.` : `Step back: this frame stands alone in its part of the sky. ${near[0] ? `The nearest other picture in the gallery is ${near[0].o.title} (${telescopeInfo(near[0].o.telescope).label}), ${near[0].deg.toFixed(0)}° away.` : ''} Every outline on the sky is a picture you can open.`; } });

  if (im.distanceKm) steps.push({ title: 'How far away', show: ['targets3d', 'lineOfSight'], run: () => { pause(); showInDepth(im.id); },
    text: () => `Seen from the side: the solar system at one end of the line, the target at the other, ${formatDistance(im.distanceKm!)} away (${lightYears(im.distanceKm!)}). Source: ${im.m.curated.distanceSource}.` });
  else if (ly) steps.push({ title: 'How far away', run: () => lookAtPicture(im, 12),
    text: () => `The release page gives the distance as ${lightYears(ly * LY_KM)}. That is ${whereabouts(ly)}. The light in this picture set out about ${ly >= 1e9 ? `${Number((ly / 1e9).toPrecision(2))} billion` : ly >= 1e6 ? `${Number((ly / 1e6).toPrecision(2))} million` : Number(ly.toPrecision(2)).toLocaleString('en-US')} years ago, so you are seeing the place as it was then, not as it is now.` });

  const after = near.find((n) => n.o.telescope === im.telescope) ?? near[0];
  return {
    id: `image:${im.id}`, title: im.title, thumb: im.m.preview?.thumb ?? im.m.preview?.file,
    blurb: roman ? 'Where it is, when Roman took it, what Roman saw, and how far away it is.' : `Where it is on the sky, how ${name} saw it${other ? `, and ${telescopeInfo(other.telescope).label}’s view beside it` : ''}.`,
    steps, leave: () => { endCompare(); },
    next: [...(after ? [`tour:image:${after.o.id}`] : []), 'game'],
  };
}

let built: { images: SkyImage[]; tours: Tour[] } | null = null;
/** Every tour: the main ones, then one for each picture. Built once for each list of pictures. */
export function allTours(): Tour[] {
  const images = useImages.getState().images;
  if (built?.images !== images) {
    const mapped = images.filter((i) => i.wcs && i.m.tiles);
    built = { images, tours: [powersOfTen, ...MORE_TOURS, sevenMotions, ...WORLD_TOURS, ...mapped.map((im) => imageTour(im, mapped))] };
  }
  return built.tours;
}
export const isPictureTour = (t: Pick<Tour, 'id'>): boolean => t.id.startsWith('image:');
/** The tours an unattended screen loops through: the main ones and Roman's pictures, not all of the gallery. */
export const loopTours = (): Tour[] => allTours().filter((t) => !isPictureTour(t) || imageById(t.id.slice(6))?.telescope === 'Roman');
/**
 * Put one step of a tour on screen. The first step of a tour remembers the visitor's layers, survey and
 * clock setting; every step then starts from a clean scene with only its own guide lines, and runs.
 */
export function showTourStep(tour: Tour, step: number): void {
  const app = useApp.getState();
  const saved = app.tourSaved ?? { layers: app.savedLayers ?? app.layers, survey: app.survey, autoRate: app.autoRate, rateIndex: app.rateIndex };
  engine.tourTick = null;
  engine.stopAt = null;
  // Coming from another tour, that one first puts back what it changed.
  if (app.tour && app.tour.id !== tour.id) allTours().find((t) => t.id === app.tour!.id)?.leave?.();
  app.set({ tour: { id: tour.id, step }, tourSaved: saved, layers: tourLayers(saved.layers, tour.steps[step].show ?? []), trailOnly: tour.steps[step].trails ?? null, frozen: {}, direction: 1 });
  tour.steps[step].run();
}
export function startTour(id: string): void {
  const tour = allTours().find((t) => t.id === id);
  if (!tour) return;
  // One tour straight after another: the second starts from today, not from wherever the first left the clock.
  const was = useApp.getState().tour;
  if (was && was.id !== id) setTime(dateToTt(new Date()));
  showTourStep(tour, 0);
  markTried(`tour:${id}`);
}
export function tourStep(delta: number): void {
  const st = useApp.getState().tour;
  const tour = st && allTours().find((t) => t.id === st.id);
  if (!st || !tour) return;
  const step = st.step + delta;
  if (step < 0 || step >= tour.steps.length) return;
  showTourStep(tour, step);
}
/** End the tour and put back the layers, survey and clock setting from before it. */
export function endTour(): void {
  const app = useApp.getState();
  engine.tourTick = null;
  engine.stopAt = null;
  const saved = app.tourSaved;
  if (app.tour) allTours().find((t) => t.id === app.tour!.id)?.leave?.();
  if (!saved) { app.set({ tour: null, trailOnly: null }); return; }
  // In clear view the remembered layers go back under it; otherwise they go straight back on screen.
  app.set({ tour: null, tourSaved: null, trailOnly: null, survey: saved.survey, autoRate: saved.autoRate, rateIndex: saved.rateIndex, ...(app.clearView ? { savedLayers: saved.layers, layers: clearViewLayers(saved.layers, app.clearKeep) } : { layers: saved.layers }) });
}
