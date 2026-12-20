/** The panel beside a planetary system: the star, each planet in plain figures, and what is and is not known. */
import { APP } from '../appMode';
import { closeFacts } from './appSheet';
import { clipOfSubject } from '../capture/clips';
import { useCapture } from '../capture/capture';
import { useEffect } from 'react';
import { planetColor } from '../scene/ExoSystem';
import { habitableZone, luminosity, orbitAu, sizeClass, useSystems, zoneOf, type SystemPlanet, type SystemStar } from '../sky/systems';
import { EXO, leaveSystem, openSystem, setCompare } from '../sky/visit';
import { useHosts } from '../sky/hosts';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { CompareSizes } from './Lineup';

const LY_PER_PC = 3.2616;
const fig = (v: number, digits = 3): string => { const n = Number(v.toPrecision(digits)); return Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(n); };

/** A planet's year in the unit a reader would expect. */
export function formatPeriod(days: number | null): string {
  if (days === null) return 'year not known';
  if (days < 2) return `${fig(days * 24)} hours`;
  if (days < 800) return `${fig(days)} days`;
  return `${fig(days / 365.25)} years`;
}

const ZONE_WORDS = { hot: 'too hot for liquid water', edge: 'at the edge of the habitable zone', inside: 'in the habitable zone', cold: 'too cold for liquid water' } as const;

/** One planet's line of facts, with estimates marked as estimates. */
export function planetFacts(p: SystemPlanet, star: SystemStar): string[] {
  const out: string[] = [], orbit = orbitAu(p, star);
  out.push(p[1] === null ? 'Year not known' : `Year: ${formatPeriod(p[1])}`);
  out.push(orbit ? `Orbit: ${fig(orbit.au)} au${orbit.derived ? ' (worked out from its year)' : ''}` : 'Orbit size not known');
  if (p[6] !== null) out.push(`Width: ${fig(p[6])} × Earth${p[7] ? ' (estimated from its mass)' : ''}`);
  if (p[8] !== null) out.push(`Mass: ${p[9] === 1 ? 'at least ' : ''}${fig(p[8])} × Earth${p[9] === 2 ? ' (estimated from its width)' : ''}`);
  if (p[11] !== null) out.push(`Starlight: ${fig(p[11])} × Earth’s`);
  return out;
}

export function SystemPanel() {
  const name = useSystems((s) => s.open);
  const systems = useSystems((s) => s.systems);
  const methods = useSystems((s) => s.methods);
  const fetched = useSystems((s) => s.fetchedUtc);
  const compare = useSystems((s) => s.compare);
  const focus = useApp((s) => s.focus);
  const capturing = useCapture((c) => c.recording !== null || c.busy);
  useHosts((s) => s.hosts);
  // Going anywhere else closes the system.
  useEffect(() => { if (name && focus !== EXO) leaveSystem(); }, [name, focus]);
  const o = name && systems ? openSystem() : null;
  if (!o) return null;
  const [star, planets] = o.system, hz = habitableZone(star), lum = luminosity(star);
  const unknownPlace = planets.filter((p) => p[5] === null).length;
  return (
    <div className="nightbox systembox panel" role="group" aria-label={`Planetary system of ${o.name}`}>
      <div className="bar"><span>{o.name}</span><button onClick={APP ? closeFacts : leaveSystem} aria-label={APP ? 'Close' : 'Leave this planetary system'} title={APP ? 'Close' : 'Leave'}>×</button></div>
      <p>
        {fig(o.distPc * LY_PER_PC)} light-years away. {star[4] ? `A type ${star[4]} star` : 'A star'}
        {star[0] !== null && `, ${fig(star[0], 3)} K at its surface`}{star[1] !== null && `, ${fig(star[1])} × the Sun’s width`}
        {lum !== null && `, giving ${fig(lum, 2)} × the Sun’s light`}. {planets.length === 1 ? 'One known planet.' : `${planets.length} known planets.`}
      </p>
      <button className="clip-button" disabled={capturing} onClick={() => void clipOfSubject()} title="A 12-second tall video (9:16) that turns half-way round this system, with its name and credits.">Make a clip</button>
      {star[1] !== null && <CompareSizes id={`host:${o.name}`} label="Compare its star with the Sun" />}
      <ol className="system-planets">
        {planets.map((p) => {
          const orbit = orbitAu(p, star), zone = orbit ? zoneOf(orbit.au, hz) : null;
          return (
            <li key={p[0]}>
              <b style={{ color: planetColor(zone) }}>{o.name} {p[0]}</b> <small>{sizeClass(p[6])}{zone ? ` · ${ZONE_WORDS[zone]}` : ''}</small>
              <span>{planetFacts(p, star).join(' · ')}</span>
              <small>Found {p[12] ?? 'in an unlisted year'} by {(methods[p[13]] ?? 'an unlisted method').toLowerCase()}</small>
            </li>
          );
        })}
      </ol>
      <label className="check"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Compare with our solar system (gray rings: our planets’ orbits at the same scale)</label>
      {hz
        ? <p><b style={{ color: '#7dffa8' }}>Green band:</b> the habitable zone, {fig(hz.inner)} to {fig(hz.outer)} au, where a planet like Earth could keep liquid water on its surface. The paler band ({fig(hz.innerWide)} to {fig(hz.outerWide)} au) is the generous version.</p>
        : <p>No habitable zone is drawn: the star’s temperature or brightness is not listed.</p>}
      <div className="badges">
        <Badge kind="simplified" note={`Orbit sizes, shapes and years are the published values. The orbits are drawn flat in one plane; how each is really tilted and turned is mostly not known. Planets are dots, not to scale. ${unknownPlace === 0 ? 'Every planet here crosses in front of its star as seen from Earth, so its place on its orbit is real, to within the error of its measured year.' : unknownPlace === planets.length ? (planets.length === 1 ? 'This planet does not cross in front of its star as seen from Earth, so its place on its orbit is not known; it starts from an arbitrary place.' : 'None of these planets crosses in front of the star as seen from Earth, so their places on their orbits are not known; each starts from an arbitrary place.') : `${planets.length - unknownPlace} of ${planets.length} cross in front of the star as seen from Earth, so their places on their orbits are real; the other ${unknownPlace === 1 ? 'one starts' : `${unknownPlace} start`} from an arbitrary place.`} The system is shown as its light reaches us now.`} />
        {hz && <Badge kind="approximate" note={`Habitable zone by the formula of Kopparapu and others (2014) for a planet of Earth’s mass. It says only where surface water is possible, not that a planet has water, air or life.${hz.outOfRange ? ' This star is outside the range of temperatures the formula was made for (2,600 to 7,200 K); the nearest end of the range was used.' : ''}`} />}
      </div>
      <small>NASA Exoplanet Archive{fetched ? `, read ${fetched.slice(0, 10)}` : ''}.</small>
    </div>
  );
}
