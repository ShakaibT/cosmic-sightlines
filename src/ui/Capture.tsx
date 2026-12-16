import { dismissReady, saveReady, shareReady, stopRecording, useCapture } from '../capture/capture';
import { fullUrl } from '../capture/credits';
import { shareUrl } from '../state/share';
import { APP_NAME, AUTHOR } from './credits';
import { useTick } from './hooks';

/** While recording: elapsed time and a stop button. Afterwards, briefly, what was saved. Neither is in the video. */
export function CaptureStatus() {
  const recording = useCapture((s) => s.recording);
  const note = useCapture((s) => s.note);
  useTick(recording ? 4 : 0.5);
  const busy = useCapture((s) => s.busy);
  const ready = useCapture((s) => s.ready);
  if (ready && !recording && !busy) return (
    <div className="capture-status capture-ready" role="status">
      <span>{/\.png$/.test(ready.file.name) ? 'Picture' : 'Clip'} ready.</span>
      <button className="primary" onClick={() => void shareReady()}>Share</button>
      <button onClick={saveReady}>Save to this device</button>
      <button onClick={dismissReady} aria-label="Discard it">×</button>
    </div>
  );
  if (!recording && !note && !busy) return null;
  const elapsed = recording ? Math.min(recording.seconds, (performance.now() - recording.started) / 1000) : 0;
  return (
    <div className="capture-status" role="status">
      {recording
        ? <><span className="rec-dot" aria-hidden="true" /> {recording.frames ? `Drawing frame ${recording.frames.done} of ${recording.frames.total} (${Math.round((100 * recording.frames.done) / recording.frames.total)}%)` : `Recording ${elapsed.toFixed(0)} of ${recording.seconds} s`} <button onClick={stopRecording}>Stop and save</button></>
        : busy ? 'Preparing the export…' : note}
    </div>
  );
}

/** Embed mode: the only thing on screen besides the simulation. Opens the same view on the full site. */
export function EmbedCredit() {
  // The address is worked out when the link is used, so it opens the view as it is now.
  const fresh = (e: React.SyntheticEvent<HTMLAnchorElement>) => { e.currentTarget.href = fullUrl(shareUrl()); };
  return (
    <a className="embed-credit" href={fullUrl(window.location.href)} target="_blank" rel="noopener" onPointerDown={fresh} onFocus={fresh} title="Open this view on the full site, with its panels, tours and credits">
      <b>{APP_NAME}</b>{AUTHOR ? ` · ${AUTHOR}` : ''} <span>Open the full view ↗</span>
    </a>
  );
}
