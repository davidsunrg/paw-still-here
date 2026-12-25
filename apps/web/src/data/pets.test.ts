import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GALLERY_CAPACITY, placementToSlot, slotToPlacement } from '@paw/shared';
import { buildOfflineGallery, PETS, petById, replacePets, replaceSlotPet } from './pets';

// 线上默认不铺示例宠物；这几个测试要示例格子，所以自己铺三只
beforeEach(() => replacePets(buildOfflineGallery(3)));
afterEach(() => replacePets([]));

describe('replaceSlotPet', () => {
  it('swaps one slot and keeps petById in sync', () => {
    const old = PETS[0]!;
    const pet = { ...old, id: 'new-pet', name: 'New name' };
    expect(replaceSlotPet(0, pet)).toBe(old);
    expect(PETS[0]).toBe(pet);
    expect(petById.get('new-pet')).toBe(pet);
    expect(petById.has(old.id)).toBe(false);
  });

  it('returns undefined for a slot that does not exist', () => {
    expect(replaceSlotPet(GALLERY_CAPACITY + 5, PETS[0]!)).toBeUndefined();
  });

  it('fills a slot that was empty', () => {
    const pet = { ...PETS[0]!, id: 'floor-two-pet', name: 'Floor two' };
    expect(replaceSlotPet(GALLERY_CAPACITY - 5, pet)).toBeUndefined();
    expect(PETS[GALLERY_CAPACITY - 5]).toBe(pet);
    expect(petById.get(pet.id)).toBe(pet);
  });
});

describe('floor slots', () => {
  it('maps every floor boundary in both directions', () => {
    expect(GALLERY_CAPACITY).toBe(768);
    expect(slotToPlacement(0)).toEqual({ floor: 1, section: 'A', cell: 1 });
    expect(slotToPlacement(11)).toEqual({ floor: 1, section: 'A', cell: 12 });
    expect(slotToPlacement(12)).toEqual({ floor: 1, section: 'B', cell: 1 });
    expect(slotToPlacement(23)).toEqual({ floor: 1, section: 'B', cell: 12 });
    expect(slotToPlacement(24)).toEqual({ floor: 1, section: 'C', cell: 1 });
    expect(slotToPlacement(95)).toEqual({ floor: 1, section: 'H', cell: 12 });
    expect(slotToPlacement(96)).toEqual({ floor: 2, section: 'A', cell: 1 });
    expect(placementToSlot(1, 'A', 1)).toBe(0);
    expect(placementToSlot(2, 'A', 1)).toBe(96);
    expect(placementToSlot(2, 'C', 1)).toBe(120);
    expect(placementToSlot(8, 'H', 12)).toBe(767);
    expect(placementToSlot(9, 'A', 1)).toBeNull();
  });
});
