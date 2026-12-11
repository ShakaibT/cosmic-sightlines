/**
 * Night-sky mode: choose where you stand, then see where the images and telescopes sit in your sky.
 *
 * The place is used only in this browser. It is not sent anywhere and is left out of shared links.
 * A city is looked up in a list kept inside the app, so typing one does not leave the device either.
 */
import { useEffect, useRef, useState } from 'react';
import { dateToTt } from '../core/time';
import { DEG } from '../core/vec';
import { engine, enterNightSky, exitNightSky, nightLook, relToCamera, setTime } from '../engine';
import { altAz, compassPoint, daylight, deviceLook, findCities, parseCoordinates } from '../sky/horizon';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { useTick } from './hooks';

const PLACE_KEY = 'cosmic-sightlines:place';
type Place = { name: string; lat: number; lon: number };
function rememberedPlace(): Place | null {
  try {
    const v = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null');
    return v && typeof v.name === 'string' && Math.abs(v.lat) <= 90 && Math.abs(v.lon) <= 180 ? { name: v.name, lat: v.lat, lon: v.lon } : null;
  } catch { return null; }
}
const coords = (p: { lat: number; lon: number }): string => `${Math.abs(p.lat).toFixed(2)}°${p.lat >= 0 ? 'N' : 'S'} ${Math.abs(p.lon).toFixed(2)}°${p.lon >= 0 ? 'E' : 'W'}`;

export function standAt(place: Place, remember: boolean): void {
  enterNightSky(place.lat, place.lon);
  useApp.getState().set({ nightPlace: place, nightOpen: false });
  try { if (remember) localStorage.setItem(PLACE_KEY, JSON.stringify(place)); } catch { /* private mode */ }
}

function Chooser() {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [last, setLast] = useState(rememberedPlace);
  const typed = parseCoordinates(text), cities = typed ? [] : findCities(text);
  const locate = () => {
    if (!navigator.geolocation) { setNote('This browser cannot give a location. Type a city or coordinates instead.'); return; }
    setNote('Asking the browser for your location…');
    navigator.geolocation.getCurrentPosition(
      (p) => standAt({ name: 'Your location', lat: p.coords.latitude, lon: p.coords.longitude }, true),
      () => setNote('The browser did not give a location. Type a city or coordinates instead.'),
      { maximumAge: 600_000, timeout: 15_000 },
    );
  };
  return (
    <div className="nightbox panel chooser" role="dialog" aria-label="Night sky: choose where you stand">
      <div className="bar"><b>Night sky</b><button onClick={() => useApp.getState().set({ nightOpen: false })} aria-label="Close">×</button></div>
      <p>Stand on Earth and see where these images, and the telescopes that took them, are in your sky.</p>
      <button className="primary" onClick={locate}>Use my location</button>
      <input value={text} onChange={(e) => { setText(e.target.value); setNote(''); }} placeholder="City, or latitude, longitude" aria-label="City, or latitude and longitude" autoFocus
        onKeyDown={(e) => { if (e.key !== 'Enter') return; if (typed) standAt({ name: coords(typed), ...typed }, true); else if (cities[0]) standAt({ name: `${cities[0].name}, ${cities[0].country}`, lat: cities[0].lat, lon: cities[0].lon }, true); }} />
      {typed && <button onClick={() => standAt({ name: coords(typed), ...typed }, true)}>Stand at {coords(typed)}</button>}
      {cities.map((c) => <button key={`${c.name}${c.lat}`} onClick={() => standAt({ name: `${c.name}, ${c.country}`, lat: c.lat, lon: c.lon }, true)}>{c.name}, <small>{c.country}</small></button>)}
      {text.trim().length >= 2 && !typed && cities.length === 0 && <small>No city of that name in the built-in list (about 1,250 cities). Try a larger city nearby, or coordinates such as 51.5, -0.13.</small>}
      {last && !text && (
        <div className="row">
          <button onClick={() => standAt(last, false)}>Last time: {last.name}</button>
          <button onClick={() => { try { localStorage.removeItem(PLACE_KEY); } catch { /* private mode */ } setLast(null); }} title="Forget the place remembered in this browser">Forget</button>
        </div>
      )}
      {note && <small role="status">{note}</small>}
      <small>Your place stays in this browser: it is not sent anywhere and is not put into shared links. Cities are looked up in a list inside the app.</small>
    </div>
  );
}

/** Steering by pointing a phone: its orientation sensors set where the view looks. */
function useSensors(on: boolean, fail: (why: string) => void) {
  const failRef = useRef(fail);
  failRef.current = fail;
  useEffect(() => {
    if (!on) return;
    let absolute = false, got = false;
    const handle = (e: DeviceOrientationEvent) => {
      const heading = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      const isAbsolute = heading !== undefined || e.absolute || e.type === 'deviceorientationabsolute';
      if (absolute && !isAbsolute) return;
      absolute = absolute || isAbsolute;
      const alpha = heading !== undefined ? 360 - heading : e.alpha;
      if (alpha === null || e.beta === null || e.gamma === null) return;
      got = true;
      const want = deviceLook(alpha, e.beta, e.gamma), n = engine.night;
      // Sensors jitter: move part of the way each reading, the short way round the compass.
      const turn = ((want.az - n.az + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      nightLook(n.alt + (want.alt - n.alt) * 0.25, n.az + turn * 0.25);
    };
    window.addEventListener('deviceorientationabsolute', handle as EventListener);
    window.addEventListener('deviceorientation', handle);
    const check = setTimeout(() => { if (!got) failRef.current('No orientation readings came from this device.'); }, 3000);
    return () => { clearTimeout(check); window.removeEventListener('deviceorientationabsolute', handle as EventListener); window.removeEventListener('deviceorientation', handle); };
  }, [on]);
}

function Standing({ place }: { place: Place }) {
  useTick(2);
  const [sensors, setSensors] = useState(false);
  const [note, setNote] = useState('');
  // On a phone the box starts folded, so the sky is what you see first.
  const [folded, setFolded] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 760);
  useSensors(sensors, (why) => { setSensors(false); setNote(why); });
  const f = engine.night.frame, n = engine.night;
  const sun = f ? altAz(relToCamera('sun'), f) : null, moon = f ? altAz(relToCamera('moon'), f) : null;
  const canPoint = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && navigator.maxTouchPoints > 0;
  const point = async () => {
    if (sensors) { setSensors(false); return; }
    setNote('');
    // iOS asks the visitor before it gives orientation readings.
    const ask = (window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    try { if (ask && (await ask()) !== 'granted') { setNote('The device did not allow orientation readings.'); return; } } catch { setNote('The device did not allow orientation readings.'); return; }
    setSensors(true);
  };
  if (folded)
    return <div className="nightbox panel folded"><button onClick={() => setFolded(false)} title="Show the night-sky controls">Night sky · {place.name}</button></div>;
  return (
    <div className="nightbox panel" role="group" aria-label="Night sky">
      <div className="bar"><b>Night sky</b><button onClick={() => setFolded(true)} aria-label="Fold away" title="Fold these controls away">–</button></div>
      <p><b>{place.name}</b>{place.name.includes('°') ? '' : <small> · {coords(place)}</small>}</p>
      <p>Facing {compassPoint(n.az)}, {Math.round(n.alt / DEG)}° {n.alt >= 0 ? 'above' : 'below'} the horizon</p>
      {sun && <p className="dim">{daylight(sun.alt / DEG)}</p>}
      {moon && <p className="dim">Moon: {moon.alt > 0 ? `${Math.round(moon.alt / DEG)}° up in the ${compassPoint(moon.az)}` : 'below the horizon'}</p>}
      <div className="row five">
        {(['N', 'E', 'S', 'W'] as const).map((k, i) => <button key={k} onClick={() => nightLook(Math.max(0.3, n.alt > 1.2 ? 0.4 : n.alt), (i * Math.PI) / 2)} title={`Face ${k}`}>{k}</button>)}
        <button onClick={() => nightLook(Math.PI / 2, n.az)} title="Look straight up">Up</button>
      </div>
      <div className="row">
        <button onClick={() => setTime(dateToTt(new Date()))} title="Set the clock to this moment">Now</button>
        <button onClick={() => useApp.getState().set({ nightOpen: true })}>Change place</button>
        <button onClick={exitNightSky}>Leave</button>
      </div>
      {canPoint && <label className="check"><input type="checkbox" checked={sensors} onChange={point} /> Steer by pointing this device <small>(approximate; depends on the phone’s compass)</small></label>}
      {note && <small role="status">{note}</small>}
      <small>Drag to look around, scroll to zoom. Image outlines and telescopes stay on.</small>
      <Badge kind="simplified" note="No bending of light by the air, and no daylight, moonlight or city glow: every star shows at any hour. The horizon is that of a smooth Earth, without hills." />
    </div>
  );
}

export function NightSkyPanel() {
  const open = useApp((s) => s.nightOpen), on = useApp((s) => s.night), place = useApp((s) => s.nightPlace);
  if (open) return <Chooser />;
  return on && place ? <Standing place={place} /> : null;
}
