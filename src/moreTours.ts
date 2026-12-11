/**
 * More guided tours. Every number in the step text is worked out from the same data the view is drawn from
 * (trajectories, pointing logs, catalogues) at the moment the step is shown, so nothing here can drift from
 * what is on screen; where the data has not loaded the sentence that needs it is left out.
 */
import { GPC_KM, KPC_KM, OBSERVABLE_RADIUS_GPC, PC_KM, R0_PC } from './core/constants';
import { formatDuration, lightSeconds } from './core/cosmology';
import { raDecToVec } from './core/frames';
import { formatDistance } from './core/scale';
import { formatInstant } from './core/time';
import { DEG } from './core/vec';
import { engine, enterLook, exitLook, goToLevel, goToTier, lookToward, setFocus, setTime, zoomToCraft } from './engine';
import { imageById, mjdUtcToTt } from './images/catalog';
import { useGalaxies } from './sky/galaxies';
import { hostDistancePc, useHosts } from './sky/hosts';
import { SURVEYS, type SurveyId } from './sky/surveys';
import { nearestRateIndex, useApp } from './state/store';
import { ensurePointing, pointingAt, pointingByIndex, pointingLog, prettyTarget, ttToMjdUtc, type Pointing } from './telescopes/history';
import { angleBetween } from './core/vec';
import { earthBlockedRadiusDeg, ROMAN_FIELD_OF_REGARD, skyFraction } from './telescopes/pointing';
import type { Tour } from './tours';

/** Run the clock at a rate (simulated seconds per second), optionally stopping at a time; null pauses it. */
const clock = (rate: number | null, until: number | null = null) => {
  const app = useApp.getState();
  engine.stopAt = until;
  if (rate === null) app.set({ playing: false });
  else { app.setRateIndex(nearestRateIndex(rate)); app.set({ playing: true, direction: 1 }); }
};
/** Per-frame camera moves for the step on screen. */
const animate = (...moves: ((dt: number) => void)[]) => { engine.tourTick = (dt) => { for (const m of moves) m(dt); }; };
/** Turn slowly round the thing in focus, so a scene with nothing else moving still has depth. */
const drift = (radPerSec = 0.03) => (dt: number) => { if (engine.cam.mode === 'orbit' && !engine.cam.lookTarget) engine.cam.az += radPerSec * dt; };
/** Keep the camera far enough back to hold Earth and a receding spacecraft in one view. */
const keepInView = (id: string, factor: number, minKm: number, maxKm: number) => () => {
  if (engine.system.status.available[id]) engine.cam.targetDist = Math.max(minKm, Math.min(maxKm, engine.system.distance(id, 'earth') * factor));
};
const light = (km: number): string => formatDuration(lightSeconds(km));
const date = (tt: number): string => formatInstant(tt).slice(0, 10);
const dist = (a: string, b: string): number => engine.system.distance(a, b);

/** Days after the start of Roman's trajectory at which it first passes a distance from Earth (km); null if never in the table. */
export function daysToReach(km: number): number | null {
  const track = engine.system.roman;
  if (!track) return null;
  for (let d = 0; d < 400; d += 0.25) {
    const p = track.positionAt(track.start + d);
    if (!p) return null;
    if (Math.hypot(p[0], p[1], p[2]) >= km) return d;
  }
  return null;
}

/**
 * Play a stretch of Roman's trip out: the clock starts `from` days into its trajectory and runs at `rate`
 * until `to` days, with Earth in focus. Without the trajectory the view is set up and the clock left alone.
 */
function flyRoman(from: number, to: number, rate: number): void {
  const track = engine.system.roman;
  exitLook();
  setFocus('earth');
  if (!track) { clock(null); return; }
  setTime(Math.min(track.end, track.start + from));
  clock(rate, Math.min(track.end, track.start + to));
}
const romanNow = (): string => (engine.system.status.available.roman ? formatDistance(dist('roman', 'earth')) : '');
const sinceStart = (): string => {
  const t = engine.system.roman;
  if (!t) return '';
  const d = engine.tt - t.start;
  return d < 2 ? `${Math.max(0, Math.round(d * 24))} hours` : `${d.toFixed(0)} days`;
};

const journey: Tour = {
  id: 'journey', title: 'Roman’s journey to L2', blurb: 'Watch Roman leave Earth, pass the Moon’s distance and settle into its loop 1.5 million km away.',
  steps: [
    { title: 'Leaving Earth', show: ['trails'], trails: ['roman'], seconds: 24,
      run: () => { flyRoman(0.02, 1, 3600); engine.cam.dist = engine.cam.targetDist = 6e4; animate(keepInView('roman', 2.6, 6e4, 2e6)); },
      text: () => { const t = engine.system.roman; return `Roman’s published path begins on ${t ? date(t.start) : 'launch day'}, and the clock is running at an hour a second. ${romanNow() ? `${sinceStart()} in, Roman is ${romanNow()} from Earth’s centre.` : ''} It does not go into orbit round Earth at all: it is thrown straight out toward a point far beyond the Moon.`; } },
    { title: 'Past the Moon’s distance', show: ['trails', 'orbits'], trails: ['roman'], seconds: 14,
      run: () => { flyRoman(1, 4, 21_600); animate(keepInView('roman', 2.6, 6e5, 2.2e6)); },
      text: () => { const d = daysToReach(384_400); return `${romanNow() ? `Now ${sinceStart()} in and ${romanNow()} out.` : ''} The ring is the Moon’s orbit, 384,400 km from Earth${d !== null ? `; Roman crosses that distance after ${d.toFixed(1)} days` : ''}. It is coasting: the rocket has done its work and Earth’s pull slows it all the way out.`; } },
    { title: 'The long coast', show: ['trails', 'orbits'], trails: ['roman'], seconds: 17,
      run: () => { flyRoman(4, 19.5, 86_400); animate(keepInView('roman', 2.4, 1.5e6, 4.5e6), drift(0.02)); },
      text: () => `${romanNow() ? `${sinceStart()} in, ${romanNow()} from Earth, a day passing each second.` : ''} Roman is heading for L2, a point on the far side of Earth from the Sun where a spacecraft can keep pace with Earth as both go round the Sun.` },
    { title: 'Arriving', show: ['trails', 'haloFrame'], trails: ['roman'], seconds: 14,
      run: () => { flyRoman(19, 110, 604_800); engine.cam.targetDist = 4.5e6; animate(drift(0.03)); },
      text: () => { const d = daysToReach(1.2e6); return `${d !== null ? `About ${Math.round(d)} days after the start Roman is 1.2 million km out` : 'About three weeks out Roman is over a million km away'} and curving into its loop round L2${romanNow() ? ` (now ${romanNow()} from Earth)` : ''}. Light, and every radio command, takes about ${light(1.5e6)} to cross the gap.`; } },
    { title: 'A loop that never closes', show: ['trails', 'haloFrame'], trails: ['roman'], seconds: 20,
      run: () => { flyRoman(110, 650, 2_592_000); engine.cam.targetDist = 4.5e6; animate(drift(0.04)); },
      text: () => 'The clock is now running at a month a second. Roman circles the empty L2 point about twice a year. The orbit is not stable: left alone the spacecraft would slowly drift away, so it has to be nudged back from time to time. The loop drawn here is in a frame that turns with Earth, so it holds its shape while Earth carries it round the Sun.' },
  ],
};

const whyL2: Tour = {
  id: 'why-l2', title: 'Why L2?', blurb: 'What a telescope gains by flying four times farther away than the Moon.',
  steps: [
    { title: 'Hubble’s problem', show: ['hubbleSky', 'trails'], trails: ['hubble'],
      run: () => { exitLook(); setFocus('earth'); engine.cam.targetDist = 3.2e4; clock(600); animate(drift(0.02)); },
      text: () => { const r = engine.system.status.available.hubble ? dist('hubble', 'earth') : null; return `Ten minutes are passing each second. Hubble flies so low that Earth is a wall across its sky${r ? `: from ${formatDistance(r)} from Earth’s centre, the planet covers a disc ${Math.round(2 * earthBlockedRadiusDeg(r))}° wide` : ''}. The shaded zone is the sky Earth hides, and it swings right round with Hubble every orbit, about an hour and a half.`; } },
    { title: 'Step out to L2', show: ['trails', 'haloFrame'], trails: ['roman', 'jwst', 'euclid'],
      run: () => { exitLook(); goToTier(2); clock(86_400); animate(drift(0.03)); },
      text: () => `Roman, Webb and Euclid fly round L2 instead, ${formatDistance(dist('sel2', 'earth'))} from Earth on the side away from the Sun. Out there Earth is a small disc, and nothing blocks the view for long.` },
    { title: 'Sun, Earth and Moon all on one side', show: ['trails'], trails: ['roman'],
      run: () => { exitLook(); clock(21_600); if (engine.system.status.available.roman) { setFocus('roman'); engine.cam.targetDist = 4e6; } animate(drift(0.05)); },
      text: () => { const sys = engine.system; if (!sys.status.available.roman) return 'From L2 the Sun, Earth and Moon all sit in the same part of the sky, so one sunshield can block the heat and light of all three.'; const a = angleBetween(sys.graph.relative('sun', 'roman'), sys.graph.relative('earth', 'roman')) / DEG; return `From Roman right now the Sun and Earth are ${a.toFixed(0)}° apart in the sky, and the Moon is never far from Earth. One sunshield can keep the heat and glare of all three off the telescope, which is what lets it stay cold and steady.`; } },
    { title: 'What the shield costs', show: ['forRoman', 'trails'], trails: ['roman'],
      run: () => { exitLook(); goToTier(2); clock(604_800); animate(drift(0.02)); },
      text: () => `Keeping the shield to the Sun limits where Roman can point: between ${ROMAN_FIELD_OF_REGARD.min}° and ${ROMAN_FIELD_OF_REGARD.max}° from the Sun, the band shown. That is ${(skyFraction(ROMAN_FIELD_OF_REGARD) * 100).toFixed(0)}% of the sky at any moment.` },
    { title: 'The whole sky, given a year', show: ['forRoman', 'trails', 'ecliptic'], trails: ['roman'],
      run: () => { exitLook(); goToTier(2); clock(2_592_000); },
      text: () => 'A month is now passing each second, and the band sweeps round the sky as Earth and Roman go round the Sun. Over a year every direction comes into reach, and the regions near the poles of Earth’s orbit can be watched without a break.' },
  ],
};

/** The pointings of Roman's log that began in the 24 hours from `tt`. */
export function pointingsInDay(tt: number): Pointing[] {
  const log = pointingLog('roman');
  if (!log) return [];
  const from = ttToMjdUtc(tt), out: Pointing[] = [];
  for (let i = 0; i < log.n; i++) {
    const p = pointingByIndex(log, i);
    if (p.startMjd >= from + 1) break;
    if (p.startMjd >= from) out.push(p);
  }
  return out;
}
/** The UTC day (as a whole MJD) on which the most pointings of a log began; null for an empty log. */
export function busiestDay(startsMjd: number[]): number | null {
  const count = new Map<number, number>();
  let best: number | null = null;
  for (const m of startsMjd) {
    const d = Math.floor(m), n = (count.get(d) ?? 0) + 1;
    count.set(d, n);
    if (best === null || n > count.get(best)!) best = d;
  }
  return best;
}
let dayFor: { n: number; tt: number } | null = null;
/** The day the tour follows: the busiest day in Roman's log, or (until the log has loaded) a day two months into its trajectory. */
function workingDay(): number {
  const log = pointingLog('roman');
  if (!log || !log.n) return (engine.system.roman?.start ?? 0) + 60;
  if (dayFor?.n !== log.n) {
    const starts: number[] = [];
    for (let i = 0; i < log.n; i++) starts.push(pointingByIndex(log, i).startMjd);
    dayFor = { n: log.n, tt: mjdUtcToTt(busiestDay(starts)!) };
  }
  return dayFor.tt;
}
const namesOf = (list: Pointing[]): string[] => [...new Set(list.map((p) => prettyTarget(p.name)).filter(Boolean))];

const romanDay: Tour = {
  id: 'roman-day', title: 'A day in Roman’s orbit', blurb: 'One real day from the observation log: where Roman pointed, and how it turned.',
  steps: [
    { title: 'A day from the log', run: () => { ensurePointing('roman'); exitLook(); setTime(workingDay()); zoomToCraft('roman'); clock(600, workingDay() + 1); animate(drift(0.04)); },
      text: () => { const list = pointingsInDay(workingDay()), names = namesOf(list); return `This is ${date(workingDay())}${list.length ? ', the busiest day in Roman’s observation log so far' : ''}. ${list.length ? `The public archive records ${list.length} separate pointings by Roman in these 24 hours${names.length ? `, on ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and others' : ''}` : ''}.` : 'Roman’s observation log has not loaded yet; step back and forward in a moment.'} Ten minutes are passing each second, and the model turns to face each place the log says the telescope looked.`; } },
    { title: 'Turn, settle, expose', run: () => { exitLook(); setTime(workingDay()); zoomToCraft('roman'); clock(3600, workingDay() + 1); animate(drift(-0.03)); }, seconds: 24,
      text: () => 'The same day again at an hour a second. Each small turn of the model is a real change of target from the log. Between turns the telescope holds still while its 18 detectors collect light. The log records where Roman pointed but not how it was rolled about that line, so the roll of the model is a convention, not a record.' },
    { title: 'What it saw', seconds: 24,
      run: () => {
        const p = pointingsInDay(workingDay())[0];
        setTime(workingDay());
        if (!p || !engine.system.status.available.roman) { clock(null); return; }
        enterLook('roman', p.dir, 40);
        clock(3600, workingDay() + 1);
        // The view swings to each new pointing as the log reaches it.
        let shown = p.index;
        animate(() => { const log = pointingLog('roman'), now = log ? pointingAt(log, ttToMjdUtc(engine.tt)) : null; if (now && now.index !== shown) { shown = now.index; lookToward(now.dir); } });
      },
      text: () => { const log = pointingLog('roman'), p = log ? pointingAt(log, ttToMjdUtc(engine.tt)) ?? pointingsInDay(workingDay())[0] : null; return p ? `You are at Roman, looking where it looked, and the view swings each time the log moves to a new pointing. Right now: ${prettyTarget(p.name) ? `${prettyTarget(p.name)}, ` : ''}right ascension ${(p.raDeg / 15).toFixed(2)} h, declination ${p.decDeg.toFixed(1)}°. Each frame covers a patch of sky wider than the full Moon.` : 'With the observation log loaded, this step looks along each of Roman’s pointings of the day in turn.'; } },
    { title: 'Meanwhile, the orbit', show: ['trails', 'haloFrame'], trails: ['roman'], run: () => { exitLook(); setTime(workingDay()); goToTier(2); clock(604_800); animate(drift(0.03)); },
      text: () => `${engine.system.status.available.roman ? `Roman is ${formatDistance(dist('roman', 'earth'))} from Earth.` : ''} In one day it moves only a little along its loop round L2. A week is now passing each second: one trip round the loop takes about half a year, so a day of observing is a short step on a very long circuit.` },
  ],
};

const scale: Tour = {
  id: 'scale', title: 'How far is far? Distances by light', blurb: 'From the Moon to the edge of the visible universe, measured by how long light takes.',
  steps: [
    { title: 'The Moon: about a second', show: ['orbits'], run: () => { exitLook(); goToTier(2); setFocus('earth'); engine.cam.targetDist = 1.4e6; clock(86_400); animate(drift(0.02)); },
      text: () => `The Moon is ${formatDistance(dist('moon', 'earth'))} away right now. Light crosses that in ${light(dist('moon', 'earth'))}. Every picture of the Moon shows it as it was that long ago.` },
    { title: 'The Sun: eight minutes', show: ['orbits'], run: () => { exitLook(); goToLevel(3); clock(604_800); animate(drift(0.02)); },
      text: () => `Sunlight reaching Earth now left the Sun ${light(dist('sun', 'earth'))} ago. Light from the Sun takes ${light(dist('neptune', 'sun'))} to reach Neptune, the outermost planet.` },
    { title: 'Voyager 1: about a day', show: ['orbits'], run: () => { exitLook(); if (engine.system.status.available.voyager1) { goToTier(3); setFocus('sun'); engine.cam.targetDist = 2.4 * dist('voyager1', 'sun'); } else goToLevel(3); clock(2_592_000); animate(drift(0.03)); },
      text: () => (engine.system.status.available.voyager1 ? `Voyager 1, launched in 1977, is the most distant thing people have built: ${formatDistance(dist('voyager1', 'earth'))} away. A radio signal from it takes ${light(dist('voyager1', 'earth'))} to arrive.` : 'Voyager 1, launched in 1977, is the most distant thing people have built. Its position has not loaded yet.') },
    { title: 'The nearest stars: years', show: ['planetHosts'], run: () => { exitLook(); clock(null); goToLevel(4); engine.cam.targetDist = 9 * PC_KM; animate(drift(0.05)); },
      text: () => { const h = useHosts.getState().hosts[0]; return `${h ? `The nearest star with known planets, ${h[0]}, is ${(hostDistancePc(h) * 3.2616).toFixed(1)} light-years away.` : 'The nearest stars are a little over four light-years away.'} The ringed stars are ones known to have planets. Even the nearest is about ${h ? (Math.round((hostDistancePc(h) * PC_KM) / dist('neptune', 'sun') / 100) * 100).toLocaleString('en-US') : '9,000'} times farther than Neptune is from the Sun.`; } },
    { title: 'The Galaxy: tens of thousands of years', run: () => { exitLook(); clock(null); goToLevel(5); animate(drift(0.04)); }, show: ['sunOrbit'],
      text: () => `Light from the centre of the Milky Way takes about ${Math.round((R0_PC * 3.2616) / 1000)},000 years to reach us. What we see there now happened before farming began.` },
    { title: 'Other galaxies: millions of years', run: () => { exitLook(); clock(null); goToLevel(6); animate(drift(0.04)); },
      text: () => { const m31 = useGalaxies.getState().local.find((g) => g.name === 'Andromeda'); return `${m31 ? `The Andromeda galaxy, the nearest large one, is ${((m31.distKpc * KPC_KM) / PC_KM * 3.2616 / 1e6).toFixed(1)} million light-years away.` : 'The Andromeda galaxy, the nearest large one, is a few million light-years away.'} Its light set out long before there were people to see it.`; } },
    { title: 'The edge of what can be seen', run: () => { exitLook(); clock(null); goToLevel(8); animate(drift(0.04)); },
      text: () => `The oldest light there is, the microwave background, has been travelling for nearly the whole age of the universe. Space has stretched while it travelled, so the place it came from is now about ${Math.round(OBSERVABLE_RADIUS_GPC * GPC_KM / PC_KM * 3.2616 / 1e9)} billion light-years away. Beyond that sphere, light has not had time to reach us.` },
  ],
};

/** Orion Nebula (M42), ICRS: right ascension 83.82 deg, declination -5.39 deg (the same position the gallery image is placed at). */
const ORION = raDecToVec(83.82 * DEG, -5.39 * DEG);
const WAVE_STEPS: [SurveyId, string][] = [['dss', 'Visible light'], ['twomass', 'Near-infrared'], ['iris', 'Far-infrared'], ['rass', 'X-rays']];
/** Look at Orion from Earth in one survey and close in slowly, so each kind of light opens wide and ends on the nebula. */
const lookAtOrion = (id: SurveyId) => {
  clock(null);
  useApp.getState().setSurvey(id);
  enterLook('earth', imageById('orion')?.dir ?? ORION, 45);
  engine.cam.fov = engine.cam.targetFov = 45;
  animate((dt) => { if (engine.cam.mode === 'look' && engine.cam.targetFov > 14) engine.cam.targetFov *= 1 - 0.06 * dt; });
};

const wavelengths: Tour = {
  id: 'wavelengths', title: 'One patch of sky, four kinds of light', blurb: 'Orion in visible light, two kinds of infrared and X-rays.',
  steps: [
    ...WAVE_STEPS.map(([id, name]) => ({
      title: `${name}: ${SURVEYS[id].label}`, run: () => lookAtOrion(id),
      text: () => `You are looking from Earth toward Orion in ${SURVEYS[id].range}. ${SURVEYS[id].caption}`,
    })),
    { title: 'Why telescopes specialise', run: () => lookAtOrion('twomass'),
      text: () => 'No one telescope sees all of this. Hubble works mostly in visible light, Webb and Roman in infrared, which passes through dust far better and is where the light of the most distant galaxies ends up after space has stretched it. Use the Survey sky control to try the other six kinds of light.' },
  ],
};

export const MORE_TOURS: Tour[] = [journey, whyL2, romanDay, scale, wavelengths];
