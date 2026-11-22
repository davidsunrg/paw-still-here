import { describe, expect, it } from 'vitest';
import { linkToken, petPath } from './share-link';

describe('pet share paths', () => {
  it('keeps CJK in the path, encoded for copying', () => {
    expect(petPath('豆豆')).toBe('/p/%E8%B1%86%E8%B1%86');
    expect(petPath('peanut')).toBe('/p/peanut');
  });

  it('reads /p/<slug>', () => {
    expect(linkToken('/p/peanut', '')).toBe('peanut');
    expect(linkToken('/p/%E8%B1%86%E8%B1%86', '')).toBe('豆豆');
    expect(linkToken('/p/豆豆/', '')).toBe('豆豆');
  });

  it('still accepts the old ?pet= links', () => {
    expect(linkToken('/', '?pet=peanut')).toBe('peanut');
    expect(linkToken('/', '?pet=3f8c2b1e-9a4d-4c77-9f31-3a2b1c4d5e6f')).toBe('3f8c2b1e-9a4d-4c77-9f31-3a2b1c4d5e6f');
  });

  it('prefers the path over the query', () => {
    expect(linkToken('/p/peanut', '?pet=other')).toBe('peanut');
  });

  it('ignores other pages', () => {
    expect(linkToken('/', '')).toBeNull();
    expect(linkToken('/photos/peanut.jpg', '')).toBeNull();
  });
});
