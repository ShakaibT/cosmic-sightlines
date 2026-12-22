import { RATES, formatInstant } from '../core/time';
import { engine } from '../engine';
import { KIOSK } from '../kiosk';
import { allTours, endTour, tourStep } from '../tours';
import { useImages } from '../images/catalog';
import { useApp } from '../state/store';
import { useTick } from './hooks';
import { afterTour, runIdea } from '../discover';

/** The step card of the running tour. While a tour runs the menus and panels are hidden, so the card carries the clock. */
export function TourPanel() {
  const st = useApp((s) => s.tour);
  const kiosk = useApp((s) => s.kiosk);
  const playing = useApp((s) => s.playing);
  const rateIndex = useApp((s) => s.rateIndex);
  useImages((s) => s.images); // image tours exist once the manifest has loaded
  useTick(4); // step text and the clock quote live numbers
  const tour = st ? allTours().find((t) => t.id === st.id) : undefined;
  const step = tour && st ? tour.steps[st.step] : undefined;
  if (KIOSK.on && kiosk?.paused && !st) return <p className="kiosk-note alone" role="status">Explore freely. The tours start again {KIOSK.idleSeconds} seconds after the last touch.</p>;
  if (!st || !tour || !step) return null;
  return (
    <section className="panel tour" role="dialog" aria-label={`Tour: ${tour.title}`}>
      <header>
        <span className="dim">Tour · {tour.title} · {st.step + 1} of {tour.steps.length}</span>
        <button className="close" onClick={endTour} aria-label="End tour" title="End tour (Esc)">×</button>
      </header>
      <h3>{step.title}</h3>
      <p className="tour-clock">{formatInstant(engine.tt).slice(0, 16)} UTC · {playing ? RATES[rateIndex].label : 'clock paused'}</p>
      <p>{step.text()}</p>
      {KIOSK.on && kiosk && (kiosk.paused
        ? <p className="kiosk-note" role="status">Paused while you explore. The tours start again {KIOSK.idleSeconds} seconds after the last touch.</p>
        : <i key={`${st.id}:${st.step}`} className="kiosk-bar" style={{ animationDuration: `${kiosk.dwell}s` }} />)}
      {st.step === tour.steps.length - 1 && !KIOSK.on && afterTour(tour.id).length > 0 && (
        <p className="tour-next">Next:{afterTour(tour.id).map((i) => <button key={i.id} className="link" onClick={() => runIdea(i.id)} title={i.note}>{i.title} →</button>)}</p>
      )}
      <footer>
        <button onClick={() => tourStep(-1)} disabled={st.step === 0} title="Previous step (←)">← Back</button>
        <button onClick={() => tourStep(0)} title="Play this step again from its start">↻ Replay</button>
        {st.step < tour.steps.length - 1
          ? <button className="active" onClick={() => tourStep(1)} title="Next step (→)">Next →</button>
          : <button className="active" onClick={endTour}>Finish</button>}
      </footer>
    </section>
  );
}
