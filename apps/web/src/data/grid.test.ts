import { describe, expect, it } from 'vitest';
import { FLOOR_CAPACITY, GALLERY_CAPACITY } from '@paw/shared';
import { slotToWall, wallCode, wallNo } from './grid';
import type { Pet } from './pets';

describe('slotToWall', () => {
  it('numbers the one photo wall 1–96', () => {
    expect(FLOOR_CAPACITY).toBe(96);
    expect(slotToWall(0)).toEqual({ floor: 1, no: 1 });
    expect(slotToWall(23)).toEqual({ floor: 1, no: 24 });
    expect(slotToWall(95)).toEqual({ floor: 1, no: 96 });
  });

  it('moves to the next floor after a full wall', () => {
    expect(slotToWall(96)).toEqual({ floor: 2, no: 1 });
  });

  it('covers every slot of a floor exactly once', () => {
    const seen = new Set<number>();
    for (let slot = 0; slot < FLOOR_CAPACITY; slot++) seen.add(slotToWall(slot)!.no);
    expect(seen.size).toBe(FLOOR_CAPACITY);
  });

  it('rejects slots outside the gallery', () => {
    expect(slotToWall(-1)).toBeNull();
    expect(slotToWall(GALLERY_CAPACITY)).toBeNull();
  });

  it('builds the short number and the compact code visitors can search for', () => {
    expect(wallNo({ slot: 44 } as Pet)).toBe('#45');
    expect(wallCode({ slot: 0 } as Pet)).toBe('F1-1');
    expect(wallCode({ slot: 95 } as Pet)).toBe('F1-96');
    expect(wallCode({ slot: 96 } as Pet)).toBe('F2-1');
  });
});
