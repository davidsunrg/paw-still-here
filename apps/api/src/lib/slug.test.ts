import { freeSlug, petSlug } from '@paw/shared';
import { describe, expect, it } from 'vitest';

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

describe('free slug', () => {
  it('uses the name when nobody has it', () => {
    expect(freeSlug('doudou', new Set())).toBe('doudou');
  });

  it('numbers duplicates instead of sharing a name', () => {
    expect(freeSlug('doudou', new Set(['doudou']))).toBe('doudou-2');
    expect(freeSlug('doudou', new Set(['doudou', 'doudou-2']))).toBe('doudou-3');
    expect(freeSlug('doudou', new Set(['doudou', 'doudou-2', 'doudou-3']))).toBe('doudou-4');
  });
});
