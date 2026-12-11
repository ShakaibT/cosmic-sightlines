import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { afterSlowSeconds, chooseQuality, PHONE_QUERY, SLOW_SECONDS } from '../src/quality';

describe('starting quality', () => {
  it('phones start on low, in either orientation', () => {
    expect(chooseQuality({ width: 390, height: 844, coarse: true, cores: 6 })).toBe('low');
    expect(chooseQuality({ width: 844, height: 390, coarse: true, cores: 6 })).toBe('low');
  });
  it('tablets and modest computers start on medium', () => {
    expect(chooseQuality({ width: 820, height: 1180, coarse: true, cores: 8 })).toBe('medium');
    expect(chooseQuality({ width: 1366, height: 768, coarse: false, cores: 4 })).toBe('medium');
    expect(chooseQuality({ width: 1366, height: 768, coarse: false, cores: 8, memoryGb: 4 })).toBe('medium');
  });
  it('a capable computer starts on high, also when the browser reports nothing about it', () => {
    expect(chooseQuality({ width: 1512, height: 982, coarse: false, cores: 10, memoryGb: 8 })).toBe('high');
    expect(chooseQuality({ width: 1512, height: 982, coarse: false })).toBe('high');
    // A small window on a computer is not a phone.
    expect(chooseQuality({ width: 600, height: 500, coarse: false, cores: 8 })).toBe('high');
  });
});

describe('stepping down when drawing is slow', () => {
  it('waits for several slow seconds, then goes down one step at a time', () => {
    expect(afterSlowSeconds('high', SLOW_SECONDS - 1, false)).toBe('high');
    expect(afterSlowSeconds('high', SLOW_SECONDS, false)).toBe('medium');
    expect(afterSlowSeconds('medium', SLOW_SECONDS, false)).toBe('low');
    expect(afterSlowSeconds('low', 99, false)).toBe('low');
  });
  it('leaves a quality the visitor picked alone', () => {
    expect(afterSlowSeconds('high', 99, true)).toBe('high');
  });
});

describe('phone layout', () => {
  it('the stylesheet and the script switch at the same point', () => {
    expect(readFileSync('src/styles.css', 'utf8')).toContain(`@media ${PHONE_QUERY} {`);
  });
});
