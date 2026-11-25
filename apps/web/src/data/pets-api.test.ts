import { afterEach, describe, expect, it } from 'vitest';
import { FLOOR_CAPACITY, type PetDto } from '@paw/shared';
import { applyGalleryFromApi } from './pets-api';
import { buildOfflineGallery, PETS, replacePets } from './pets';

// 线上默认不铺示例宠物；这里留一小份用于 afterEach 还原
const original = buildOfflineGallery(5);
afterEach(() => replacePets(original));

function dto(slot: number): PetDto {
  const mainUploadId = crypto.randomUUID();
  const galleryUploadId = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    slug: 'real-pet',
    slot,
    name: 'Real pet',
    species: 'cat',
    breed: null,
    birthDate: null,
    passedDate: null,
    message: null,
    light: 0,
    photos: [
      { id: crypto.randomUUID(), uploadId: mainUploadId, publicUrl: 'https://cdn.test/main', role: 'main', position: 0 },
      { id: crypto.randomUUID(), uploadId: galleryUploadId, publicUrl: 'https://cdn.test/gallery', role: 'gallery', position: 1 },
    ],
    tributes: { flower: 2, candle: 1, snack: 0, toy: 0, letter: 3 },
    isOwner: true,
    isReal: true,
  };
}

describe('gallery merge', () => {
  it('replaces only the real slot and keeps sample IDs elsewhere when samples are asked for', () => {
    const real = dto(2);
    applyGalleryFromApi([real], 5);
    expect(PETS.filter(Boolean)).toHaveLength(5);
    expect(PETS[2]?.id).toBe(real.id);
    expect(PETS[0]?.id).toBe('pet-sample-1');
    expect(PETS[2]?.canManage).toBe(true);
    expect(PETS[2]?.passedDate).toBeUndefined();
    expect(PETS[2]?.message).toBeUndefined();
    expect(PETS[2]?.mainUploadId).toBe(real.photos[0]?.uploadId);
    expect(PETS[2]?.photoUploads?.[0]?.uploadId).toBe(real.photos[1]?.uploadId);
  });

  it('restores the same sample pet when a real memorial is deleted', () => {
    const real = dto(0);
    applyGalleryFromApi([real], 5);
    expect(PETS[0]?.id).toBe(real.id);
    applyGalleryFromApi([], 5);
    expect(PETS[0]?.id).toBe('pet-sample-1');
    expect(PETS[0]?.name).toBe(original[0]?.name);
  });

  it('shows only real pets by default', () => {
    const real = dto(2);
    applyGalleryFromApi([real]);
    expect(PETS.filter(Boolean)).toHaveLength(1);
    expect(PETS[2]?.id).toBe(real.id);
    expect(PETS[0]).toBeUndefined();
  });

  it('fills samples from the first slot in order when a count is given', () => {
    applyGalleryFromApi([], 5);
    expect(PETS.filter(Boolean)).toHaveLength(5);
    expect(PETS[0]?.id).toBe('pet-sample-1');
    expect(PETS[1]?.id).toBe('pet-sample-2');
    expect(PETS[5]).toBeUndefined();
    expect(PETS[FLOOR_CAPACITY]).toBeUndefined();
  });
});
