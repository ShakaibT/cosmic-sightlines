/**
 * Full-screen deep-zoom viewer for a released image: the same tile pyramid the 3D sky uses, shown flat
 * with nothing in the way. Pan by dragging, zoom with the wheel, pinch or the buttons.
 */
import { parallelOr } from '../detail';
import OpenSeadragon from 'openseadragon';
import { useEffect, useRef, useState } from 'react';
import { vecToRaDec } from '../core/frames';
import { DEG } from '../core/vec';
import { imageById, shown, telescopeInfo, useImages, type SkyImage } from '../images/catalog';
import { dziMaxLevel, tileUrl, tileWeight } from '../images/wcs';
import { formatDec, formatRa, niceAngle } from '../images/format';
import { useApp } from '../state/store';
import { MEMORY } from '../memory';

interface Hud { ra: string; dec: string; zoom: number; bar: { px: number; label: string } | null; inside: boolean }

function Viewer({ im }: { im: SkyImage }) {
  const host = useRef<HTMLDivElement>(null);
  const osd = useRef<OpenSeadragon.Viewer | null>(null);
  const [hud, setHud] = useState<Hud>({ ra: '', dec: '', zoom: 0, bar: null, inside: false });
  const [failed, setFailed] = useState(0);
  const t = im.m.tiles!;

  useEffect(() => {
    const maxLevel = dziMaxLevel(t);
    const viewer = OpenSeadragon({
      element: host.current!,
      tileSources: {
        width: t.width, height: t.height, tileSize: t.tileSize, tileOverlap: t.overlap, minLevel: Math.min(t.minLevel ?? 0, maxLevel), maxLevel,
        getTileUrl: (level: number, x: number, y: number) => tileUrl(im.id, t, level, x, y),
      } as unknown as OpenSeadragon.TileSourceOptions,
      drawer: 'canvas',
      showNavigationControl: false,
      showNavigator: true, navigatorPosition: 'BOTTOM_RIGHT', navigatorSizeRatio: 0.16, navigatorBackground: '#04060a', navigatorBorderColor: 'rgba(140,160,200,0.4)',
      maxZoomPixelRatio: 4, minZoomImageRatio: 0.7, visibilityRatio: 0.4,
      animationTime: 0.5, springStiffness: 9, zoomPerScroll: 1.35, zoomPerClick: 1.8,
      imageLoaderLimit: parallelOr(8), maxImageCacheCount: Math.max(24, Math.round(MEMORY.viewerTiles / tileWeight(t.tileSize))), immediateRender: false, blendTime: 0.15,
      gestureSettingsMouse: { clickToZoom: false, dblClickToZoom: true },
    });
    osd.current = viewer;
    // OpenSeadragon's own F (mirror) and R (rotate) keys would turn the picture away from the sky with nothing on screen saying so.
    viewer.addHandler('canvas-key', (e) => { if (/^[fr]$/i.test((e.originalEvent as KeyboardEvent | undefined)?.key ?? '')) (e as { preventDefaultAction?: boolean }).preventDefaultAction = true; });
    let pointer: OpenSeadragon.Point | null = null;
    const update = () => {
      const vp = viewer.viewport;
      if (!vp || !viewer.world.getItemCount()) return;
      const zoom = vp.viewportToImageZoom(vp.getZoom(true));
      const arcsecPerPx = (im.wcs!.pixelScale / DEG) * 3600 / zoom;
      const nice = niceAngle(arcsecPerPx * 180);
      let ra = '', dec = '', inside = false;
      if (pointer) {
        const p = vp.viewerElementToImageCoordinates(pointer);
        inside = p.x >= 0 && p.y >= 0 && p.x <= t.width && p.y <= t.height;
        const c = vecToRaDec(im.wcs!.pixelToVec(p.x, p.y));
        ra = formatRa(c.ra); dec = formatDec(c.dec);
      }
      setHud({ ra, dec, zoom, bar: { px: nice.arcsec / arcsecPerPx, label: nice.label }, inside });
    };
    viewer.addHandler('animation', update);
    viewer.addHandler('open', update);
    viewer.addHandler('tile-load-failed', () => setFailed((n) => n + 1));
    const tracker = new OpenSeadragon.MouseTracker({
      element: viewer.container,
      moveHandler: (e) => { pointer = (e as unknown as { position: OpenSeadragon.Point }).position; update(); },
      leaveHandler: () => { pointer = null; update(); },
    });
    return () => { tracker.destroy(); viewer.destroy(); osd.current = null; };
  }, [im, t]);

  const zoom = (f: number) => { const vp = osd.current?.viewport; if (vp) { vp.zoomBy(f); vp.applyConstraints(); } };
  const native = () => { const vp = osd.current?.viewport; if (vp) vp.zoomTo(vp.imageToViewportZoom(1)); };
  return (
    <>
      <div className="viewer-canvas" ref={host} />
      <div className="viewer-tools" role="group" aria-label="Zoom">
        <button onClick={() => zoom(1.6)} title="Zoom in (+)" aria-label="Zoom in">+</button>
        <button onClick={() => zoom(1 / 1.6)} title="Zoom out (−)" aria-label="Zoom out">−</button>
        <button onClick={() => osd.current?.viewport.goHome()} title="Fit the whole image (0)">Fit</button>
        <button onClick={native} title="One image pixel per screen pixel (1)">1:1</button>
        <button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : host.current?.parentElement?.requestFullscreen())} title="Full screen" aria-label="Full screen">⛶</button>
      </div>
      <div className="viewer-hud">
        {hud.bar && <span className="viewer-bar"><i style={{ width: hud.bar.px }} />{hud.bar.label}</span>}
        <span>{hud.zoom >= 1 ? `${(hud.zoom * 100).toFixed(0)}% of full resolution` : `1 screen pixel = ${(1 / hud.zoom).toFixed(hud.zoom > 0.2 ? 1 : 0)} image pixels`}</span>
        <span className="viewer-coord">{hud.inside ? `RA ${hud.ra}  Dec ${hud.dec}` : 'Move over the image for sky coordinates'}</span>
        {failed > 0 && <span className="viewer-warn" title="Some tiles did not arrive; zooming out and in again retries them">Some tiles could not be loaded</span>}
      </div>
    </>
  );
}

export function ImageViewer() {
  const id = useApp((s) => s.viewer);
  const set = useApp((s) => s.set);
  const images = useImages((s) => s.images);
  const im = imageById(id);
  const only = useImages((s) => s.only);
  // The strip offers the telescope's own pictures when the gallery is filtered, and always the one on show.
  const list = images.filter((i) => i.m.tiles && i.wcs && (shown(i, only) || i.id === id));
  useEffect(() => {
    if (!id) return;
    const step = (d: number) => { const i = list.findIndex((x) => x.id === id); const n = list[(i + d + list.length) % list.length]; if (n) { set({ viewer: n.id }); useImages.setState({ selected: n.id }); } };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); if (document.fullscreenElement) void document.exitFullscreen(); else set({ viewer: null }); }
      else if (e.key === 'ArrowRight' && e.shiftKey) step(1);
      else if (e.key === 'ArrowLeft' && e.shiftKey) step(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [id, list, set]);
  if (!im || !im.m.tiles || !im.wcs) return null;
  const t = im.m.tiles;
  return (
    <div className="viewer" role="dialog" aria-label={`${im.title}, full image`}>
      <Viewer key={im.id} im={im} />
      <header className="viewer-head">
        <div>
          <b>{im.title}</b>
          <small>{telescopeInfo(im.telescope).label}{im.m.instrument ? ` · ${im.m.instrument}` : ''} · {t.width.toLocaleString('en-US')} × {t.height.toLocaleString('en-US')} pixels · {im.m.release.credit ?? 'NASA'}</small>
        </div>
        <nav>
          {list.map((x) => (
            <button key={x.id} className={x.id === im.id ? 'active' : ''} onClick={() => { set({ viewer: x.id }); useImages.setState({ selected: x.id }); }} title={x.title}>
              {x.m.preview?.thumb ? <img src={x.m.preview.thumb} alt={x.title} /> : x.title}
            </button>
          ))}
        </nav>
        <button className="viewer-close" onClick={() => set({ viewer: null })} title="Back to the 3D view (Esc)">Back to 3D ×</button>
      </header>
    </div>
  );
}
