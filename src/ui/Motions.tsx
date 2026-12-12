/** The eight layers of motion: each can be frozen on its own, shown on its own, and explained. */
import { MPC_KM, SUN_VERTICAL_PERIOD_MYR, V_CIRC_KM_S, H0_KM_S_MPC, R0_PC } from '../core/constants';
import { AGE_GYR, GALACTIC_YEAR_MYR, M31_APPROACH_KM_S, SUN_Z_AMPLITUDE_PC } from '../core/galactic';
import { RATES } from '../core/time';
import { raDecToVec } from '../core/frames';
import { DEG } from '../core/vec';
import { engine, enterLook, exitLook, goToTier, setFocus } from '../engine';
import type { MotionKey } from '../ephem/system';
import { useApp, type LayerKey } from '../state/store';
import { Badge } from './Badge';

export interface Motion {
  key: MotionKey; name: string; period: string; rate: string;
  kind: 'real' | 'simplified' | 'schematic';
  explain: () => string;
  note?: string;
  /** Faster layers frozen by "Show", so this one can be seen alone. */
  freeze?: MotionKey[];
  layers?: LayerKey[];
  go: () => void;
}
const hubbleMinutes = () => { const p = engine.system.tles.hubble?.periodDays; return p ? `${(p * 1440).toFixed(0)} minutes` : 'about an hour and a half'; };

export const MOTIONS: Motion[] = [
  { key: 'rotation', name: 'Earth’s spin', period: '23 h 56 min', rate: '1 hour/s', kind: 'real',
    explain: () => 'Earth turns once against the stars every 86,164 seconds, four minutes short of a clock day. The extra four minutes are the catch-up needed because Earth has also moved along its orbit. Ground observatories ride this spin, which is why a target rises and sets for them but not for Roman.',
    note: 'Uses the Earth Rotation Angle. Nutation and polar motion are left out.',
    go: () => goToTier(1) },
  { key: 'orbiters', name: 'Orbits round Earth', period: 'minutes to weeks', rate: '10 min/s', kind: 'real',
    explain: () => `Hubble and the space station circle Earth in ${hubbleMinutes()}, so Earth blocks each target for part of every orbit. TESS and Chandra are on long, stretched orbits lasting days. The Moon takes about a month.`,
    note: 'Hubble and ISS positions are only trustworthy within about two weeks of their orbit data.',
    go: () => { setFocus('earth'); engine.cam.targetDist = 60_000; } },
  { key: 'halo', name: 'Loops round L2', period: 'about half a year', rate: '30 days/s', kind: 'real',
    explain: () => 'Roman, JWST and Euclid do not sit at the L2 point, 1.5 million km beyond Earth. They loop round it, seen here in a frame that turns with the Sun–Earth line so the loop keeps its shape. From there Earth, Moon and Sun stay on one side, which keeps the telescopes cold and the view unobstructed.',
    note: 'Freezing this holds each spacecraft fixed relative to Earth, so it drifts off the L2 line as Earth moves on.',
    layers: ['trails'],
    go: () => goToTier(2) },
  { key: 'helio', name: 'Earth’s year', period: '1 year', rate: '30 days/s', kind: 'real',
    explain: () => 'Roman travels round the Sun with Earth. It may only point between 54° and 126° from the Sun, so the band of sky it can reach sweeps round once a year. Most targets get two observing seasons a year; those near the ecliptic poles can be watched all year.',
    layers: ['forRoman'],
    go: () => goToTier(3) },
  { key: 'precession', name: 'Wobble of Earth’s axis', period: 'about 25,800 years', rate: '1,000 years/s', kind: 'simplified',
    explain: () => 'Earth’s axis slowly traces a cone, so the celestial pole and equator slide against the stars. Coordinates on this map are tied to distant quasars (ICRS) and do not move; what moves is where the pole of the day points. The effect over Roman’s lifetime is far too small to see.',
    note: 'Long-term precession model, valid for many thousands of years each way; the pole is frozen beyond that.',
    freeze: ['rotation', 'orbiters', 'halo', 'helio'], layers: ['equator', 'grid'],
    go: () => goToTier(1) },
  { key: 'stars', name: 'Stars’ own motions', period: 'tens of thousands of years to bend a constellation', rate: '10,000 years/s', kind: 'simplified',
    explain: () => 'Every star is on its own path round the Galaxy, so each drifts against the others. The drift is far too slow to notice in a lifetime, but run the clock 100,000 years and the Plough folds up, Orion’s shoulders slide, and the nearest stars cross whole constellations. What is drawn is each star’s measured motion across the sky and, where it has been measured, toward or away from us, carried forward in a straight line as seen from the Sun.',
    note: 'Straight-line motion only, at the speed measured today (Gaia DR3; the brightest stars from Hipparcos). No star curves round the Galaxy, pairs do not orbit each other, and stars with no measured line-of-sight speed keep their distance. Fair for some hundred thousand years; the stars are held still beyond a million years either way. The Milky Way background does not change.',
    freeze: ['rotation', 'orbiters', 'halo', 'helio', 'precession'], layers: ['constellations', 'starNames'],
    // Look out at the Plough, whose two end stars are leaving the other five.
    go: () => enterLook('earth', raDecToVec(186 * DEG, 56 * DEG), 55) },
  { key: 'galactic', name: 'Sun’s orbit of the Galaxy', period: `about ${Math.round(GALACTIC_YEAR_MYR)} million years`, rate: '10 Myr/s', kind: 'simplified',
    explain: () => `The Sun and everything round it circle the centre of the Milky Way, ${(R0_PC / 1000).toFixed(1)} kpc away, at about ${V_CIRC_KM_S} km/s. One circuit takes roughly ${Math.round(GALACTIC_YEAR_MYR)} million years. On the way the Sun bobs up and down through the disc about every ${SUN_VERTICAL_PERIOD_MYR} million years, reaching roughly ${Math.round(SUN_Z_AMPLITUDE_PC / 10) * 10} pc either side.`,
    note: 'A circle at constant speed plus a sine-wave bob. The Galaxy picture is an illustration and does not turn; nearby stars are carried along with the Sun, though each really follows its own orbit.',
    go: () => goToTier(5) },
  { key: 'expansion', name: 'Beyond the Galaxy', period: 'billions of years', rate: '100 Myr/s', kind: 'schematic',
    explain: () => `Galaxies that are not bound to ours are carried apart as space expands, today at ${H0_KM_S_MPC} km/s for every megaparsec of distance. Run time backward and the galaxy map shrinks toward the Milky Way; the model universe is ${AGE_GYR.toFixed(1)} billion years old. Nearby, gravity wins: the Andromeda galaxy is falling toward us at about ${M31_APPROACH_KM_S.toFixed(0)} km/s.`,
    note: 'The map is scaled as a whole by the standard expansion history; galaxies do not form, cluster or move on their own. Andromeda’s group slides in a straight line at today’s speed, though gravity really speeds it up.',
    go: () => { goToTier(6); engine.cam.targetDist = 700 * MPC_KM; } },
];

export function showMotion(m: Motion): void {
  const app = useApp.getState();
  exitLook();
  // Unfreeze everything, then freeze only what would drown this motion out.
  const frozen: Partial<Record<MotionKey, number>> = {};
  for (const k of m.freeze ?? []) frozen[k] = engine.tt;
  app.set({ frozen, playing: true, direction: 1 });
  for (const l of m.layers ?? []) if (!useApp.getState().layers[l]) app.toggleLayer(l);
  m.go();
  // After the tier jump, so the tier's automatic rate does not override this one.
  queueMicrotask(() => useApp.getState().setRateIndex(RATES.findIndex((r) => r.label === m.rate)));
}

export function Motions() {
  const frozen = useApp((s) => s.frozen);
  const toggle = useApp((s) => s.toggleMotion);
  return (
    <fieldset className="motions">
      {MOTIONS.map((m, i) => (
        <details key={m.key}>
          <summary>
            <input type="checkbox" checked={!(m.key in frozen)} onChange={() => toggle(m.key, engine.tt)} onClick={(e) => e.stopPropagation()} aria-label={`${m.name}: moving`} title="Untick to freeze this motion" />
            <span>{i + 1}. {m.name}</span>
            <small>{m.period}</small>
          </summary>
          <p>{m.explain()}</p>
          <button onClick={() => showMotion(m)}>Show me ({m.rate})</button>
          {m.note && <Badge kind={m.kind === 'real' ? 'simplified' : m.kind} note={m.note} />}
        </details>
      ))}
    </fieldset>
  );
}
