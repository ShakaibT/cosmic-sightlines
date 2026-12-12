/** Guided tours: short sequences of steps, each of which sets the view up and explains it. */
import { AU_KM, C_KM_S, GPC_KM, LY_KM, OBSERVABLE_RADIUS_GPC, PC_KM, R0_PC } from './core/constants';
import { vecToRaDec } from './core/frames';
import { formatDistance } from './core/scale';
import { formatInstant } from './core/time';
import { DEG } from './core/vec';
import { engine, exitLook, goToTier, lookToward } from './engine';
import { BODY_BY_ID } from './ephem/system';
import { goToObservation, selectImage, showInDepth, viewFromRoman, viewFromSite } from './images/actions';
import { useImages, type SkyImage } from './images/catalog';
import { altAz, craftToSun } from './images/observing';
import { clearViewLayers, tourLayers, useApp, type LayerKey } from './state/store';
import { sunAngleDeg } from './telescopes/pointing';
import { MOTIONS, showMotion } from './ui/Motions';
import { MORE_TOURS } from './moreTours';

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
export interface Tour { id: string; title: string; blurb: string; steps: TourStep[] }

const layer = (k: LayerKey, on: boolean) => { const app = useApp.getState(); if (app.layers[k] !== on) app.toggleLayer(k); };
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
      text: () => 'Hubble and the space station skim a few hundred kilometres above the ground, close enough that Earth fills about a third of their sky. The ground observatories ride the planet’s spin.' },
    { title: 'Out to L2', run: () => goToTier(2), show: ['trails', 'haloFrame'],
      text: () => 'Step back about a hundred times. Roman, JWST and Euclid loop round the L2 point, 1.5 million km from Earth on the side away from the Sun: about four times as far as the Moon.' },
    { title: 'The solar system', run: () => goToTier(3), show: ['orbits'],
      text: () => `Earth is one astronomical unit from the Sun; light crosses that in ${(AU_KM / C_KM_S / 60).toFixed(1)} minutes. Roman goes round the Sun with Earth, so the part of the sky it can reach changes through the year.` },
    { title: 'The Sun’s neighbourhood', run: () => goToTier(4), show: ['starNames'],
      text: () => 'The catalogue stars are now at their measured distances, a few to a few thousand light-years away. The Orion Nebula, the nearest nebula among Roman’s first images, is about ' + lightYears(414 * PC_KM) + ' off.' },
    { title: 'The Milky Way', run: () => goToTier(5), show: ['sunOrbit'],
      text: () => `The Sun sits ${lightYears(R0_PC * PC_KM)} from the centre of the Galaxy, a little above the middle of the disc. Roman’s Milky Way Core image looks toward the centre, while Orion and Carina lie in our own part of the disc; the Large Magellanic Cloud is a satellite galaxy just outside.` },
    { title: 'Other galaxies', run: () => goToTier(6),
      text: () => 'The Local Group: the Milky Way, Andromeda and their dwarf companions. Zoom out and the dots become the 2MASS Redshift Survey’s map of galaxies, with Fornax A and Abell 3128 marked, and finally the edge of the observable universe about ' + lightYears(OBSERVABLE_RADIUS_GPC * GPC_KM) + ' away.' },
  ],
};

const sevenMotions: Tour = {
  id: 'motions', title: 'Seven motions', blurb: 'Every layer of motion, from Earth’s spin to the expansion of space, one at a time.',
  steps: MOTIONS.map((m) => ({ title: `${m.name} (${m.period})`, text: m.explain, run: () => showMotion(m) })),
};

function imageTour(im: SkyImage): Tour {
  const c = vecToRaDec(im.dir);
  const moons = im.wcs ? (im.wcs.fieldSize[0] / DEG) * 3600 / 1896 : 0;
  const when = im.obs ? formatInstant(im.obs.mid).slice(0, 10) : '';
  return {
    id: `image:${im.id}`, title: im.title, blurb: 'Where it is, when Roman took it, what Roman saw, and how far away it is.',
    steps: [
      { title: 'Where on the sky', run: () => { exitLook(); selectImage(im.id); goToTier(1); lookToward(im.dir); layer('footprints', true); },
        text: () => `${im.m.curated.summary ?? ''} It lies in ${im.m.release.constellation ?? 'the southern sky'}, at right ascension ${(c.ra / DEG / 15).toFixed(2)} h and declination ${(c.dec / DEG).toFixed(1)}°. The outlined frame is ${moons.toFixed(1)} full Moons wide.` },
      { title: 'When, and where Roman was', run: () => { exitLook(); selectImage(im.id); goToObservation(im.id); goToTier(2); lookToward(im.dir); layer('lineOfSight', true); layer('forRoman', true); },
        text: () => {
          const track = engine.system.roman, p = track?.positionAt(im.obs!.mid), toSun = track ? craftToSun(track, im.obs!.mid) : null;
          return `The clock is now at ${when}, the middle of the observation. ${p ? `Roman was ${formatDistance(Math.hypot(...p))} from Earth, looping round L2.` : ''} The white line is its line of sight. ${toSun ? `The target was ${sunAngleDeg(im.dir, toSun).toFixed(0)}° from the Sun, inside the 54°–126° band Roman is allowed to point in (the unshaded part of the sky).` : ''}`;
        } },
      { title: 'Through Roman’s eyes', run: () => { layer('forRoman', false); layer('compare', false); layer('detectors', false); viewFromRoman(im.id); },
        text: () => `You are now at Roman’s position looking at the target. The picture is placed by the astrometry published with it. Scroll to zoom: the full image is ${im.m.tiles ? `${(im.m.tiles.width / 1000).toFixed(0)},000 × ${(im.m.tiles.height / 1000).toFixed(0)},000` : 'many thousands of'} pixels.` },
      { title: 'One exposure, eighteen detectors', run: () => { viewFromRoman(im.id); layer('detectors', true); layer('compare', true); },
        text: () => `The white squares are the 18 detectors of one real exposure, from the archive. The mosaic was built from ${im.m.observation?.exposures ?? 'many'} of them through ${im.m.observation?.filters.length ?? 'several'} filters. At the centre, for scale: the fields of Hubble’s cameras, JWST’s NIRCam, and the full Moon. Step through exposures with the slider in the panel.` },
      { title: 'From the ground', run: () => { layer('compare', false); layer('detectors', false); viewFromSite(im.id, 'rubin'); },
        text: () => { const s = BODY_BY_ID.get('rubin')!.geodetic!; const a = altAz(im.dir, s[0], s[1], engine.tt); return `The same patch of sky from Rubin Observatory in Chile at that moment: ${a.alt > 0 ? `${a.alt.toFixed(0)}° above the horizon` : `${(-a.alt).toFixed(0)}° below the horizon, so out of reach`}. A ground telescope has to wait for night, weather and the target to rise; Roman has none of those limits, only the Sun angle.`; } },
      { title: 'How far away', show: ['targets3d', 'lineOfSight'], run: () => { pause(); showInDepth(im.id); },
        text: () => `Seen from the side: the solar system at one end of the line, the target at the other, ${formatDistance(im.distanceKm!)} away (${lightYears(im.distanceKm!)}). Source: ${im.m.curated.distanceSource}.` },
    ],
  };
}

export function allTours(): Tour[] {
  return [powersOfTen, ...MORE_TOURS, sevenMotions, ...useImages.getState().images.filter((i) => i.wcs && i.obs && i.distanceKm).map(imageTour)];
}
/**
 * Put one step of a tour on screen. The first step of a tour remembers the visitor's layers, survey and
 * clock setting; every step then starts from a clean scene with only its own guide lines, and runs.
 */
export function showTourStep(tour: Tour, step: number): void {
  const app = useApp.getState();
  const saved = app.tourSaved ?? { layers: app.savedLayers ?? app.layers, survey: app.survey, autoRate: app.autoRate, rateIndex: app.rateIndex };
  engine.tourTick = null;
  engine.stopAt = null;
  app.set({ tour: { id: tour.id, step }, tourSaved: saved, layers: tourLayers(saved.layers, tour.steps[step].show ?? []), trailOnly: tour.steps[step].trails ?? null, frozen: {}, direction: 1 });
  tour.steps[step].run();
}
export function startTour(id: string): void {
  const tour = allTours().find((t) => t.id === id);
  if (!tour) return;
  showTourStep(tour, 0);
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
  if (!saved) { app.set({ tour: null, trailOnly: null }); return; }
  // In clear view the remembered layers go back under it; otherwise they go straight back on screen.
  app.set({ tour: null, tourSaved: null, trailOnly: null, survey: saved.survey, autoRate: saved.autoRate, rateIndex: saved.rateIndex, ...(app.clearView ? { savedLayers: saved.layers, layers: clearViewLayers(saved.layers, app.clearKeep) } : { layers: saved.layers }) });
}
