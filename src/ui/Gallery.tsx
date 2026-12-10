import { selectImage, zoomFromHere } from '../images/actions';
import { useImages } from '../images/catalog';
import { formatInstant } from '../core/time';
import { useApp } from '../state/store';

/** The released images, in the order they were taken. Click one to select it and swing the view to it. */
export function Gallery() {
  const images = useImages((s) => s.images);
  const selected = useImages((s) => s.selected);
  const error = useImages((s) => s.error);
  if (error) return <div className="gallery"><span className="dim">Images failed to load: {error}</span></div>;
  return (
    <nav className="gallery" aria-label="Roman first images">
      <span className="gallery-title">First images<br /><small>released 7 Dec 2026</small></span>
      {images.map((im) => (
        <button key={im.id} className={selected === im.id ? 'active' : ''} onClick={() => selectImage(selected === im.id ? null : im.id)} onDoubleClick={() => { if (useApp.getState().tier <= 3) zoomFromHere(im.id); }} title={`${im.title} — double-click to turn to it and zoom in from where you are`} style={{ borderColor: selected === im.id ? im.color : undefined }}>
          {im.m.preview?.thumb ? <img src={im.m.preview.thumb} alt="" /> : <span className="nothumb" style={{ color: im.color }}>◎</span>}
          <span>{im.title.replace(' (coronagraph video)', '')}</span>
          <small>{im.obs ? formatInstant(im.obs.mid).slice(5, 10) : 'no date'}</small>
        </button>
      ))}
    </nav>
  );
}
