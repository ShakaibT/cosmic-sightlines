import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const hasWebGL2 = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();

function Problem({ text }: { text: string }) {
  return (
    <div role="alert" style={{ position: 'fixed', inset: 0, zIndex: 10, display: 'grid', placeItems: 'center', padding: 24, background: '#04060a', color: '#dfe6f3', font: '15px/1.5 system-ui, sans-serif', textAlign: 'center' }}>
      <div style={{ maxWidth: 460 }}>
        <h1 style={{ fontSize: 18 }}>Cosmic Sightlines could not start</h1>
        <p>{text}</p>
        <p><button onClick={() => location.reload()}>Try again</button></p>
      </div>
    </div>
  );
}

/** Shows what went wrong instead of leaving the loading note up for ever. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error(error); }
  render() {
    return this.state.failed ? <Problem text="Something in the 3D view failed. Reloading usually fixes it; if it does not, try another browser or update your graphics driver." /> : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {hasWebGL2
      ? <Boundary><App /></Boundary>
      : <Problem text="This site draws in 3D with WebGL 2, which this browser or device does not offer or has switched off. A current version of Chrome, Firefox, Safari or Edge on a device with graphics acceleration will show it." />}
  </StrictMode>,
);
