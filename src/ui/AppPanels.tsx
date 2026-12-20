/**
 * The site's own panels inside the iPhone and Mac apps. The apps open them from their menus (see `appBridge.ts`);
 * the `.native` rules in styles.css set them as a sheet at the foot of an upright screen, or a column at its right.
 */
import { useApp } from '../state/store';
import { useUi2 } from '../ui2';
import { About } from './About';
import { useAppSheet } from './appSheet';
import { BirthdayPanel } from './Birthday';
import { BlackHolePanel } from './BlackHole';
import { Candidates } from './Candidates';
import { CaptureStatus } from './Capture';
import { GaiaCard } from './GaiaCard';
import { GamePanel } from './Game';
import { Layers } from './Layers';
import { LineupPanel } from './Lineup';
import { MeasurePanel } from './Measure';
import { Readout } from './Readout';
import { ScaleHud, TiltControl } from './ScaleHud';
import { SkyMap } from './SkyMap';
import { SystemPanel } from './SystemPanel';
import { CaptureBody, SettingsBody } from './TopBar';
import { Welcome } from './Welcome';
import { GaiaSystemLabels, Wobble } from './Wobble';

function Sheet({ name, title, note, children }: { name: string; title: string; note: string; children: React.ReactNode }) {
  const close = () => useAppSheet.setState({ open: null });
  return (
    <aside className="panel appsheet" aria-label={name}>
      <button className="sheet-close" onClick={close} aria-label="Close this panel">×</button>
      <header className="sheet-head"><h2>{title}</h2><p>{note}</p></header>
      {children}
    </aside>
  );
}

export function AppPanels() {
  const { open, facts, scale } = useAppSheet();
  const leftOpen = useApp((s) => s.leftOpen);
  const rightOpen = useApp((s) => s.rightOpen);
  const clear = useApp((s) => s.clearView);
  const keepScale = useApp((s) => s.clearKeep.scalehud);
  const welcome = useApp((s) => s.welcome);
  const left = useUi2((s) => s.left);
  return (
    <>
      {(clear ? keepScale : scale) && welcome === null && <ScaleHud />}
      <GaiaCard />
      <GaiaSystemLabels />
      <MeasurePanel />
      <GamePanel />
      <LineupPanel />
      <BirthdayPanel />
      {/* Always here, so that leaving the place puts its clock and layers back; seen only when asked for. */}
      <div className={facts ? 'facts' : 'facts away'}><SystemPanel /><BlackHolePanel /></div>
      {leftOpen && <Layers key={left} />}
      {rightOpen && <Readout />}
      {open === 'capture' && <Sheet name="Capture" title="Pictures and video" note="Save what you see, with its credits."><CaptureBody close={() => useAppSheet.setState({ open: null })} /></Sheet>}
      {open === 'settings' && <Sheet name="Settings" title="Settings" note="Music, and how finely everything is drawn."><SettingsBody /></Sheet>}
      <TiltControl />
      <SkyMap />
      <About />
      <Wobble />
      <Candidates />
      <Welcome />
      <CaptureStatus />
    </>
  );
}
