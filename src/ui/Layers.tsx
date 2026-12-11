import { SURVEY_ORDER, SURVEYS, type Survey } from '../sky/surveys';
import { useSky } from '../sky/data';
import { useGalaxies } from '../sky/galaxies';
import { LAYERS, useApp, type LayerKey } from '../state/store';
import { focusOn } from '../engine';
import { BODIES, TELESCOPES } from '../ephem/system';
import { INSTRUMENTS, MOON_COLOR, MOON_DIAMETER_ARCSEC } from '../telescopes/footprints';

const ORDER = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const PLACES = ORDER.map((id) => BODIES.find((b) => b.id === id)!).filter(Boolean);
const FAR_GROUPS: [string, string[]][] = [
  ['Moons', ['io', 'europa', 'ganymede', 'callisto', 'titan', 'iapetus', 'triton', 'charon']],
  ['Dwarf planets', ['ceres', 'pluto', 'haumea', 'makemake', 'eris']],
  ['Deep-space probes', ['voyager1', 'voyager2', 'pioneer10', 'pioneer11', 'newhorizons']],
];
import { Badge } from './Badge';
import { Motions } from './Motions';

const GROUPS: [string, LayerKey[]][] = [
  ['Sky', ['stars', 'starNames', 'milkyWay', 'survey', 'constellations', 'constellationNames']],
  ['Reference', ['grid', 'equator', 'ecliptic', 'galactic', 'orbits', 'eclipticPlane']],
  ['Telescope images', ['images', 'footprints', 'detectors', 'compare', 'lineOfSight']],
  ['Galaxy and beyond', ['galaxyModel', 'sunOrbit', 'targets3d', 'localGroup', 'galaxyMap', 'horizon']],
  ['Telescope overlays', ['trails', 'haloFrame', 'models', 'forRoman', 'forJwst', 'hubbleSky']],
  ['Earth', ['atmosphere', 'clouds', 'earthGrid']],
  ['Interface', ['labels', 'lightTime']],
];
const SWATCH: Partial<Record<LayerKey, string>> = { forRoman: '#ff5fa2', forJwst: '#ffb347', hubbleSky: '#7df0d0', equator: '#58a6ff', ecliptic: '#ffd166', galactic: '#d58cff', grid: '#5d7fb8', constellations: '#8fb0d8' };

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
  const hidden = useApp((s) => s.hidden);
  const available = useApp((s) => s.available);
  const toggleTelescope = useApp((s) => s.toggleTelescope);
  const focus = useApp((s) => s.focus);
  return (
    <aside className="panel layers" aria-label="Places, motions and layers">
      <button className="sheet-close" onClick={() => useApp.getState().set({ leftOpen: false })} aria-label="Close this panel">×</button>
      <h2>Go to</h2>
      <details className="dest" open>
        <summary>Sun, Moon and planets</summary>
        <fieldset className="scopes places">
          {PLACES.map((b) => (
            <div key={b.id}>
              <i style={{ background: b.color }} />
              <button className={focus === b.id ? 'on' : ''} onClick={() => focusOn(b.id)} title={`Fly to ${b.label}`}>{b.label}</button>
            </div>
          ))}
        </fieldset>
      </details>
      {FAR_GROUPS.map(([title, ids]) => (
        <details className="dest" key={title}>
          <summary>{title} <small>{ids.length}</small></summary>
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
        </details>
      ))}
      <details className="dest">
        <summary>Telescopes <small>{TELESCOPES.length}</small></summary>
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
      </details>
      <h2>Motions</h2>
      <Motions />
      <h2>Layers</h2>
      {GROUPS.map(([title, keys]) => (
        <fieldset key={title}>
          <legend>{title}</legend>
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
      ))}
      <div className="badges">
        {sky.error && <Badge kind="approximate" note={`Sky data failed to load: ${sky.error}`} />}
        {sky.starCount > 0 && (
          <Badge kind="simplified" note={`${sky.starCount.toLocaleString()} stars to magnitude 8 (HYG v4.4). ${sky.starsWithoutDistance.toLocaleString()} have no measured distance and are drawn at a fixed far distance.`} />
        )}
        <Badge kind="schematic" note="The Milky Way seen from outside is an illustration (disc, bar and four arms sketched, not fitted to data). Local Group positions are catalogue values (McConnachie 2012); marker sizes are not to scale." />
        {galaxies.mapMeta && <Badge kind="approximate" note={`Galaxy map: ${galaxies.mapMeta.count.toLocaleString()} galaxies from the 2MASS Redshift Survey, placed by redshift (Hubble’s law, CMB frame). Clusters are stretched along the line of sight, the band hidden behind the Milky Way is empty, and the map thins with distance because only bright galaxies were measured. ${galaxies.mapMeta.droppedBelow500KmS} very nearby galaxies are left out.`} />}
        {galaxies.error && <Badge kind="approximate" note={`Galaxy data failed to load: ${galaxies.error}`} />}
        {layers.compare && <Badge kind="simplified" note="Camera fields of view: true detector shapes and sizes (STScI aperture files), illustrative roll. Zoom in to a degree or less to see the smaller cameras." />}
        <Badge kind="simplified" note="Roman’s targets in 3D are flat pictures at one literature distance each; the real scenes have depth (the Milky Way core mosaic spans thousands of parsecs along the line of sight)." />
        <Badge kind="simplified" note="Atmosphere: single-scattering model. Clouds: one static NASA composite, not live weather. No eclipses or shadows between bodies." />
        <Badge kind="approximate" note="Saturn ring texture is scaled to NASA’s ring radii by eye-fit; planets other than Earth are drawn as spheres." />
      </div>
    </aside>
  );
}
