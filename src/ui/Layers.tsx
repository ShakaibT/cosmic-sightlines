import { APP } from '../appMode';
import { HOLES } from '../sky/blackholes';
import { visitHole } from '../sky/holeVisit';
import { SURVEY_ORDER, SURVEYS, type Survey } from '../sky/surveys';
import { useSky } from '../sky/data';
import { useGalaxies } from '../sky/galaxies';
import { useHosts } from '../sky/hosts';
import { FEATURED_SYSTEMS, useSystems } from '../sky/systems';
import { EclipseMenu } from './Eclipses';
import { visitSystem } from '../sky/visit';
import { useState } from 'react';
import { UI2, useUi2 } from '../ui2';
import type { IconName } from './Icon';
import { CLEAR_PARTS, CLEAR_VIEW_CHOICES, LAYERS, useApp, type ClearPart, type LayerKey } from '../state/store';
import { focusOn } from '../engine';
import { BODIES, TELESCOPES } from '../ephem/system';
import { INSTRUMENTS, MOON_COLOR, MOON_DIAMETER_ARCSEC } from '../telescopes/footprints';

const ORDER = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const PLACES = ORDER.map((id) => BODIES.find((b) => b.id === id)!).filter(Boolean);
const FAR_LOOK: Record<string, [IconName, string]> = {"Moons": ["moon", "Io, Europa, Titan and more"], "Dwarf planets": ["dot", "Pluto, Ceres and the far ones"], "Deep-space probes": ["probe", "The Voyagers and other leavers"], "Comets": ["comet", "Halley and four others"], "Visitors from other stars": ["visitor", "ʻOumuamua, Borisov, 3I/ATLAS"], "Asteroids": ["rock", "Vesta, Bennu, Apophis and more"]};
const FAR_GROUPS: [string, string[]][] = [
  ['Moons', ['io', 'europa', 'ganymede', 'callisto', 'titan', 'iapetus', 'triton', 'charon']],
  ['Dwarf planets', ['ceres', 'pluto', 'haumea', 'makemake', 'eris']],
  ['Deep-space probes', ['voyager1', 'voyager2', 'pioneer10', 'pioneer11', 'newhorizons']],
  ['Comets', ['halley', 'encke', 'chury', 'halebopp', 'neowise']],
  ['Visitors from other stars', ['oumuamua', 'borisov', 'atlas3i']],
  ['Asteroids', ['vesta', 'pallas', 'psyche', 'eros', 'bennu', 'ryugu', 'apophis']],
];
import { Badge } from './Badge';
import { Motions } from './Motions';

const GROUPS: [string, LayerKey[]][] = [
  ['Sky', ['stars', 'starNames', 'gaiaStars', 'milkyWay', 'survey', 'constellations', 'constellationNames']],
  ['Reference', ['grid', 'equator', 'ecliptic', 'galactic', 'orbits', 'eclipticPlane', 'smallBodies']],
  ['Telescope images', ['images', 'footprints', 'detectors', 'compare', 'lineOfSight']],
  ['Galaxy and beyond', ['galaxyModel', 'sunOrbit', 'targets3d', 'planetHosts', 'localGroup', 'galaxyMap', 'horizon']],
  ['Telescope overlays', ['trails', 'haloFrame', 'models', 'forRoman', 'forJwst', 'hubbleSky']],
  ['Earth', ['atmosphere', 'clouds', 'earthDetail', 'earthGrid']],
  ['Interface', ['labels', 'lightTime']],
];
const GROUP_LOOK: Record<string, [IconName, string]> = {"Sky": ["light", "Stars, the Milky Way, other light"], "Reference": ["compass", "Grids, orbits and guide lines"], "Telescope images": ["image", "Pictures and their outlines"], "Galaxy and beyond": ["orbits", "What shows when you zoom far out"], "Telescope overlays": ["telescope", "Trails, models, fields of view"], "Earth": ["planet", "Air, clouds and surface detail"], "Interface": ["sliders", "Names and light-travel times"]};
const SWATCH: Partial<Record<LayerKey, string>> = { forRoman: '#ff5fa2', forJwst: '#ffb347', hubbleSky: '#7df0d0', equator: '#58a6ff', ecliptic: '#ffd166', galactic: '#d58cff', grid: '#5d7fb8', constellations: '#8fb0d8' };

/** Which sections of the menu are open, remembered on this device. */
const OPEN_KEY = 'cosmic-sightlines:menu-open';
const OPEN_DEFAULT: Record<string, boolean> = { 'Go to': true, 'Sun, Moon and planets': true, Sky: true, 'Telescope images': true };
let openState: Record<string, boolean> = (() => {
  try { return { ...OPEN_DEFAULT, ...(JSON.parse(window.localStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, boolean>) }; } catch { return { ...OPEN_DEFAULT }; }
})();

/** A part of the menu that folds away; `main` marks the top-level headings. */
function Section({ title, count, main, children, note, flat }: { title: string; count?: number; main?: boolean; children: React.ReactNode; icon?: IconName; note?: string; flat?: boolean }) {
  const [open, setOpen] = useState(!!openState[title]);
  const onToggle = (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const now = e.currentTarget.open;
    if (now === open) return;
    setOpen(now);
    openState = { ...openState, [title]: now };
    try { window.localStorage.setItem(OPEN_KEY, JSON.stringify(openState)); } catch { /* private browsing */ }
  };
  // In the redesign a panel's one main part needs no fold of its own.
  if (flat) return <>{children}</>;
  return (
    <details className={main ? 'dest sec' : 'dest'} open={open} onToggle={onToggle}>
      <summary>{UI2 ? <span className="sec-t">{title}{note && <em>{note}</em>}</span> : title}{count !== undefined && <small>{count}</small>}</summary>
      {open && children}
    </details>
  );
}

/** What clear view keeps on screen. The choices are remembered on this device. */
function ClearViewOptions() {
  const keep = useApp((s) => s.clearKeep);
  const setKeep = useApp((s) => s.setClearKeep);
  const row = (k: LayerKey | ClearPart, label: string) => (
    <label key={k}><input type="checkbox" checked={!!keep[k]} onChange={(e) => setKeep(k, e.target.checked)} />{label}</label>
  );
  return (
    <>
      <button className="primary" onClick={() => useApp.getState().setClearView(true)} title="Hide the panels and guide lines (C)">Enter clear view</button>
      <p className="dim">Clear view hides the panels and guide lines. Tick anything it should keep. A layer that is switched off stays off.</p>
      <fieldset>
        <legend>Keep on screen</legend>
        {(Object.keys(CLEAR_PARTS) as ClearPart[]).filter((k) => !APP || k === 'timeline' || k === 'scalehud').map((k) => row(k, CLEAR_PARTS[k]))}
      </fieldset>
      {GROUPS.map(([title, keys]) => {
        const mine = keys.filter((k) => CLEAR_VIEW_CHOICES.includes(k));
        return mine.length ? <fieldset key={title}><legend>Keep: {title.toLowerCase()}</legend>{mine.map((k) => row(k, LAYERS[k]))}</fieldset> : null;
      })}
    </>
  );
}

/** The sky at every wavelength on offer, from radio to gamma rays, with what the chosen one shows. */
function Wavelengths() {
  const id = useApp((s) => s.survey);
  const on = useApp((s) => s.layers.survey);
  const s: Survey = SURVEYS[id];
  return (
    <div className="wavelengths">
      <div className="dim wl-head">Sky in other light <kbd>W</kbd></div>
      <div className="wl-strip" role="radiogroup" aria-label="Wavelength of the sky background, from radio to gamma rays">
        {SURVEY_ORDER.map((k) => {
          const x: Survey = SURVEYS[k];
          return <button key={k} role="radio" aria-checked={on && id === k} className={on && id === k ? 'active' : ''} onClick={() => useApp.getState().setSurvey(k)} title={`${x.label}: ${x.range}`}>{x.band}</button>;
        })}
      </div>
      {on && (
        <div className="wl-about" aria-live="polite">
          <b>{s.label}</b> <span className="dim">{s.range}; detail {s.detail}</span>
          <p>{s.caption}</p>
          {s.caveat && <p className="dim">{s.caveat}</p>}
          <p className="dim">{s.wholeSky ? 'Replaces the whole background.' : 'Fills in when you zoom in; the wide view is the Milky Way panorama.'} Credit: {s.credit}.</p>
        </div>
      )}
    </div>
  );
}

export function Layers() {
  const layers = useApp((s) => s.layers);
  const toggle = useApp((s) => s.toggleLayer);
  const sky = useSky();
  const galaxies = useGalaxies();
  const hostMeta = useHosts((s) => s.meta);
  const hostCount = useHosts((s) => s.hosts.length);
  const openSystemName = useSystems((s) => s.open);
  const hidden = useApp((s) => s.hidden);
  const available = useApp((s) => s.available);
  const toggleTelescope = useApp((s) => s.toggleTelescope);
  const focus = useApp((s) => s.focus);
  const which = useUi2((u) => u.left);
  const goTo = (
    <>
      <Section title="Sun, Moon and planets" icon="planet" note="The ten everyone knows">
        <fieldset className="scopes places">
          {PLACES.map((b) => (
            <div key={b.id}>
              <i style={{ background: b.color }} />
              <button className={focus === b.id ? 'on' : ''} onClick={() => focusOn(b.id)} title={`Fly to ${b.label}`}>{b.label}</button>
            </div>
          ))}
        </fieldset>
      </Section>
      {FAR_GROUPS.map(([title, ids]) => (
        <Section key={title} title={title} count={ids.length} icon={FAR_LOOK[title]?.[0]} note={FAR_LOOK[title]?.[1]}>
          <fieldset className="scopes places">
            {ids.map((id) => BODIES.find((b) => b.id === id)!).map((b) => {
              const off = available[b.id] === false;
              return (
                <div key={b.id} className={off ? 'off' : ''} title={off ? 'No position for this date (or still loading)' : undefined}>
                  <i style={{ background: b.color }} />
                  <button className={focus === b.id ? 'on' : ''} disabled={off} onClick={() => focusOn(b.id)} title={`Fly to ${b.label}`}>{b.label}</button>
                </div>
              );
            })}
          </fieldset>
        </Section>
      ))}
      <Section title="Other planetary systems" count={FEATURED_SYSTEMS.length} icon="orbits" note="Planets round other suns">
        <fieldset className="scopes places systems-list">
          {FEATURED_SYSTEMS.map((f) => (
            <div key={f.host} title={f.why}>
              <i style={{ background: '#6bffad' }} />
              <button className={openSystemName === f.host ? 'on' : ''} onClick={() => { void visitSystem(f.host); }} title={`Fly to ${f.label ?? f.host}: ${f.why}`}>{f.label ?? f.host}</button>
            </div>
          ))}
        </fieldset>
        <p className="hint">Search finds any of the {hostCount.toLocaleString()} stars with known planets.</p>
      </Section>
      <Section title="Black holes" count={HOLES.length} icon="orbits" note="The two that have been photographed">
        <fieldset className="scopes places systems-list">
          {HOLES.map((h) => (
            <div key={h.id} title={h.where}>
              <i style={{ background: '#ffd166' }} />
              <button className={focus === h.id ? 'on' : ''} onClick={() => { visitHole(h.id); }} title={`Fly to ${h.label}: ${h.where}`}>{h.label}</button>
            </div>
          ))}
        </fieldset>
        <p className="hint">See the sky bent round each, and the stars that circle ours.</p>
      </Section>
      <Section title="Eclipses" icon="eclipse" note="Jump to the next or the last one">
        <EclipseMenu />
      </Section>
      <Section title="Telescopes" count={TELESCOPES.length} icon="telescope" note="In orbit, at L2 and on the ground">
        <fieldset className="scopes">
        {TELESCOPES.map((t) => {
          const off = available[t.id] === false;
          return (
            <div key={t.id} className={off ? 'off' : ''} title={off ? 'No published position at this date' : undefined}>
              <input type="checkbox" checked={!hidden[t.id]} onChange={() => toggleTelescope(t.id)} aria-label={`Show ${t.label}`} />
              <i style={{ background: t.color }} />
              <button className={focus === t.id ? 'on' : ''} disabled={off} onClick={() => focusOn(t.id)}>{t.label}</button>
              <small>{t.kind === 'site' ? 'ground' : off ? 'no data' : ''}</small>
            </div>
          );
        })}
      </fieldset>
      </Section>
    </>
  );
  const rest = (
    <>
      <Section title="Motions" main icon="spin" note="Seven ways everything is moving">
        <Motions />
      </Section>
      <Section title="Layers" main flat={UI2}>
      {GROUPS.map(([title, keys]) => (
        <Section key={title} title={title} icon={GROUP_LOOK[title]?.[0]} note={GROUP_LOOK[title]?.[1]}>
        <fieldset>
          {keys.map((k) => (
            <label key={k}>
              <input type="checkbox" checked={layers[k]} onChange={() => toggle(k)} />
              {SWATCH[k] && <i style={{ background: SWATCH[k] }} />}
              {LAYERS[k]}
            </label>
          ))}
          {title === 'Telescope images' && layers.compare && (
            <ul className="legend" title="Drawn around the selected image, or the middle of the view when none is selected">
              <li><i style={{ background: MOON_COLOR }} />Full Moon ({MOON_DIAMETER_ARCSEC}″)</li>
              {INSTRUMENTS.map((x) => <li key={x.key}><i style={{ background: x.color }} />{x.label}</li>)}
            </ul>
          )}
          {title === 'Sky' && <Wavelengths />}
        </fieldset>
        </Section>
      ))}
      </Section>
      <Section title="Clear view" main icon="expand" note="Hide everything but the view">
        <ClearViewOptions />
      </Section>
      <Section title="Notes" main icon="note" note="What is simplified, and sources">
      <div className="badges">
        {sky.error && <Badge kind="approximate" note={`Sky data failed to load: ${sky.error}`} />}
        {sky.starCount > 0 && (
          <Badge kind="simplified" note={`${sky.starCount.toLocaleString()} stars to magnitude ${sky.starMagLimit} (Gaia DR3 and HYG v4.4); those fainter than about 8 show only when the view is zoomed in. Each moves in a straight line at its measured speed; ${sky.starsWithRadialVelocity.toLocaleString()} have a measured speed toward or away from us. ${sky.starsWithoutDistance.toLocaleString()} have no measured distance and are drawn at a fixed far distance.`} />
        )}
        {hostMeta && <Badge kind="simplified" note={`Stars with planets: ${hostMeta.count.toLocaleString()} stars with ${hostMeta.planets.toLocaleString()} confirmed planets between them (NASA Exoplanet Archive, fetched ${hostMeta.fetchedUtc.slice(0, 10)}), ringed in the solar neighborhood view. ${hostMeta.onCatalogStars} of the rings sit on stars of the star layer; the other stars are too faint for that layer and are placed from the archive’s own distance. ${hostMeta.withoutDistance} with no measured distance are left out. The planets themselves are not drawn. The rings crowd where telescopes have searched, such as the Kepler field, not where planets are commonest.`} />}
        <Badge kind="schematic" note="The Milky Way seen from outside is an illustration (disk, bar and four arms sketched, not fitted to data). Local Group positions are catalog values (McConnachie 2012); marker sizes are not to scale." />
        {galaxies.mapMeta && <Badge kind="approximate" note={`Galaxy map: ${galaxies.mapMeta.count.toLocaleString()} galaxies from the 2MASS Redshift Survey, placed by redshift (measured in the Local Group’s frame within about 45 Mpc and the microwave background’s frame beyond 90 Mpc, H₀ 67.4). Clusters are stretched along the line of sight, the band hidden behind the Milky Way is empty, and the map thins with distance because only bright galaxies were measured. ${galaxies.mapMeta.droppedBelow200KmS} very nearby galaxies are left out.`} />}
        {galaxies.error && <Badge kind="approximate" note={`Galaxy data failed to load: ${galaxies.error}`} />}
        {layers.compare && <Badge kind="simplified" note="Camera fields of view: true detector shapes and sizes (STScI aperture files), illustrative roll. Zoom in to a degree or less to see the smaller cameras." />}
        <Badge kind="simplified" note="Roman’s targets in 3D are flat pictures at one literature distance each; the real scenes have depth (the Milky Way core mosaic spans thousands of parsecs along the line of sight)." />
        <Badge kind="simplified" note="Atmosphere: single-scattering model. Clouds: one static NASA composite, not live weather." />
        <Badge kind="simplified" note="Eclipses and shadows: worked out from where the Sun, Moon and planets are, with the Sun as an evenly bright disk and no light-travel delay, so times can differ from published ones by up to about a minute. The eclipsed Moon’s copper color is fixed by hand and shown much brighter than it is. One shadow per body at a time; Saturn’s rings cast none on Saturn." />
        <Badge kind="approximate" note="Saturn ring texture is scaled to NASA’s ring radii by eye-fit; planets other than Earth are drawn as spheres." />
      </div>
      </Section>
    </>
  );
  return (
    <aside className="panel layers" aria-label={!UI2 ? 'Places, motions and layers' : which === 'explore' ? 'Explore: places to go' : 'Layers, motions and clear view'}>
      <button className="sheet-close" onClick={() => useApp.getState().set({ leftOpen: false })} aria-label="Close this panel">×</button>
      <button className="panel-hide" onClick={() => useApp.getState().set({ leftOpen: false })} title="Hide this menu; a tab at the edge of the screen brings it back">‹ Hide</button>
      {!UI2 && <Section title="Go to" main>{goTo}</Section>}
      {!UI2 && rest}
      {UI2 && which === 'explore' && <><header className="sheet-head"><small>Explore</small><h2>Where to?</h2><p>Pick a place and the camera flies you there.</p></header>{goTo}</>}
      {UI2 && which === 'layers' && <><header className="sheet-head"><small>Layers</small><h2>Layers</h2><p>Customize your view.</p></header>{rest}</>}
    </aside>
  );
}
