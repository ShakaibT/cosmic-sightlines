/**
 * The redesign's sense of a journey: a rail of the eight zoom levels down the edge of the view, a title
 * that fades over the view on arriving at each, and a slow turn of the opening view until it is touched.
 */
import { holeById, isHole } from '../sky/blackholes';
import { wideLevel } from '../sky/holeVisit';
import { useEffect } from 'react';
import { ZOOM_LEVELS } from '../core/scale';
import { engine, goToLevel } from '../engine';
import { useApp } from '../state/store';
import { useImages } from '../images/catalog';
import { runIdea, suggest, today, useDiscover } from '../discover';

/** One line for each level, shown under its title. */
const LINES = [
  'Home. Hubble and the space station circle a few hundred kilometers up.',
  'A million and a half kilometers out, where Webb, Roman and Euclid keep station.',
  'Eight planets around one star. Light takes hours to cross it.',
  'The nearest stars, each at its measured distance.',
  'Our galaxy: hundreds of billions of suns, and ours is one of them.',
  'Andromeda, Triangulum and dozens of dwarf galaxies, bound together by gravity.',
  'Galaxies gathered into walls and threads, hundreds of millions of light-years long.',
  'As far as light has had time to reach us.',
];

/** The eight levels, farthest at the top; the next one out is a single click away. */
export function ScaleRail() {
  const at = useApp((s) => s.level), hole = useApp((s) => holeById(s.focus)), away = !!hole && at <= 4;
  // Close to a black hole none of the levels near home is where the visitor is.
  const level = away ? 0 : at;
  const next = away ? ZOOM_LEVELS[wideLevel(hole!) - 1] : level < ZOOM_LEVELS.length ? ZOOM_LEVELS[level] : null;
  return (
    <nav className="rail" aria-label="Zoom levels, from Earth to the observable universe">
      <ol>
        {[...ZOOM_LEVELS].reverse().map((l) => (
          <li key={l.index}>
            <button className={l.index === level ? 'here' : ''} aria-current={l.index === level ? 'step' : undefined} onClick={() => goToLevel(l.index)} title={`${l.name}: ${l.blurb} (${l.index})`}>
              <i aria-hidden="true" /><span>{l.name}</span>
            </button>
          </li>
        ))}
      </ol>
      <button className="rail-next" onClick={() => goToLevel(next ? next.index : 1)}>
        {next ? <><b>↑</b> Keep going<em>{next.name}</em></> : <><b>↓</b> Back home<em>Earth</em></>}
      </button>
      <TryNext />
    </nav>
  );
}

/**
 * One thing to try, chosen to suit what is on screen: a tour, another way of looking, a place. A single quiet
 * line; "another" turns to the next idea, and Settings can switch the line off.
 */
export function TryNext() {
  const on = useDiscover((s) => s.on), turn = useDiscover((s) => s.turn);
  const level = useApp((s) => s.level), focus = useApp((s) => s.focus), picture = useImages((s) => s.selected);
  useImages((s) => s.images);
  if (!on) return null;
  const idea = suggest({ level, focus, picture }, today() + turn)[0];
  if (!idea) return null;
  return (
    <div className="try" key={idea.id}>
      <button className="try-go" onClick={() => runIdea(idea.id)} title={idea.note}><b>✦</b> Try<em>{idea.title}</em></button>
      <button className="try-more" onClick={() => useDiscover.setState({ turn: turn + 1 })} title="Show another idea" aria-label="Show another idea">another</button>
    </div>
  );
}

/** The title of the place just arrived at, large over the view, fading by itself. */
export function Chapter() {
  const level = useApp((s) => s.level);
  const focus = useApp((s) => s.focus);
  // Close to a black hole the distance alone would read as "Solar system": it is a place of its own.
  const hole = isHole(focus) && level <= 4;
  const closeUp = hole || (level === 1 && focus !== 'earth' && focus !== 'eye');
  const l = ZOOM_LEVELS[level - 1];
  return (
    <div className="chapter" key={closeUp ? focus : level} aria-hidden="true">
      <small>{hole ? 'Black hole' : closeUp ? 'Close-up' : `Step ${level} of ${ZOOM_LEVELS.length}`}</small>
      <h1>{closeUp ? engine.system.labelOf(focus) : l.name}</h1>
      {!closeUp && <p>{LINES[level - 1]}</p>}
    </div>
  );
}

/** Turns the opening view of Earth very slowly until the visitor first touches anything. */
export function useOpeningDrift(on: boolean): void {
  useEffect(() => {
    if (!on || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0, last = performance.now(), live = true;
    const stop = () => { live = false; cancelAnimationFrame(raf); for (const e of EVENTS) window.removeEventListener(e, stop, true); };
    const EVENTS = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
    for (const e of EVENTS) window.addEventListener(e, stop, { capture: true, passive: true });
    const tick = (now: number) => {
      if (!live) return;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const app = useApp.getState();
      if (app.focus === 'earth' && app.level === 1 && app.viewMode !== 'look' && !app.tour && app.welcome === null) engine.cam.az += 0.014 * dt;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return stop;
  }, [on]);
}
