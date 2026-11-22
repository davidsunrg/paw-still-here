import { describe, expect, it } from 'vitest';
import { codeFromLink } from '@paw/shared';
import { petLinkToken, petSlug } from './pet-link';

describe('pet slug', () => {
  it('keeps latin names readable', () => {
    expect(petSlug('Peanut')).toBe('peanut');
    expect(petSlug("O'Brien")).toBe('obrien');
    expect(petSlug('Hello, World!')).toBe('hello-world');
    expect(petSlug('  Mochi  ')).toBe('mochi');
  });

  it('keeps CJK, Cyrillic and accents as they are', () => {
    expect(petSlug('豆豆')).toBe('豆豆');
    expect(petSlug('モモ')).toBe('モモ');
    expect(petSlug('Мурка')).toBe('мурка');
    expect(petSlug('Café')).toBe('café');
  });

  it('drops emoji and falls back to pet', () => {
    expect(petSlug('🐱')).toBe('pet');
    expect(petSlug('小黑 ♡')).toBe('小黑');
  });

  it('caps the slug by utf-8 bytes without cutting a character', () => {
    const slug = petSlug('あ'.repeat(40));
    expect(new TextEncoder().encode(slug).length).toBeLessThanOrEqual(48);
    expect(slug).toBe('あ'.repeat(16));
  });
});

describe('pet link token', () => {
  const pet = { id: '3f8c2b1e-9a4d-4c77-9f31-3a2b1c4d5e6f', name: 'Peanut', code: '4k7q2m9x' };

  it('puts the readable name before the code', () => {
    expect(petLinkToken(pet)).toBe('peanut-4k7q2m9x');
    expect(codeFromLink(petLinkToken(pet))).toBe('4k7q2m9x');
  });

  it('accepts the bare code and any decorative slug', () => {
    expect(codeFromLink('4k7q2m9x')).toBe('4k7q2m9x');
    expect(codeFromLink('豆豆-4k7q2m9x')).toBe('4k7q2m9x');
    expect(codeFromLink('doudou-4K7Q2M9X')).toBe('4k7q2m9x');
  });

  it('does not mistake a uuid or a sample id for a code', () => {
    expect(codeFromLink(pet.id)).toBeNull();
    expect(codeFromLink('pet-sample-12')).toBeNull();
    expect(codeFromLink('peanut-abc')).toBeNull();
  });

  it('falls back to the id when there is no code', () => {
    expect(petLinkToken({ id: pet.id, name: 'Peanut' })).toBe(pet.id);
  });
});
