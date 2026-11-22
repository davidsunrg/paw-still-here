import { describe, expect, it } from 'vitest';
import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { slotToWall, wallCode } from './grid';
import type { Pet } from './pets';

const key = (slot: number) => {
  const a = slotToWall(slot)!;
  return `${a.wall}${a.no}`;
};

describe('slotToWall', () => {
  it('walks the twenty hall walls A–T, 96 cells each', () => {
    expect(key(0)).toBe('A1');
    expect(key(95)).toBe('A96');
    expect(key(96)).toBe('B1');
    expect(key(191)).toBe('B96');
    expect(key(192)).toBe('C1');
    expect(key(287)).toBe('C96');
    expect(key(288)).toBe('D1');
    expect(key(1919)).toBe('T96');
  });

  it('moves to the next floor after a full floor', () => {
    expect(slotToWall(1920)).toEqual({ floor: 2, wall: 'A', no: 1 });
    expect(slotToWall(1919)?.floor).toBe(1);
  });

  it('uses every wall letter A–T with 96 numbers', () => {
    const counts = new Map<string, number>();
    for (let slot = 0; slot < FLOOR_CAPACITY; slot++) {
      const a = slotToWall(slot)!;
      counts.set(a.wall, (counts.get(a.wall) ?? 0) + 1);
    }
    expect(counts.size).toBe(20);
    for (let i = 0; i < 20; i++) {
      expect(counts.get(String.fromCharCode(65 + i))).toBe(96);
    }
  });

  it('covers every slot of a floor exactly once', () => {
    const seen = new Set<string>();
    for (let slot = 0; slot < FLOOR_CAPACITY; slot++) seen.add(key(slot));
    expect(seen.size).toBe(FLOOR_CAPACITY);
  });

  it('rejects slots outside the gallery', () => {
    expect(slotToWall(-1)).toBeNull();
    expect(slotToWall(GALLERY_CAPACITY)).toBeNull();
  });

  it('builds the compact code visitors can search for', () => {
    expect(wallCode({ slot: 0 } as Pet)).toBe('F1-A1');
    expect(wallCode({ slot: 95 } as Pet)).toBe('F1-A96');
    expect(wallCode({ slot: 1920 } as Pet)).toBe('F2-A1');
  });
});
