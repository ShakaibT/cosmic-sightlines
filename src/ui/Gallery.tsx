import { selectImage, zoomFromHere } from '../images/actions';
import { shown, TELESCOPES, telescopeInfo, useImages, type SkyImage, type Telescope } from '../images/catalog';
import { formatInstant } from '../core/time';
import { useApp } from '../state/store';
import { UI2, useUi2 } from '../ui2';

/** What goes under a thumbnail: the day for this year's Roman frames, the year for older pictures. */
function when(im: SkyImage): string {
  if (im.obs) return im.telescope === 'Roman' ? formatInstant(im.obs.mid).slice(5, 10) : formatInstant(im.obs.mid).slice(0, 4);
  const released = im.m.releaseDate ? /\d{4}/.exec(im.m.releaseDate)?.[0] : null;
  return released && im.telescope !== 'Roman' ? `rel. ${released}` : 'no date';
}

/** The images, grouped by telescope. Click one to select it and swing the view to it. */
export function Gallery() {
  const images = useImages((s) => s.images);
  const selected = useImages((s) => s.selected);
  const only = useImages((s) => s.only);
  const error = useImages((s) => s.error);
  if (error) return <div className="gallery"><span className="dim">Images failed to load: {error}</span></div>;
  const list = images.filter((im) => shown(im, only));
  return (
    <nav className="gallery" aria-label="Telescope images">
      {UI2 && <button className="tray-close" onClick={() => useUi2.setState({ pictures: false })} aria-label="Close the pictures" title="Close the pictures">×</button>}
      <div className="gallery-filter" role="group" aria-label="Show images from">
        <button className={only === null ? 'on' : ''} aria-pressed={only === null} onClick={() => useImages.setState({ only: null })} title="Images from every telescope">All <small>{images.length}</small></button>
        {TELESCOPES.map((t) => {
          const n = images.filter((im) => im.telescope === t.key).length;
          return n ? <button key={t.key} className={only === t.key ? 'on' : ''} aria-pressed={only === t.key} onClick={() => useImages.setState({ only: only === t.key ? null : t.key })} title={`Only ${t.label}’s images, in the gallery and on the sky`}>{t.label} <small>{n}</small></button> : null;
        })}
      </div>
      <select className="gallery-pick" aria-label="Show images from" value={only ?? ''} onChange={(e) => useImages.setState({ only: (e.target.value || null) as Telescope | null })}>
        <option value="">All {images.length}</option>
        {TELESCOPES.map((t) => {
          const n = images.filter((im) => im.telescope === t.key).length;
          return n ? <option key={t.key} value={t.key}>{t.label} {n}</option> : null;
        })}
      </select>
      {list.map((im) => (
        <button key={im.id} aria-label={im.title} aria-pressed={selected === im.id} className={`thumb ${selected === im.id ? 'active' : ''}`} onClick={() => selectImage(selected === im.id ? null : im.id)} onDoubleClick={() => { if (useApp.getState().tier <= 3) zoomFromHere(im.id); }} title={`${im.title} (${im.telescope === 'JWST' ? 'Webb' : im.telescope}) — double-click to turn to it and zoom in from where you are`} style={{ borderColor: selected === im.id ? im.color : undefined }}>
          {im.m.preview?.thumb ? <img src={im.m.preview.thumb} alt="" loading="lazy" /> : <span className="nothumb" style={{ color: im.color }}>◎</span>}
          <span>{im.title.replace(' (coronagraph video)', '')}</span>
          <small>{only === null ? `${telescopeInfo(im.telescope).label} · ` : ''}{when(im)}</small>
        </button>
      ))}
    </nav>
  );
}
