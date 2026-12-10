import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HorizonsTrack, type HorizonsMeta } from '../src/ephem/horizons';

export function loadTrack(key: string): HorizonsTrack {
  const dir = join(__dirname, '..', 'public', 'data', 'ephem');
  const meta = JSON.parse(readFileSync(join(dir, `${key}.json`), 'utf8')) as HorizonsMeta;
  const buf = readFileSync(join(dir, `${key}.bin`));
  return new HorizonsTrack(meta, new Float64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
}
