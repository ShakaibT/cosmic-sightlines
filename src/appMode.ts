/**
 * App mode: `?app=1` draws the simulation alone, for the iPhone and Mac apps, which put their own controls
 * round it and steer it through `appBridge.ts`.
 */
export const APP: boolean = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('app') === '1';
/**
 * How far the middle of the picture is moved, as a share of its width (right) and height (up), so the subject
 * stands clear of the app's panels. The camera itself does not move.
 */
export const appShift = { right: 0, up: 0 };

/** The site's public address. Inside the app the page's own address means nothing to anybody else. */
const SITE = 'https://cosmic-sightlines.shakaibtariq.workers.dev/';
/** Where this page can be found by other people: links, and the address written on pictures and videos. */
export const siteAddress = (): { origin: string; pathname: string; search: string; host: string } => {
  if (!APP) return window.location;
  const { origin, host } = new URL(SITE);
  return { origin, host, pathname: '/', search: '' };
};

interface Handler { postMessage: (m: unknown) => void }
/** Send something to the app round the page. */
export const post = (type: string, data: unknown): void => {
  (window as unknown as { webkit?: { messageHandlers?: { cosmic?: Handler } } }).webkit?.messageHandlers?.cosmic?.postMessage({ type, data: JSON.stringify(data) });
};

/** Copy text; the app does it itself. Throws when a browser refuses. */
export async function copyText(text: string): Promise<void> {
  if (APP) post('copy', text); else await navigator.clipboard.writeText(text);
}

/** Hand a finished file to the app, a few megabytes at a time, for it to save or share. */
export async function fileToApp(blob: Blob, name: string): Promise<void> {
  const step = 3 << 20;
  for (let at = 0; at < blob.size; at += step) {
    const data = await new Promise<string>((done, fail) => {
      const r = new FileReader();
      r.onload = () => done((r.result as string).split(',')[1]);
      r.onerror = () => fail(r.error);
      r.readAsDataURL(blob.slice(at, at + step));
    });
    post('file', { name, data, first: at === 0, last: at + step >= blob.size });
  }
}
