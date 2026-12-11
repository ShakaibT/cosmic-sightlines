import { formatDuration, lightSeconds } from '../core/cosmology';
import { formatDistance } from '../core/scale';
import { ttToDate } from '../core/time';
import { engine } from '../engine';
import { AU_KM, JULIAN_YEAR_DAYS } from '../core/constants';
import { nearestSet, periodDays } from '../ephem/kepler';
import { BODY_BY_ID } from '../ephem/system';
import { useApp } from '../state/store';
import { Badge } from './Badge';

/**
 * What is said about each moon, dwarf planet and probe. Radii and orbital periods are from each body's
 * JPL Horizons data sheet and the probes' notes from their Horizons trajectory descriptions, all read
 * on 2026-12-10. Anything not on those sheets is left out.
 */
const INFO: Record<string, { what: string; facts: [string, string][]; note?: string }> = {
  io: { what: 'Innermost of Jupiter’s four large moons.', facts: [['Mean radius', '1,821 km'], ['Orbits Jupiter in', 'about 1.77 days']] },
  europa: { what: 'Second of Jupiter’s four large moons.', facts: [['Mean radius', '1,561 km'], ['Orbits Jupiter in', 'about 3.55 days']] },
  ganymede: { what: 'Third of Jupiter’s four large moons, and the largest.', facts: [['Mean radius', '2,631 km'], ['Orbits Jupiter in', 'about 7.16 days']] },
  callisto: { what: 'Outermost of Jupiter’s four large moons.', facts: [['Mean radius', '2,410 km'], ['Orbits Jupiter in', 'about 16.69 days']] },
  titan: { what: 'Saturn’s largest moon.', facts: [['Mean radius', '2,575.5 km'], ['Orbits Saturn in', '15.95 days']] },
  iapetus: { what: 'A moon of Saturn on a wide orbit.', facts: [['Radius', '734.5 km'], ['Orbits Saturn in', '79.33 days']] },
  triton: { what: 'Neptune’s largest moon.', facts: [['Mean radius', '1,352.6 km'], ['Orbits Neptune in', '5.88 days']] },
  charon: { what: 'Pluto’s largest moon.', facts: [['Radius', '606 km'], ['Orbits Pluto in', '6.39 days']] },
  pluto: { what: 'Dwarf planet beyond Neptune.', facts: [['Mean radius', '1,188.3 km']] },
  ceres: { what: 'Dwarf planet in the asteroid belt.', facts: [['Radius', '469.7 km']] },
  eris: { what: 'Dwarf planet far beyond Neptune.', facts: [] },
  makemake: { what: 'Dwarf planet beyond Neptune.', facts: [] },
  haumea: { what: 'Dwarf planet beyond Neptune.', facts: [] },
  voyager1: { what: 'Deep-space probe leaving the solar system.', facts: [['Path begins', '5 Sep 1977']], note: 'JPL Horizons: before 1981 the path is a rough mission-design reconstruction; from 1981 it is a 2022 refit of tracking data that ended in 1992, so every later position is a prediction from that fit.' },
  voyager2: { what: 'Deep-space probe leaving the solar system.', facts: [['Path begins', '20 Aug 1977']], note: 'JPL Horizons: before 29 Aug 1989 the path is a rough mission-design reconstruction; after it, a 2022 refit of tracking data from 1989 to 1992, so every later position is a prediction from that fit.' },
  newhorizons: { what: 'Probe that flew past Pluto and Charon.', facts: [['Launched', '19 Jan 2006'], ['Jupiter gravity assist', '28 Feb 2007'], ['Pluto flyby', '14 Jul 2015']] },
  pioneer10: { what: 'Deep-space probe leaving the solar system.', facts: [['Launched', '3 Mar 1972'], ['Closest to Jupiter', '4 Dec 1973'], ['Last full signal', '3 Mar 2002']], note: 'JPL Horizons: the trajectory came from the JPL navigation team; positions after contact was lost are a prediction.' },
  pioneer11: { what: 'Deep-space probe leaving the solar system.', facts: [['Launched', '6 Apr 1973'], ['Science ended', '30 Sep 1995']], note: 'JPL Horizons: the trajectory came from the JPL navigation team; positions after contact was lost are a prediction.' },
  // Comets and asteroids. Sizes are the diameters in JPL's Small-Body Database and the classes its orbit classes (read 2026-12-11);
  // bodies with no diameter there have none here. Orbit figures are worked out from the elements in use.
  halley: { what: 'Periodic comet that returns about every 76 years.', facts: [['Nucleus', 'about 11 km across']] },
  encke: { what: 'Periodic comet with one of the shortest known orbits.', facts: [['Nucleus', 'about 4.8 km across']] },
  chury: { what: 'Periodic comet 67P/Churyumov–Gerasimenko.', facts: [['Nucleus', 'about 3.4 km across']] },
  halebopp: { what: 'Long-period comet, C/1995 O1.', facts: [['Nucleus', '60 km across, give or take 20']] },
  neowise: { what: 'Long-period comet, C/2020 F3.', facts: [] },
  oumuamua: { what: 'The first known visitor from another star. It is on an open path and will not return.', facts: [] },
  borisov: { what: 'The second known visitor from another star, a comet. It is on an open path and will not return.', facts: [] },
  atlas3i: { what: 'The third known visitor from another star, a comet (C/2025 N1). It is on an open path and will not return.', facts: [] },
  vesta: { what: 'Asteroid in the main belt between Mars and Jupiter.', facts: [['Size', '569 × 554 × 453 km']] },
  pallas: { what: 'Asteroid in the main belt between Mars and Jupiter.', facts: [['Diameter', 'about 513 km']] },
  psyche: { what: 'Asteroid in the main belt between Mars and Jupiter.', facts: [['Size', '278 × 238 × 171 km']] },
  eros: { what: 'Near-Earth asteroid (Amor class: it stays outside Earth’s orbit).', facts: [['Size', '34.4 × 11.2 × 11.2 km']] },
  bennu: { what: 'Near-Earth asteroid (Apollo class: its path crosses Earth’s orbit).', facts: [['Diameter', '484 m']] },
  ryugu: { what: 'Near-Earth asteroid (Apollo class: its path crosses Earth’s orbit).', facts: [['Diameter', '896 m']] },
  apophis: { what: 'Near-Earth asteroid that passes close to Earth on 13 April 2029.', facts: [['Diameter', 'about 340 m'], ['2029 pass', '38,011 km from Earth’s centre']], note: 'JPL’s close-approach table gives the 13 April 2029 pass as 38,011 km from Earth’s centre at 21:46. Here the asteroid follows a Sun-only orbit that switches from the before-pass orbit to the after-pass orbit on that day, so for a few days either side of the pass its distance from Earth can be wrong by tens of thousands of km (about 61,000 km is shown at the moment of the real 38,011 km pass).' },
};
export const hasFarBodyCard = (id: string): boolean => id in INFO;

const day = (tt: number): string => ttToDate(tt)?.toISOString().slice(0, 10) ?? '';

/** Details for a focused moon, dwarf planet or deep-space probe. */
const LOCKED_NOTE = ' It is drawn with one face always to its partner and its pole square to its orbit; the real slight rocking is left out.';
/** What each surface map is, and what it leaves out. */
const MAP_NOTE: Record<string, string> = {
  io: 'Surface: a real colour map from Galileo and Voyager pictures (USGS).' + LOCKED_NOTE,
  europa: 'Surface: a real map from Galileo and Voyager pictures (USGS). It is black and white because no colour map of the whole moon exists; ground never photographed is black.' + LOCKED_NOTE,
  ganymede: 'Surface: a real colour map from Galileo and Voyager pictures (USGS); ground never photographed is black.' + LOCKED_NOTE,
  callisto: 'Surface: a real map from Galileo and Voyager pictures (USGS), black and white; ground never photographed is black.' + LOCKED_NOTE,
  titan: 'Surface: a real map made by Cassini in infrared light that passes through the haze, so it is black and white. To the eye Titan is a featureless orange ball of haze; the haze is not drawn.' + LOCKED_NOTE,
  iapetus: 'Surface: a real map from Cassini and Voyager pictures (USGS), black and white.' + LOCKED_NOTE,
  triton: 'Surface: a real colour map from Voyager 2, the only spacecraft to visit. The northern part was in darkness then and has never been seen, so it is black.' + LOCKED_NOTE,
  pluto: 'Surface: a real colour map from New Horizons. The far south was in darkness at the 2015 flyby and has never been seen, so it is black; the side that faced away is blurry.' + LOCKED_NOTE,
  charon: 'Surface: a real map from New Horizons, black and white. The far south has never been seen, so it is black.' + LOCKED_NOTE,
  ceres: 'Surface: a real map from the Dawn spacecraft, black and white. Its spin follows the published rotation and matches JPL Horizons to about 1 degree.',
};

export function FarBodyCard({ id }: { id: string }) {
  const info = INFO[id], body = BODY_BY_ID.get(id)!;
  const sys = engine.system, track = sys.tracks[id];
  const fetched = useApp((s) => s.smallBodiesFetchedUtc);
  const orbit = sys.orbits[id], set = orbit ? nearestSet(orbit.sets, engine.tt) : null, period = set ? periodDays(set) : null;
  const dEarth = sys.distance(id, 'earth'), parent = body.kind === 'moon' ? BODY_BY_ID.get(body.parent!)! : null;
  return (
    <section className="card">
      <h3 style={{ color: body.color }}>{body.label}</h3>
      <p>{info.what}</p>
      <dl>
        {info.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        {set && <div><dt>Closest to the Sun</dt><dd>{(set[2] / AU_KM).toFixed(2)} AU, on {day(set[6])}</dd></div>}
        {set && <div><dt>One orbit takes</dt><dd>{period ? (period > 3 * JULIAN_YEAR_DAYS ? `${Math.round(period / JULIAN_YEAR_DAYS).toLocaleString('en-US')} years` : `${(period / JULIAN_YEAR_DAYS).toFixed(2)} years`) : 'It never comes back'}</dd></div>}
      </dl>
      <h4>Right now</h4>
      <dl>
        {parent && <div><dt>From {parent.label}’s centre</dt><dd>{formatDistance(sys.distance(id, parent.id))}</dd></div>}
        <div><dt>From the Sun</dt><dd>{formatDistance(sys.distance(id, 'sun'))}</dd></div>
        <div><dt>From Earth</dt><dd>{formatDistance(dEarth)}</dd></div>
        <div><dt>{body.kind === 'probe' ? 'Signal to Earth' : 'Light to Earth'}</dt><dd>{formatDuration(lightSeconds(dEarth))}</dd></div>
      </dl>
      <div className="badges">
        {track && <Badge kind="simplified" note={`Position: JPL Horizons table (object ${track.meta.horizonsId.replace(';', '')}), fetched ${track.meta.fetchedUtc.slice(0, 10)}, covering ${day(track.start)} to ${day(track.end)}; outside those dates it is hidden. Points are ${track.meta.segments.at(-1)!.stepDays >= 1 ? `${track.meta.segments.at(-1)!.stepDays} days` : `${track.meta.segments.at(-1)!.stepDays * 24} hours`} apart and joined by a smooth curve.`} />}
        {orbit && set && <Badge kind="simplified" note={`Position: a Sun-only orbit from JPL Horizons orbital elements (object ${orbit.horizonsId.replace('DES=', '').replace(';CAP', '')}) for ${day(set[0])}, the nearest of ${orbit.sets.length} sets two years apart from 1950 to 2100${fetched ? `, fetched ${fetched.slice(0, 10)}` : ''}. The pull of the planets between sets is left out: a year from a set, the position was within 0.4% of the distance from the Sun at every date checked against Horizons. Before 1950 and after 2100 it drifts further.`} />}
        {orbit && <Badge kind="simplified" note={`Shown as a point: no shape${body.kind === 'comet' ? ', glow or tail' : ''} is drawn.`} />}
        {body.source === 'jupiterMoons' && <Badge kind="simplified" note="Position: the L1.2 theory of Jupiter’s moons (Lainey, Duriez and Vienne, IMCCE) as implemented in astronomy-engine." />}
        {info.note && <Badge kind="prediction" note={info.note} />}
        {orbit ? null : body.texture ? <Badge kind="simplified" note={MAP_NOTE[body.id]} /> : <Badge kind="simplified" note={body.kind === 'probe' ? 'The 3D model is a real NASA model at true size, lit by the Sun at full strength (out there sunlight is really thousands of times fainter). Its attitude is simplified: the dish is kept on Earth, the turn about that line is arbitrary, and it does not spin.' : 'Shown as a dot. No spacecraft has visited it, so no picture of its surface exists, and none is invented here.'} />}
      </div>
    </section>
  );
}
