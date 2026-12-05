import { describe, expect, it } from 'vitest';
import { addMonthsUtc, addYearsUtc, isBlank, normalizeEmail } from '../src';

describe('common-util', () => {
  it('detects blank values', () => {
    expect(isBlank(undefined)).toBe(true);
    expect(isBlank('   ')).toBe(true);
    expect(isBlank(' a ')).toBe(false);
  });

  it('normalizes email addresses', () => {
    expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com');
  });

  it('adds months and clamps to the end of shorter months', () => {
    expect(addMonthsUtc(new Date('2026-01-31T10:00:00.000Z'), 1).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(addMonthsUtc(new Date('2028-01-31T10:00:00.000Z'), 1).toISOString()).toBe('2028-02-29T10:00:00.000Z');
    expect(addMonthsUtc(new Date('2026-12-15T00:00:00.000Z'), 1).toISOString()).toBe('2027-01-15T00:00:00.000Z');
  });

  it('adds years (leap day clamps)', () => {
    expect(addYearsUtc(new Date('2028-02-29T00:00:00.000Z'), 1).toISOString()).toBe('2029-02-28T00:00:00.000Z');
  });
});
