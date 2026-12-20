/** The daily game's panel: the picture to find, the guesses so far, and at the end the answer and a result to share. */
import { APP, post } from '../appMode';
import { useEffect, useState } from 'react';
import { closest, found, liveStreak, markOf, MARKS, MAX_GUESSES, missWords, untilNext, waitWords } from '../game/daily';
import { confirmGuess, copyResult, hintFor, leaveGame, markCenter, resultOf, setHard, startGame, takeHint, useGame } from '../game/game';
import { imageById, telescopeInfo } from '../images/catalog';
import { useTick } from './hooks';

export function GamePanel() {
  const g = useGame();
  const [hint, setHint] = useState<string | null>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [folded, setFolded] = useState(false);
  useEffect(() => { setHint(null); setCopied(null); setFolded(false); }, [g.id, g.day]);
  useTick(g.on && g.revealed ? 0.05 : 0);
  if (!g.on) return null;
  const im = imageById(g.id);
  if (!im) return null;
  const tel = telescopeInfo(im.telescope);
  const credit = im.m.release.credit ?? null;
  const left = MAX_GUESSES - g.guesses.length;
  const won = found(g.guesses);
  const name = g.mode === 'daily' ? `Where in the sky? · #${g.day}` : 'Where in the sky? · practice';
  const share = async () => { if (APP) { post('share', resultOf()); return; } try { await navigator.share({ text: resultOf() }); } catch { /* closed without sharing */ } };

  return (
    <div className={`nightbox gamebox panel${folded ? ' folded' : ''}`} role="group" aria-label="Where in the sky? A daily game">
      <div className="bar">
        <span>{name}</span>
        <span>
          <button onClick={() => setFolded(!folded)} aria-expanded={!folded} title={folded ? 'Show the game' : 'Fold the game away to see more sky'}>{folded ? '▸' : '▾'}</button>
          <button onClick={leaveGame} aria-label="Leave the game" title={g.revealed ? 'Leave the game and keep the picture open' : 'Leave the game. Your guesses so far are kept.'}>×</button>
        </span>
      </div>
      {!folded && (
        <>
          <div className="game-picture">
            {g.thumb ? <img src={g.thumb} alt="Today’s picture, taken by a telescope. Its name is hidden until the end." draggable={false} /> : <span className="dim">{g.note ?? 'Loading the picture…'}</span>}
          </div>
          <small>Taken by {tel.label}{tel.light ? ` in ${tel.light}` : ''}.{credit ? ` Credit: ${credit}` : ''}</small>

          {g.guesses.length > 0 && (
            <ol className="game-guesses" aria-live="polite">
              {g.guesses.map((x, i) => (
                <li key={i}><span aria-hidden="true">{MARKS[markOf(x)].square}</span> {x.hit ? 'Inside the picture. Found it.' : g.revealed ? `${missWords(x.missRad)} away.` : hintFor(x)}</li>
              ))}
            </ol>
          )}

          {!g.revealed && (
            <>
              <p>{g.guesses.length === 0 ? 'Where on the sky is this? Drag to turn the sky, scroll or pinch to zoom, then click the spot.' : `${left} ${left === 1 ? 'guess' : 'guesses'} left. Click the sky to move your mark.`}</p>
              <div className="row">
                <button className="active" disabled={!g.pending} onClick={confirmGuess} title="Count the marked spot as a guess">{g.pending ? `Guess here (${g.guesses.length + 1} of ${MAX_GUESSES})` : 'Click the sky first'}</button>
              </div>
              <div className="row">
                <button onClick={markCenter} title="Put the mark at the middle of the view">Mark the center</button>
                <button onClick={() => setHint(takeHint())} title="Name the constellation. The result will say a hint was used.">Hint</button>
              </div>
              {hint && <p aria-live="polite">{hint}</p>}
              <label className="check" title="Only before the first guess. The result says so."><input type="checkbox" checked={g.hard} disabled={g.guesses.length > 0} onChange={(e) => setHard(e.target.checked)} /> Harder: no constellation lines or names</label>
              <small>A click inside the picture’s outline is a hit. A miss is measured from your mark to the middle of the picture.</small>
            </>
          )}

          {g.revealed && (
            <div className="game-end" aria-live="polite">
              <p><b>{won ? `Found in ${g.guesses.length} of ${MAX_GUESSES}.` : `Not found. Your closest mark was ${missWords(closest(g.guesses))} away.`}</b></p>
              <p>It is <b>{im.title}</b>{im.m.release.constellation ? `, in ${im.m.release.constellation}` : ''}. {im.m.curated.summary}</p>
              {g.mode === 'daily' && (
                <>
                  <div className="row">
                    <button className="active" onClick={() => void copyResult().then((ok) => setCopied(ok ? 'yes' : 'no'))}>{copied === 'yes' ? 'Copied' : 'Copy result'}</button>
                    {(APP || typeof navigator.share === 'function') && <button onClick={() => void share()}>Share</button>}
                  </div>
                  {copied === 'no' && <textarea readOnly rows={4} value={resultOf()} aria-label="Your result, to copy" onFocus={(e) => e.currentTarget.select()} />}
                  <p className="dim">Won {g.stats.won} of {g.stats.played} {g.stats.played === 1 ? 'day' : 'days'}. Days in a row: {liveStreak(g.stats, g.day)} (longest {g.stats.longest}). The next picture comes in {waitWords(untilNext(Date.now()))}, at midnight UTC.</p>
                </>
              )}
              <div className="row">
                <button onClick={() => startGame('practice')} title="Another picture, for practice. It is not counted or saved.">Practice with another</button>
                <button onClick={leaveGame} title="Leave the game with this picture open">Explore this picture</button>
              </div>
              <small>The result names neither the picture nor its place, so it can be posted without spoiling the day. Nothing about your game leaves this device.</small>
            </div>
          )}
        </>
      )}
    </div>
  );
}
