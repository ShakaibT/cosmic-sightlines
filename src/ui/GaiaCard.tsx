import { dateToTt } from '../core/time';
import { motionTime } from '../engine';
import { gaiaFacts, type GaiaStarFacts } from '../gaia/catalog';
import { useGaia } from '../gaia/data';
import { starYears } from '../sky/starMotion';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { useTick } from './hooks';

const LY_PER_PC = 3.2615637769;
const fig = (x: number, digits = 2) => x.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const distance = (pc: number) => `${fig(pc)} pc (${fig(pc * LY_PER_PC, 1)} light-years)`;

/** What kind of measurement stands behind a star, in a few words. */
function notes(f: GaiaStarFacts): string[] {
  const out: string[] = [];
  if (f.binary) out.push(f.recovered ? 'Binary or multiple star: position and motion are those of the pair’s center, taken from Gaia’s binary-star tables.' : 'Binary or multiple star: position and motion are those of the pair’s center.');
  if (f.radialKmS === null) out.push('No radial velocity used, so only its motion across the sky is shown: its distance from the Sun barely changes here.');
  if (f.suspectSpeed) out.push('Speed above 500 km/s, about what it takes to leave the Galaxy. Most likely a wrong radial velocity; treat this star’s motion as suspect.');
  return out;
}

/** The star under the pointer: a line by the pointer. The chosen star: a panel with what Gaia DR4 gives for it. */
export function GaiaCard() {
  const on = useApp((s) => s.layers.gaiaStars);
  const status = useGaia((s) => s.status);
  const error = useGaia((s) => s.error);
  const table = useGaia((s) => s.table);
  const hover = useGaia((s) => s.hover);
  const selected = useGaia((s) => s.selected);
  // The clock moves the stars, so distances are re-read a few times a second.
  useTick(on && (hover || selected !== null) ? 4 : 0.2);
  if (!on) return null;
  if (status === 'loading') return <div className="gaia-tip gaia-status" role="status">Loading Gaia DR4 stars (12 MB)…</div>;
  if (status === 'error') return <div className="gaia-tip gaia-status" role="alert">Gaia DR4 stars could not be loaded: {error}</div>;
  if (!table) return null;
  const years = starYears(motionTime('stars'));
  const h = hover && hover.index < table.n && hover.index !== selected ? gaiaFacts(table, hover.index, years) : null;
  const s = selected !== null && selected < table.n ? gaiaFacts(table, selected, years) : null;
  // More than 50 years from today, the distance shown is no longer today's.
  const moved = Math.abs(years - dateToTt(new Date()) / 365.25) > 50;
  return (
    <>
      {h && hover && (
        <div className="gaia-tip" style={{ left: Math.min(hover.x + 14, window.innerWidth - 250), top: hover.y + 16 }} role="tooltip">
          <b>Gaia DR4 {h.sourceId}</b>
          <span>{fig(h.distancePc)} pc · G {fig(h.g)}</span>
          <small>Click for details</small>
        </div>
      )}
      {s && (
        <div className="nightbox systembox gaiabox panel" role="group" aria-label={`Gaia DR4 star ${s.sourceId}`}>
          <div className="bar"><span>Gaia DR4 star</span><button onClick={() => useGaia.setState({ selected: null })} aria-label="Close star details" title="Close">×</button></div>
          <dl>
            <div><dt>Source ID</dt><dd className="mono">{s.sourceId}</dd></div>
            <div><dt>Distance</dt><dd>{distance(s.distancePc)}{moved && <small>from the Sun, at the date on the clock</small>}</dd></div>
            <div><dt>G magnitude</dt><dd>{fig(s.g)}{Math.abs(s.gThen - s.g) > 0.02 && <small>{fig(s.gThen)} at the date on the clock</small>}</dd></div>
            <div><dt>Absolute G</dt><dd>{fig(s.absG)}</dd></div>
            <div><dt>Color (BP−RP)</dt><dd>{s.bpRp === null ? 'not measured' : fig(s.bpRp)}</dd></div>
            <div><dt>Speed</dt><dd>{fig(s.speedKmS, 1)} km/s relative to the Sun{s.radialKmS !== null && <small>{fig(Math.abs(s.radialKmS), 1)} km/s {s.radialKmS < 0 ? 'toward' : 'away from'} the Sun</small>}</dd></div>
            <div><dt>Parallax / error</dt><dd>{s.parallaxSnr >= 255 ? '255 or more' : s.parallaxSnr}</dd></div>
          </dl>
          {notes(s).map((n) => <p key={n} className={n.startsWith('Speed above') ? 'warn' : 'dim'}>{n}</p>)}
          <div className="badges">
            <Badge kind="simplified" note="Straight-line motion at the velocity measured today. Distance is 1/parallax after Gaia’s zero-point correction, good to 10% or better. Source IDs are Gaia DR4’s and may differ from DR3’s." />
          </div>
          <small>ESA/Gaia/DPAC, Gaia Data Release 4.</small>
        </div>
      )}
    </>
  );
}
