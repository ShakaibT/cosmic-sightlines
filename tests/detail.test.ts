import { describe, expect, it } from 'vitest';
import { allowed, PRESETS, presetOf, type PresetId } from '../src/detail';
import { budgetFor } from '../src/memory';

const desktop = { width: 1920, height: 1080, coarse: false, cores: 10, memoryGb: 8 };
const phone = { width: 390, height: 844, coarse: true, cores: 6 };

describe('detail and data settings', () => {
  it('gives each preset a larger memory ceiling than the one before', () => {
    const ids: PresetId[] = ['saver', 'balanced', 'high', 'max'];
    const tiles = ids.map((k) => budgetFor(desktop, PRESETS[k].memory).imageTiles);
    for (let i = 1; i < tiles.length; i++) expect(tiles[i]).toBeGreaterThan(tiles[i - 1]);
    expect(ids.map((k) => PRESETS[k].parallel)).toEqual([...ids.map((k) => PRESETS[k].parallel)].sort((a, b) => a - b));
  });
  it('leaves the device in charge when nothing was chosen', () => {
    expect(budgetFor(desktop).maxTexture).toBe(8192);
    expect(budgetFor(phone).maxTexture).toBe(4096);
    expect(budgetFor(desktop, null)).toEqual(budgetFor(desktop));
  });
  it('never gives a phone the two larger ceilings, whatever was chosen', () => {
    expect(allowed('largest', true)).toBe('medium');
    expect(budgetFor(phone, 'largest')).toEqual(budgetFor(phone));
    expect(budgetFor(phone, 'small').imageTiles).toBeLessThan(budgetFor(phone).imageTiles);
    expect(budgetFor(desktop, 'largest').imageTiles).toBeGreaterThan(budgetFor(desktop).imageTiles);
  });
  it('names the preset a set of choices matches, and none for a mix', () => {
    const { memory, parallel, ahead, saver } = PRESETS.high;
    expect(presetOf({ memory, parallel, ahead, saver }, 'high')).toBe('high');
    expect(presetOf({ memory, parallel: 3, ahead, saver }, 'high')).toBeNull();
    expect(presetOf({ memory, parallel, ahead, saver }, 'low')).toBeNull();
    expect(presetOf(null, 'high')).toBeNull();
  });
});
