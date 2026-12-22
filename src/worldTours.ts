/**
 * Tours of the places and features beyond Roman's own story: the planets, their moons, the far probes,
 * two black holes, other stars' planets, eclipses, and telescope pictures put side by side.
 * As in moreTours.ts, figures are worked out from the data the view is drawn from when the step is shown;
 * the few fixed facts (dates of launches and discoveries) are long-settled ones.
 */
import { AU_KM, C_KM_S, PC_KM, R_SUN_KM } from './core/constants';
import { formatDistance } from './core/scale';
import { dateToTt } from './core/time';
import { engine, enterLook, exitLook, focusOn, goToLevel, goToTier, setFocus, setTime, zoomToCraft } from './engine';
import { BODY_BY_ID } from './ephem/system';
import { endCompare, selectImage, startCompare } from './images/actions';
import { imageById, telescopeInfo, type SkyImage } from './images/catalog';
import { atClosest, HOLES, horizonKm, SGRA, STARS } from './sky/blackholes';
import { restoreClock, S2, useHole, viewOrbits, visitHole } from './sky/holeVisit';
import { useHosts } from './sky/hosts';
import { SOLAR_PLANETS } from './sky/systems';
import { leaveSystem, openSystem, setCompare, visitSystem } from './sky/visit';
import { useApp } from './state/store';
import { TELESCOPE_INFO } from './telescopes/registry';
import { animate, clock, closeIn, count, date, dist, drift, here, layer, light } from './tourKit';
import { lightYears, type Tour, type TourStep } from './tours';
import { eclipseNow, goToEclipse, phaseWords } from './ui/Eclipses';

const DEG = Math.PI / 180;
const radius = (id: string): number => BODY_BY_ID.get(id)?.radiusKm ?? 0;
/** How many times wider than Earth (or another body) something is. */
const widths = (id: string, than = 'earth'): number => radius(id) / radius(than);
const yearDays = (name: string): number => SOLAR_PLANETS.find((p) => p[0] === name)![2];
const years = (days: number): string => (days / 365.25).toFixed(days > 20_000 ? 0 : 1);
/** Said when a far body's table has not arrived yet, so the step still reads sensibly. */
const waiting = (name: string): string => `${name}’s position has not loaded yet: step back and forward in a moment to fly there. `;
/** Fly to a body and let time run so it turns. */
const fly = (id: string, rate = 1800) => (): void => { exitLook(); focusOn(id); clock(rate); animate(drift(0.03)); };
const fromSun = (id: string): string => `${formatDistance(dist(id, 'sun'))} from the Sun right now, and sunlight takes ${light(dist(id, 'sun'))} to reach it`;

const planets: Tour = {
  id: 'planets', title: 'Grand tour of the planets', blurb: 'Fly to each of the Sun’s planets in turn, drawn where it is today.',
  thumb: '/images/tours/planets.jpg', next: ['lineup', 'tour:moons'],
  steps: [
    { title: 'Eight planets, one star', show: ['orbits'], run: () => { exitLook(); goToLevel(3); clock(2_592_000); animate(drift(0.02)); },
      text: () => `Every planet is drawn where it really is today, and a month is passing each second. Four small rocky planets keep close to the Sun; four giants are spread far out. Neptune, the last, is ${(dist('neptune', 'sun') / dist('earth', 'sun')).toFixed(0)} times as far from the Sun as Earth is.` },
    { title: 'Mercury', run: fly('mercury'),
      text: () => `The smallest planet, ${widths('mercury').toFixed(2)} of Earth’s width, and the fastest: its year lasts ${yearDays('Mercury').toFixed(0)} days. It is ${fromSun('mercury')}. With almost no air to hold heat, its day side bakes and its night side freezes.` },
    { title: 'Venus', run: fly('venus'),
      text: () => `Almost Earth’s twin in size (${widths('venus').toFixed(2)} of its width) and nothing like it otherwise. Its air is carbon dioxide, pressing down about ninety times harder than ours and hot enough to melt lead. Right now it is ${formatDistance(dist('venus', 'earth'))} from Earth.` },
    { title: 'Mars', run: fly('mars'),
      text: () => `About half as wide as Earth (${widths('mars').toFixed(2)}), with a day only a little longer than ours and a year of ${yearDays('Mars').toFixed(0)} days. Mars is ${formatDistance(dist('mars', 'earth'))} from Earth at the moment, so a radio command to a rover there takes ${light(dist('mars', 'earth'))} to arrive.` },
    { title: 'Jupiter', run: fly('jupiter'),
      text: () => `${widths('jupiter').toFixed(1)} Earths wide, and heavier than all the other planets put together. It turns once in under ten hours, which stretches its clouds into bands. The four large moons Galileo found in 1610 circle it. Jupiter is ${fromSun('jupiter')}.` },
    { title: 'Saturn', run: fly('saturn'),
      text: () => `${widths('saturn').toFixed(1)} Earths wide, yet so light for its size that it would float on water. The rings are mostly pieces of water ice, from dust to boulders, each on its own orbit. One year here lasts ${years(yearDays('Saturn'))} of ours. Saturn is ${fromSun('saturn')}.` },
    { title: 'Uranus', run: fly('uranus'),
      text: () => `Uranus spins tipped right over on its side, so each pole in turn has about forty years of sunlight and then forty of darkness. It is ${widths('uranus').toFixed(1)} Earths wide and takes ${years(yearDays('Uranus'))} years to go round the Sun. Only one spacecraft, Voyager 2, has ever visited, in 1986.` },
    { title: 'Neptune', run: fly('neptune'),
      text: () => `The outermost planet: ${fromSun('neptune')}. Its year lasts ${years(yearDays('Neptune'))} of ours, so it has gone round the Sun only once since it was found in 1846. It is ${widths('neptune').toFixed(1)} Earths wide. To see all eight side by side at one scale, try the size line-up next.` },
  ],
};

const moons: Tour = {
  id: 'moons', title: 'Moons and small worlds', blurb: 'From our own Moon to Pluto: seven small worlds, each stranger than the last.',
  thumb: '/images/tours/moons.jpg', next: ['tour:voyagers', 'lineup'],
  steps: [
    { title: 'The Moon', run: fly('moon', 3600),
      text: () => `Our Moon is ${formatDistance(dist('moon', 'earth'))} away right now${phaseWords('moon') ? ` (${phaseWords('moon')!.toLowerCase()} as seen from Earth)` : ''}. It is ${widths('moon').toFixed(2)} of Earth’s width: no other planet has a moon so large compared with itself. It always keeps the same face toward us.` },
    { title: 'Io', run: fly('io'),
      text: () => `${here('io') ? '' : waiting('Io')}Io is the most volcanic place known. Jupiter’s pull squeezes and stretches it on every orbit, less than two days long, and the heat comes out through hundreds of volcanoes. It is about the size of our Moon (${widths('io', 'moon').toFixed(2)} of its width).` },
    { title: 'Europa', run: fly('europa'),
      text: () => `${here('europa') ? '' : waiting('Europa')}Europa is a little smaller than our Moon (${widths('europa', 'moon').toFixed(2)} of its width). Its surface is a cracked shell of ice, and under it lies an ocean of salt water thought to hold about twice as much water as all of Earth’s oceans.` },
    { title: 'Titan', run: fly('titan'),
      text: () => `${here('titan') ? '' : waiting('Titan')}Saturn’s largest moon is wider than the planet Mercury (${widths('titan', 'mercury').toFixed(2)} times). It is the only moon with thick air, and the only place besides Earth with rivers, lakes and seas on its surface; here they are liquid methane and ethane.` },
    { title: 'Triton', run: fly('triton'),
      text: () => `${here('triton') ? '' : waiting('Triton')}Triton goes round Neptune backward, against the planet’s own spin. That suggests it did not form here but was captured from farther out. Voyager 2 saw geysers of nitrogen rising from its frozen surface when it passed in 1989.` },
    { title: 'Pluto and Charon', run: fly('pluto', 21_600),
      text: () => `${here('pluto') ? `Pluto is ${formatDistance(dist('pluto', 'sun'))} from the Sun. ` : waiting('Pluto')}Its moon Charon is half its width (${widths('charon', 'pluto').toFixed(2)}), so large that the two circle a point in the space between them, once every 6.4 days, each always showing the other the same face. New Horizons flew past in 2015.` },
    { title: 'Ceres', run: fly('ceres'),
      text: () => `${here('ceres') ? `Ceres is ${formatDistance(dist('ceres', 'sun'))} from the Sun. ` : waiting('Ceres')}It is the largest thing in the asteroid belt between Mars and Jupiter, ${count(2 * radius('ceres'))} km across, and the only dwarf planet this side of Neptune. The Dawn spacecraft orbited it from 2015 to 2018.` },
  ],
};

/** A probe's speed away, km/s, from two points of its table ten days apart; null without the table. */
function speedKmS(id: string): number | null {
  const t = engine.system.tracks[id], a = t?.positionAt(engine.tt), b = t?.positionAt(engine.tt - 10);
  return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 864_000 : null;
}
/** Stand back far enough to hold the Sun and a far probe in one view. */
const farView = (id: string) => (): void => {
  exitLook(); goToTier(3); setFocus('sun');
  if (here(id)) engine.cam.targetDist = 2.4 * dist(id, 'sun');
  clock(2_592_000); animate(drift(0.03));
};
const probe = (id: string): string => (here(id) ? `It is now ${formatDistance(dist(id, 'sun'))} from the Sun, ${(dist(id, 'sun') / dist('neptune', 'sun')).toFixed(1)} times as far as Neptune, and a radio signal takes ${light(dist(id, 'earth'))} to cross the gap to Earth.` : 'Its position has not loaded yet: step back and forward in a moment.');

const voyagers: Tour = {
  id: 'voyagers', title: 'The farthest things we have sent', blurb: 'Five spacecraft are leaving the solar system for good. See where each one is today.',
  thumb: '/images/tours/voyagers.jpg', next: ['tour:scale', 'tour:other-suns'],
  steps: [
    { title: 'Voyager 1', show: ['orbits'], run: farView('voyager1'),
      text: () => `Voyager 1 left Earth in September 1977, flew past Jupiter and Saturn, and kept going. ${probe('voyager1')} Nothing else people have made is so far away.` },
    { title: 'Voyager 2', show: ['orbits'], run: farView('voyager2'),
      text: () => `Launched a few weeks before its twin, Voyager 2 is the only spacecraft ever to visit Uranus and Neptune. ${probe('voyager2')} It is heading out below the plane of the planets, while Voyager 1 climbs above it.` },
    { title: 'New Horizons', show: ['orbits'], run: farView('newhorizons'),
      text: () => `New Horizons left in January 2006 and reached Pluto in July 2015, giving the first close look at it. ${probe('newhorizons')}` },
    { title: 'The Pioneers', show: ['orbits'], run: farView('pioneer10'),
      text: () => `Pioneer 10, launched in 1972, was the first spacecraft through the asteroid belt and past Jupiter; Pioneer 11 followed and went on to Saturn. Both fell silent long ago, so the places shown are where their paths carry them. ${here('pioneer10') ? `Pioneer 10 is ${formatDistance(dist('pioneer10', 'sun'))} from the Sun${here('pioneer11') ? ` and Pioneer 11 ${formatDistance(dist('pioneer11', 'sun'))}` : ''}.` : ''}` },
    { title: 'And still nowhere near the stars', show: ['planetHosts'], run: () => { exitLook(); clock(null); goToLevel(4); engine.cam.targetDist = 9 * PC_KM; animate(drift(0.05)); },
      text: () => {
        const v = speedKmS('voyager1'), star = 4.25 * 9.4607e12;
        return `Step back until the nearest stars come into view. Voyager 1 has been flying for about half a century${here('voyager1') ? ` and has covered ${light(dist('voyager1', 'sun'))} of light-travel` : ''}; the nearest star is more than four light-years away. ${v ? `At its present ${v.toFixed(0)} km a second it would need about ${count(Math.round(star / v / 31_557_600 / 1000) * 1000)} years to go that far.` : 'At its speed the trip would take tens of thousands of years.'}`;
      } },
  ],
};

let pictureBefore: boolean | null = null;
/** Fly to a hole with the Event Horizon Telescope's picture on or off, remembering how the visitor had it. */
const hole = (id: string, picture: boolean, then?: () => void) => (): void => {
  pictureBefore ??= useHole.getState().picture;
  visitHole(id);
  useHole.setState({ picture });
  then?.();
};
const M87 = HOLES[1];

const blackHoles: Tour = {
  id: 'black-holes', title: 'Two black holes, up close', blurb: 'Fly to the black hole at the center of our Galaxy, then to the first one ever pictured.',
  thumb: '/images/tours/black-holes.jpg', next: ['tour:scale', 'tour:star-life'],
  leave: () => { if (pictureBefore !== null) useHole.setState({ picture: pictureBefore }); pictureBefore = null; restoreClock(); },
  steps: [
    { title: 'The center of the Galaxy', show: ['sunOrbit'], run: () => { exitLook(); clock(null); goToLevel(5); animate(drift(0.04)); },
      text: () => `The Sun is ${lightYears(SGRA.distancePc * PC_KM)} from the center of the Milky Way. That center is hidden from ordinary telescopes by dust, but radio and infrared light get through, and they show something there that is very heavy and very small: ${SGRA.label}.` },
    { title: 'Sagittarius A*', run: hole('sgra', false),
      text: () => `This is the shadow of ${SGRA.where}: ${SGRA.massText} inside a horizon ${formatDistance(2 * horizonKm(SGRA))} across, ${(horizonKm(SGRA) / R_SUN_KM).toFixed(0)} times the width of the Sun. Light passing close is bent round it, which is why the sky behind looks pulled into rings. The view is worked out from the measured mass; no telescope has been this close.` },
    { title: 'Stars in its grip', run: hole('sgra', false, viewOrbits), seconds: 16,
      text: () => `Stand back: these are the measured orbits of ${STARS.length} stars round the black hole, with a year passing each second. The star S2 goes round in ${S2[7]} years, and at its closest it moves at ${((atClosest(S2).speedKmS / C_KM_S) * 100).toFixed(1)}% of the speed of light. Timing these stars is how the black hole was weighed, work that won the 2020 Nobel Prize in Physics.` },
    { title: 'The picture', run: hole('sgra', true),
      text: () => `Laid over the shadow is the real picture, released on ${SGRA.picture.released}. It was made by the Event Horizon Telescope: radio dishes spread across the Earth, working together as one. The bright ring is hot gas swirling in. It measures ${SGRA.ringUas} millionths of an arcsecond across, about the size a doughnut on the Moon would look from Earth.` },
    { title: 'M87*', run: hole('m87star', true),
      text: () => `The first black hole ever pictured, on ${M87.picture.released}: ${M87.massText}, ${lightYears(M87.distancePc * PC_KM)} away in the galaxy Messier 87. It is so heavy that its horizon is ${((2 * horizonKm(M87)) / AU_KM).toFixed(0)} times the Sun–Earth distance across, ${((2 * horizonKm(M87)) / (2 * 30.07 * AU_KM)).toFixed(1)} times the width of Neptune’s orbit. Our whole planetary system would fit inside.` },
  ],
};

const LY_PER_PC = 3.2616;
/** Fly to a star's planets; `then` runs once they are on screen, if the tour is still on the step that asked. */
const system = (name: string, then?: () => void) => (): void => {
  const at = useApp.getState().tour;
  clock(null);
  void visitSystem(name).then((ok) => { const now = useApp.getState().tour; if (ok && then && now?.id === at?.id && now?.step === at?.step) then(); }).catch(() => undefined);
};
/** The open system, if it is the one a step is about. */
const open = (name: string) => { const o = openSystem(); return o?.name === name ? o : null; };
const periods = (o: NonNullable<ReturnType<typeof openSystem>>): number[] => o.system[1].map((p) => p[1]).filter((p): p is number => p !== null).sort((a, b) => a - b);
const loading = 'The planets are loading; they appear in a moment. ';

const otherSuns: Tour = {
  id: 'other-suns', title: 'Planets of other stars', blurb: 'Visit five stars whose planets have been found, and compare them with our own.',
  thumb: '/images/tours/other-suns.jpg', next: ['tour:voyagers', 'tour:scale'],
  leave: () => leaveSystem(),
  steps: [
    { title: 'Stars known to have planets', show: ['planetHosts'], run: () => { exitLook(); clock(null); goToLevel(4); animate(drift(0.05)); },
      text: () => { const m = useHosts.getState().meta; return `Every ringed star here has at least one known planet. ${m ? `The catalog this app carries lists ${count(m.planets)} planets round ${count(m.count)} stars. ` : ''}Until 1995 nobody knew of a single planet round another star like the Sun; now it looks as though most stars have them. The next stops fly to five of these systems.`; } },
    { title: 'TRAPPIST-1', run: system('TRAPPIST-1'),
      text: () => { const o = open('TRAPPIST-1'), p = o ? periods(o) : []; return `${o ? `${o.system[1].length} planets, each about the size of Earth, round a small red star ${(o.distPc * LY_PER_PC).toFixed(0)} light-years away. ${p.length > 1 ? `Their years last from ${p[0].toFixed(1)} to ${p[p.length - 1].toFixed(1)} days. ` : ''}` : loading}The clock is running fast so you can watch them go round. The shaded band is where a planet could be warm enough for liquid water.`; } },
    { title: 'Beside our own planets', run: system('TRAPPIST-1', () => setCompare(true)),
      text: () => { const o = open('TRAPPIST-1'); return `The rings now drawn round the star are the orbits of our own planets at the same scale. ${o ? `The whole TRAPPIST-1 system reaches only ${o.maxAu.toFixed(3)} times the Sun–Earth distance from its star: every one of its planets would fit well inside the orbit of Mercury (${SOLAR_PLANETS[0][1]}).` : loading}` } },
    { title: 'The nearest star', run: system('Proxima Cen'),
      text: () => { const o = open('Proxima Cen'); return `${o ? `Proxima Centauri is the closest star to the Sun, ${(o.distPc * LY_PER_PC).toFixed(2)} light-years away, and it has ${o.system[1].length === 1 ? 'a known planet' : `${o.system[1].length} known planets`}. ` : loading}Even here a radio message would take more than four years each way, and the fastest spacecraft ever launched would need tens of thousands of years to arrive.`; } },
    { title: 'As many planets as the Sun', run: system('KOI-351'),
      text: () => { const o = open('KOI-351'); return `${o ? `Kepler-90 has ${o.system[1].length} known planets, ${o.system[1].length === 8 ? 'as many as the Sun, ' : ''}${count(o.distPc * LY_PER_PC)} light-years away. The whole family lies within ${o.maxAu.toFixed(2)} times the Sun–Earth distance of its star. ` : loading}The planets were found by the tiny dips in the star’s light each time one crossed in front of it.` } },
    { title: 'Where it began', run: system('51 Peg'),
      text: () => { const o = open('51 Peg'), p = o ? periods(o) : []; return `In 1995 a planet was found round this star, 51 Pegasi: the first round a star like the Sun. ${p.length ? `It is a giant that whips round in ${p[0].toFixed(1)} days, far closer in than anyone expected a giant planet to be. ` : loading}The discovery won the 2019 Nobel Prize in Physics, and thousands more have followed.`; } },
  ],
};

const now = (): void => setTime(dateToTt(new Date()));

const eclipses: Tour = {
  id: 'eclipses', title: 'Shadows: the next eclipses', blurb: 'Jump ahead to the next eclipse of the Sun and of the Moon, and see why they are rare.',
  thumb: '/images/tours/eclipses.jpg', next: ['night', 'tour:moons'],
  steps: [
    { title: 'The next eclipse of the Sun', run: () => { exitLook(); now(); goToEclipse('solar', 1); clock(null); },
      text: () => `The clock has jumped ahead to ${date(engine.tt)}, when the Moon next passes between the Sun and Earth. ${eclipseNow().solar ?? ''} The dark smudge on Earth is the Moon’s shadow: anyone standing inside it sees the Sun partly or wholly covered.` },
    { title: 'Watch the shadow cross', seconds: 22, run: () => { exitLook(); now(); if (goToEclipse('solar', 1)) { const t = engine.tt; setTime(t - 0.07); clock(600, t + 0.07); } },
      text: () => `Ten minutes are passing each second. The shadow sweeps across the turning Earth from west to east at well over a thousand kilometers an hour, so no one place stays inside it for more than a few minutes. ${eclipseNow().solar ?? 'Right now the shadow is off the Earth.'}` },
    { title: 'The next eclipse of the Moon', run: () => { exitLook(); now(); goToEclipse('lunar', 1); clock(null); },
      text: () => `Now it is ${date(engine.tt)}, and Earth is between the Sun and the Moon. ${eclipseNow().lunar ?? ''} Unlike an eclipse of the Sun, this one can be seen from the whole night side of Earth at once. When the Moon goes wholly into the shadow it turns red rather than black, lit by every sunrise and sunset round the edge of the Earth.` },
    { title: 'Why not every month?', show: ['orbits', 'eclipticPlane'], run: () => { exitLook(); goToTier(2); setFocus('earth'); engine.cam.targetDist = 1.6e6; clock(86_400); animate(drift(0.03)); },
      text: () => 'The Moon goes round Earth every month, so why is there not an eclipse each time? Its orbit is tilted about five degrees to Earth’s own path round the Sun, shown by the grid. Most months the Moon passes above or below the line from Sun to Earth, and the shadows miss.' },
  ],
};

/** The first of these pictures that the gallery has. */
const first = (ids: string[]): SkyImage | null => { for (const id of ids) { const im = imageById(id); if (im) return im; } return null; };
const summary = (im: SkyImage | null): string => (im?.m.curated.summary ? ` Shown: ${im.title}, from ${telescopeInfo(im.telescope).label}. ${im.m.curated.summary}` : '');
/** Look from Earth at a picture in its place on the sky, opening wide and closing in on it. */
export function lookAtPicture(im: SkyImage | null, wideDeg = 50): void {
  clock(null);
  layer('images', true);
  if (!im) { exitLook(); goToTier(1); return; }
  selectImage(im.id);
  const fit = Math.max(0.05, Math.min(40, (im.sizeRad / DEG) * 1.9));
  // Start wide enough to see where on the sky it is, but never so wide that closing in takes the whole stop.
  const from = Math.max(fit, Math.min(wideDeg, fit * 12));
  enterLook('earth', im.dir, from);
  engine.cam.fov = engine.cam.targetFov = from;
  animate(closeIn(fit, 0.9));
}
const pictureStep = (title: string, ids: string[], say: string): TourStep => ({ title, run: () => lookAtPicture(first(ids)), text: () => say + summary(first(ids)) });

const starLife: Tour = {
  id: 'star-life', title: 'The life of a star, in pictures', blurb: 'From a cold cloud to a supernova, told with seven telescope pictures in their places on the sky.',
  thumb: '/images/tours/star-life.jpg', next: ['tour:many-eyes', 'game'],
  leave: () => selectImage(null),
  steps: [
    pictureStep('A cloud collapses', ['jwst-rho-ophiuchi', 'orion-nebula', 'hubble-orion'], 'Stars begin in cold clouds of gas and dust. Gravity pulls clumps of the cloud together until they are hot and dense enough at the center to shine.'),
    pictureStep('Pillars', ['jwst-pillars', 'hubble-pillars', 'hubble-mystic-mountain'], 'The first stars to light up reshape the cloud that made them. Their light and winds wear it away, and columns are left where denser knots shelter the gas behind them.'),
    pictureStep('A star being born', ['jwst-l1527', 'jwst-hh-211', 'jwst-lynds-483'], 'A newborn star is still gathering gas from a disk round it, and it throws some back out in two narrow jets. Planets form in what is left of the disk.'),
    pictureStep('A young cluster', ['hubble-westerlund-2', 'hubble-ngc-3603', 'spitzer-pleiades'], 'Stars are born in batches. For some millions of years the brothers and sisters stay together as a cluster before they drift apart. The Sun left its own long ago.'),
    pictureStep('A star like the Sun dies gently', ['jwst-southern-ring', 'jwst-ring', 'hubble-helix'], 'After about ten billion years a star like the Sun runs out of fuel. It swells, puffs its outer layers away into space, and leaves a hot core no larger than Earth: a white dwarf.'),
    pictureStep('A heavy star explodes', ['jwst-cassiopeia-a', 'chandra-cassiopeia-a', 'hubble-veil'], 'A star more than about eight times as heavy as the Sun ends differently. Its core collapses in about a second and the rest is blown out as a supernova. The wreckage carries the oxygen, calcium and iron that later stars and planets are made of.'),
    pictureStep('What is left', ['chandra-crab', 'jwst-crab', 'hubble-crab'], 'In the middle of such wreckage there can be a neutron star: more matter than the Sun in a ball the size of a city, spinning many times a second. The gas it stirs up will one day be part of new clouds, and the story starts again.'),
  ],
};

/** Put two pictures of the same sky either side of a dividing line; if they do not overlap, show the second alone. */
const sideBySide = (a: string, b: string) => (): void => {
  clock(null);
  layer('images', true);
  if (engine.cam.mode !== 'look') { exitLook(); goToTier(1); }
  if (!startCompare(a, b)) lookAtPicture(imageById(b) ?? imageById(a), 8);
};
const lightOf = (id: string): string => { const im = imageById(id); return im?.m.curated.summary ? ` ${im.m.curated.summary}` : ''; };

const manyEyes: Tour = {
  id: 'many-eyes', title: 'One nebula, four telescopes', blurb: 'The Crab Nebula in visible light, infrared and X-rays, side by side on the same patch of sky.',
  thumb: '/images/tours/many-eyes.jpg', next: ['tour:wavelengths', 'tour:star-life'],
  leave: () => { endCompare(); selectImage(null); },
  steps: [
    { title: 'A star that exploded in 1054', run: () => { endCompare(); lookAtPicture(imageById('hubble-crab')); },
      text: () => `In the year 1054 skywatchers in China recorded a new star in Taurus, bright enough to see in daylight for weeks. This cloud is what that explosion left behind: the Crab Nebula, still spreading outward. You are seeing it in visible light.${lightOf('hubble-crab')}` },
    { title: 'Infrared: Webb', run: sideBySide('hubble-crab', 'jwst-crab'),
      text: () => `Left of the line is Hubble’s picture; right of it, the same sky from Webb in infrared light. Drag the line to wipe between them.${lightOf('jwst-crab')}` },
    { title: 'X-rays: Chandra', run: sideBySide('hubble-crab', 'chandra-crab'),
      text: () => `Now the right-hand side is Chandra’s X-ray picture. X-rays come only from the most violent places, so the outer cloud vanishes and what remains is the engine at its heart.${lightOf('chandra-crab')}` },
    { title: 'Longer infrared: Spitzer', run: sideBySide('hubble-crab', 'spitzer-crab'),
      text: () => `Spitzer was an earlier infrared telescope with a far smaller mirror than Webb’s (0.85 meters against 6.5), so its view of the same glow is softer.${lightOf('spitzer-crab')} No one kind of light tells the whole story; each telescope adds a layer.` },
    { title: 'Try it on any picture', run: sideBySide('hubble-crab', 'jwst-crab'),
      text: () => 'Many patches of sky in the gallery have been photographed by more than one telescope: Orion, the Pillars of Creation, the Helix, the Sombrero, Cassiopeia A and more. Open any picture’s details and, where another telescope has covered the same sky, a Compare button puts the two side by side like this.' },
  ],
};

/** A telescope's card facts as a sentence or two. */
const facts = (id: string): string => { const t = TELESCOPE_INFO[id]; return t ? `${t.name}. ${t.what} ${t.facts.slice(0, 3).map(([k, v]) => `${k}: ${v}.`).join(' ')}` : ''; };
const craftStep = (id: string, title: string, extra: string): TourStep => ({
  title, show: ['trails'], trails: [id], run: () => { exitLook(); zoomToCraft(id); clock(60); animate(drift(0.06)); },
  text: () => `${facts(id)} ${here(id) ? `Right now it is ${formatDistance(dist(id, 'earth'))} from the center of the Earth. ` : ''}${extra}`,
});

const fleet: Tour = {
  id: 'fleet', title: 'Meet the telescopes', blurb: 'Fly up to seven observatories, each where it really is right now, and learn what it is for.',
  thumb: '/images/tours/fleet.jpg', next: ['tour:why-l2', 'tour:journey'],
  steps: [
    craftStep('hubble', 'Hubble', 'It has been working since 1990, low enough that astronauts could reach and repair it five times.'),
    craftStep('chandra', 'Chandra', 'X-rays do not pass through air, so an X-ray telescope has to be in space. Its long loop carries it a third of the way to the Moon.'),
    craftStep('tess', 'TESS', 'Its orbit keeps time with the Moon: two trips round Earth for each one of the Moon’s.'),
    craftStep('jwst', 'Webb', 'The five-layer sunshield, the size of a tennis court, keeps the mirror cold enough to see faint infrared light.'),
    craftStep('roman', 'Roman', 'Its mirror is the same size as Hubble’s, but each picture covers about a hundred times as much sky.'),
    craftStep('euclid', 'Euclid', 'Like Roman and Webb, it circles the L2 point, 1.5 million km from Earth on the side away from the Sun.'),
    { title: 'Rubin, on the ground', run: () => { exitLook(); focusOn('rubin'); clock(600); animate(drift(0.02)); },
      text: () => `${facts('rubin')} It stands on a mountain in Chile and rides the turning Earth: it must wait for night, for clear weather and for its target to rise. Space telescopes escape all three, at a far higher price.` },
  ],
};

export const WORLD_TOURS: Tour[] = [planets, moons, voyagers, blackHoles, otherSuns, eclipses, starLife, manyEyes, fleet];
