import { allTours, endTour, tourStep } from '../tours';
import { useImages } from '../images/catalog';
import { useApp } from '../state/store';
import { useTick } from './hooks';

/** The step card of the running tour. */
export function TourPanel() {
  const st = useApp((s) => s.tour);
  useImages((s) => s.images); // image tours exist once the manifest has loaded
  useTick(1); // step text can quote live numbers
  if (!st) return null;
  const tour = allTours().find((t) => t.id === st.id);
  if (!tour) return null;
  const step = tour.steps[st.step];
  return (
    <section className="panel tour" role="dialog" aria-label={`Tour: ${tour.title}`}>
      <header>
        <span className="dim">Tour · {tour.title} · {st.step + 1} of {tour.steps.length}</span>
        <button className="close" onClick={endTour} aria-label="End tour" title="End tour (Esc)">×</button>
      </header>
      <h3>{step.title}</h3>
      <p>{step.text()}</p>
      <footer>
        <button onClick={() => tourStep(-1)} disabled={st.step === 0} title="Previous step (←)">← Back</button>
        {st.step < tour.steps.length - 1
          ? <button className="active" onClick={() => tourStep(1)} title="Next step (→)">Next →</button>
          : <button className="active" onClick={endTour}>Finish</button>}
      </footer>
    </section>
  );
}
