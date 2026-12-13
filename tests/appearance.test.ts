import { describe, expect, it } from 'vitest';
import { defaultAppearance, fullName, HAIR_STYLES, randomAppearance, randomName, sanitizeAppearance, validateName } from '@/data/appearance';

describe('appearance', () => {
  it('validates names', () => {
    expect(validateName('Rafa')).toBeNull();
    expect(validateName("O'Neil")).toBeNull();
    expect(validateName('Mary Ann')).toBeNull();
    expect(validateName('A')).not.toBeNull();
    expect(validateName('ThisNameIsWayTooLong')).not.toBeNull();
    expect(validateName('R2D2')).not.toBeNull();
    expect(validateName('  ')).not.toBeNull();
  });

  it('sanitizes tampered or outdated appearances', () => {
    const a = sanitizeAppearance({ hair: 999, skin: -3, body: 'giant' as never, origin: 'alien' as never, height: 5, firstName: 'X'.repeat(40) });
    const d = defaultAppearance();
    expect(a.hair).toBe(d.hair);
    expect(a.skin).toBe(d.skin);
    expect(a.body).toBe(d.body);
    expect(a.origin).toBe(d.origin);
    expect(a.height).toBeLessThanOrEqual(1.08);
    expect(a.firstName.length).toBe(15);
  });

  it('fills every field from null', () => {
    expect(sanitizeAppearance(null)).toEqual(defaultAppearance());
  });

  it('random appearances are always valid', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 200; i++) {
      const a = randomAppearance(rand);
      expect(sanitizeAppearance(a)).toEqual(a);
      expect(a.hair).toBeLessThan(HAIR_STYLES.length);
    }
    for (let i = 0; i < 50; i++) {
      const n = randomName(rand);
      expect(validateName(n.firstName)).toBeNull();
      expect(validateName(n.lastName)).toBeNull();
    }
  });

  it('builds a full name', () => {
    expect(fullName({ ...defaultAppearance(), firstName: 'Rafa', lastName: 'Vance' })).toBe('Rafa Vance');
  });
});
