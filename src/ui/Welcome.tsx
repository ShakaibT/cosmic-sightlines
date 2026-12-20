import { APP } from '../appMode';
import { startGame } from '../game/game';
import { useApp } from '../state/store';
import { endWelcome, WELCOME_STEPS, welcomeStep } from '../welcome';
import { APP_NAME, AUTHOR } from './credits';

/** The title screen on a first visit, then the step card of the walk-through. */
export function Welcome() {
  const at = useApp((s) => s.welcome);
  if (at === null) return null;
  if (at === 0)
    return (
      <section className="welcome-title" role="dialog" aria-label={`Welcome to ${APP_NAME}`}>
        <div className="wt-head">
          <h1>{APP_NAME}</h1>
          <p>Where our telescopes look, and from where.</p>
        </div>
        <div className="wt-foot">
          <p>A live 3D model, from Earth orbit to the edge of the observable universe, built from public NASA, ESA and STScI data.</p>
          <div className="wt-actions">
            <button className="active wt-go" onClick={() => welcomeStep(1)} autoFocus>Show me around <span className="dim">· 1 min</span></button>
            <button onClick={endWelcome} title="Go straight to the full interface (Esc)">Skip and explore</button>
            <button onClick={() => startGame()} title="Where in the sky? One telescope picture a day: find where it sits on the sky in five guesses">Play today’s puzzle</button>
          </div>
          {AUTHOR && <small>An interactive model by {AUTHOR}</small>}
        </div>
      </section>
    );
  const step = WELCOME_STEPS[at];
  const last = at === WELCOME_STEPS.length - 1;
  return (
    <section className="panel tour welcome-step" role="dialog" aria-label={`Welcome: ${step.title}`}>
      <header>
        <span className="dim">Welcome · {at} of {WELCOME_STEPS.length - 1}</span>
        <button className="close" onClick={endWelcome} aria-label="Skip the welcome" title="Skip the welcome (Esc)">×</button>
      </header>
      <h3>{step.title}</h3>
      <p aria-live="polite">{(APP && step.app) || step.text}</p>
      <footer>
        <button onClick={() => welcomeStep(-1)} title="Previous step (←)">← Back</button>
        <button className="active" onClick={() => welcomeStep(1)} title={last ? 'Open the full interface' : 'Next step (→)'} autoFocus key={at}>{last ? 'Start exploring' : 'Next →'}</button>
      </footer>
    </section>
  );
}
