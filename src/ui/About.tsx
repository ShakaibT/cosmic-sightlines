import { APP } from '../appMode';
import { telescopeInfo, useImages } from '../images/catalog';
import { useApp } from '../state/store';
import { Badge } from './Badge';
import { CAVEATS, CREDITS, SHORTCUTS, APP_NAME, APP_TAGLINE, AUTHOR, REPO_URL } from './credits';

export function About() {
  const open = useApp((s) => s.aboutOpen);
  const set = useApp((s) => s.set);
  const images = useImages((s) => s.images);
  if (!open) return null;
  return (
    <div className="panel about" role="dialog" aria-label={`About ${APP_NAME}`}>
      <button className="close" autoFocus onClick={() => set({ aboutOpen: false })} aria-label="Close">×</button>
      <h2>About {APP_NAME}</h2>
      <p className="dim">{APP_TAGLINE}. It began with the Roman Space Telescope’s first images.</p>
      <p>A model of where the Nancy Grace Roman Space Telescope was, and where on the sky it was looking, when it took its first released images (7 December 2026). Positions, times and distances come from the sources below; anything simplified carries a badge saying how.</p>
      <p className="dim">{AUTHOR ? `Made by ${AUTHOR}. ` : ''}Independent, non-commercial educational project. Not affiliated with or endorsed by NASA, ESA, STScI or any data provider; none of them produced or reviewed it.{REPO_URL && <> Source code, methods and tests: <a href={REPO_URL} target="_blank" rel="noreferrer">{REPO_URL.replace(/^https?:\/\//, '')}</a>.</>}</p>
      <p className="dim">Privacy: {APP ? 'the app does not count or follow visitors.' : 'the site counts visits with Cloudflare Web Analytics, which uses no cookies and does not identify or follow individual visitors.'} A view you share as a link stays in the part of the address after “#”, which is never sent to a server. Your settings (music, picture quality, which panels are folded, where the camera box sits), a note that you have seen the welcome and, if you use the night sky, the place you chose are kept in your browser only and are never sent anywhere. Some pictures and data are fetched by your browser straight from their sources as you look at them: Earth close-ups from NASA, EOX, USGS and Amazon’s open-data store, sky surveys from CDS in Strasbourg, now and then satellite orbits from CelesTrak, and, when you click the sky with Identify on, the sky position you clicked goes to the SIMBAD database (CDS, or its mirror at Harvard) to ask what is there. Those servers see an ordinary web request from your browser, as any website you visit does; nothing about you is added to it. The daily game keeps your guesses and your run of days on this device only.</p>

      <h3>Keyboard and mouse</h3>
      <dl className="keys">{SHORTCUTS.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>

      <h3>What is simplified</h3>
      <div className="caveats">{CAVEATS.map((c) => <div key={c.area}><b>{c.area}</b><Badge kind={c.kind} note={c.note} /></div>)}</div>

      <h3>Images</h3>
      <ul className="credits">
        {images.map((im) => (
          <li key={im.id}><b>{im.title}</b> <span className="dim">({telescopeInfo(im.telescope).label})</span> — {im.m.release.credit ?? 'NASA'}{im.m.release.imageProcessing ? `; image processing: ${im.m.release.imageProcessing}` : ''}. <a href={im.m.pageUrl} target="_blank" rel="noreferrer">Source page</a>{im.m.license ? <span className="dim"> · {im.m.license.replace('Creative Commons Attribution 4.0 International License', 'CC BY 4.0')}{im.m.tiles?.local ? '; resized and cut into tiles for this site' : ''}</span> : im.m.tiles?.local ? <span className="dim"> · resized and cut into tiles for this site</span> : null}</li>
        ))}
      </ul>

      <h3>Data and software</h3>
      <ul className="credits">
        {CREDITS.map((c) => (
          <li key={c.what}><b>{c.what}</b> — {c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}. <span className="dim">{c.license}.</span></li>
        ))}
        <li><b>Built with</b> — React, Three.js, React Three Fiber, postprocessing, Zustand, Vite, Vitest. <span className="dim">MIT.</span></li>
      </ul>
    </div>
  );
}
