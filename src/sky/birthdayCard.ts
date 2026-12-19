/** The share card of Your birthday sky: the view as it stands, with the day, what was seen, the star and the credits written over it. */
import { composePicture, deliver, useCapture } from '../capture/capture';
import { useSky } from './data';
import { cardFileName, cardLines, CARD_CREDITS } from './birthday';
import { useBirthday } from './birthdaySky';

const SERIF = "ui-serif, 'New York', 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    const next = line ? `${line} ${w}` : w;
    if (line && ctx.measureText(next).width > width) { out.push(line); line = w; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** The constellation's full name for its three letters, when the sky data is in. */
export const constellationName = (id: string): string => useSky.getState().constellations.find((c) => c.id.toLowerCase() === id.toLowerCase())?.name ?? id;

/** Save the card, 4:5 or wide. The year is on it only if the visitor ticked the box; the file's name holds no date. */
export async function saveBirthdayCard(shape: 'portrait' | 'wide'): Promise<void> {
  const b = useBirthday.getState();
  if (!b.date || useCapture.getState().busy || useCapture.getState().recording) return;
  useCapture.setState({ busy: true });
  try {
    const canvas = await composePicture(shape === 'portrait' ? 'portrait' : '1080');
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width, u = w / (shape === 'portrait' ? 1080 : 1920), pad = Math.round(64 * u), width = Math.min(w - pad * 2, Math.round(900 * u));
    const { title, lines } = cardLines({ date: b.date, withYear: b.withYear, seen: b.seen, star: b.star ? { name: b.star.star[0], ly: b.star.star[4], constellation: constellationName(b.star.star[6]) } : null });
    const big = Math.round(58 * u), body = Math.round(30 * u), small = Math.round(19 * u);
    ctx.font = `400 ${body}px ${SANS}`;
    const text = lines.flatMap((l) => wrap(ctx, l, width));
    ctx.font = `400 ${big}px ${SERIF}`;
    const head = wrap(ctx, title, width);
    const height = pad + head.length * big * 1.1 + body * 0.8 + text.length * body * 1.45 + small * 2.4 + pad * 0.5;
    const shade = ctx.createLinearGradient(0, 0, 0, height * 1.25);
    shade.addColorStop(0, 'rgba(2, 3, 6, 0.9)'); shade.addColorStop(0.75, 'rgba(2, 3, 6, 0.6)'); shade.addColorStop(1, 'rgba(2, 3, 6, 0)');
    ctx.fillStyle = shade; ctx.fillRect(0, 0, w, height * 1.25);
    ctx.textBaseline = 'top'; ctx.fillStyle = '#fff';
    let y = pad;
    ctx.font = `400 ${big}px ${SERIF}`;
    for (const l of head) { ctx.fillText(l, pad, y); y += big * 1.1; }
    y += body * 0.8;
    ctx.font = `400 ${body}px ${SANS}`; ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    for (const l of text) { ctx.fillText(l, pad, y); y += body * 1.45; }
    y += small * 0.8;
    ctx.font = `400 ${small}px ${SANS}`; ctx.fillStyle = '#f1d9a7';
    for (const l of wrap(ctx, CARD_CREDITS, width)) { ctx.fillText(l, pad, y); y += small * 1.4; }
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('The browser could not make the picture.');
    deliver(blob, cardFileName(shape), `Card saved (${canvas.width} × ${canvas.height}), credits included.`);
  } catch (e) {
    useCapture.setState({ note: `Could not save the card: ${(e as Error).message}` });
  } finally { useCapture.setState({ busy: false }); }
}
