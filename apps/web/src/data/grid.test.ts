import { describe, expect, it } from 'vitest';
import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { gridCode, slotToGrid } from './grid';
import type { Pet } from './pets';

const key = (slot: number) => {
  const g = slotToGrid(slot)!;
  return g.kind === 'lobby' ? `L:${g.col},${g.line}` : `${g.row}${g.side}${g.wall}:${g.face}:${g.col},${g.line}`;
};

describe('slotToGrid', () => {
  it('starts on the lobby wall, then walks the twenty short walls in order', () => {
    expect(key(0)).toBe('L:1,1');
    expect(key(59)).toBe('L:15,4');
    expect(key(60)).toBe('1LI:S:1,1');
    expect(key(107)).toBe('1LI:S:12,4');
    expect(key(108)).toBe('1LI:N:1,1');
    expect(key(155)).toBe('1LI:N:12,4');
    expect(key(156)).toBe('1LO:S:1,1');
    expect(key(251)).toBe('1LO:N:12,4');
    expect(key(252)).toBe('1RI:S:1,1');
    expect(key(444)).toBe('2LI:S:1,1');
    expect(key(1979)).toBe('5RO:N:12,4');
  });

  it('moves to the next floor after a full floor', () => {
    expect(slotToGrid(1980)?.floor).toBe(2);
    expect(key(1980)).toBe('L:1,1');
    expect(slotToGrid(1979)?.floor).toBe(1);
  });

  it('covers every slot of a floor exactly once', () => {
    const seen = new Set<string>();
    for (let slot = 0; slot < FLOOR_CAPACITY; slot++) seen.add(key(slot));
    expect(seen.size).toBe(FLOOR_CAPACITY);
  });

  it('rejects slots outside the gallery', () => {
    expect(slotToGrid(-1)).toBeNull();
    expect(slotToGrid(GALLERY_CAPACITY)).toBeNull();
  });

  it('builds the compact code visitors can search for', () => {
    const pet = { slot: 444 } as Pet;
    expect(gridCode(pet)).toBe('F1-R2LI-S-C1R1');
  });
});
