import { describe, expect, it } from 'vitest';
import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { slotToWall, wallCode } from './grid';
import type { Pet } from './pets';

const key = (slot: number) => {
  const a = slotToWall(slot)!;
  return `${a.wall}${a.no}`;
};

describe('slotToWall', () => {
  it('starts on the lobby wall, then walks the twenty hall walls', () => {
    expect(key(0)).toBe('Lb1');
    expect(key(59)).toBe('Lb60');
    // 第一排左内侧墙 B：南面 1–48，北面 49–96
    expect(key(60)).toBe('B1');
    expect(key(107)).toBe('B48');
    expect(key(108)).toBe('B49');
    expect(key(155)).toBe('B96');
    // 同一排从西到东：左外 A、左内 B、右内 C、右外 D
    expect(key(156)).toBe('A1');
    expect(key(251)).toBe('A96');
    expect(key(252)).toBe('C1');
    expect(key(348)).toBe('D1');
    // 第二排 E F G H
    expect(key(444)).toBe('F1');
    expect(key(540)).toBe('E1');
    expect(key(636)).toBe('G1');
    expect(key(1979)).toBe('T96');
  });

  it('moves to the next floor after a full floor', () => {
    expect(slotToWall(1980)).toEqual({ floor: 2, wall: 'Lb', no: 1 });
    expect(slotToWall(1979)?.floor).toBe(1);
  });

  it('uses every wall letter A–T with 96 numbers', () => {
    const counts = new Map<string, number>();
    for (let slot = 0; slot < FLOOR_CAPACITY; slot++) {
      const a = slotToWall(slot)!;
      counts.set(a.wall, (counts.get(a.wall) ?? 0) + 1);
    }
    for (let i = 0; i < 20; i++) {
      expect(counts.get(String.fromCharCode(65 + i))).toBe(96);
    }
    expect(counts.get('Lb')).toBe(60);
    expect(counts.get('L')).toBe(96);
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
    expect(wallCode({ slot: 444 } as Pet)).toBe('F1-F1');
    expect(wallCode({ slot: 59 } as Pet)).toBe('F1-Lb60');
  });
});
