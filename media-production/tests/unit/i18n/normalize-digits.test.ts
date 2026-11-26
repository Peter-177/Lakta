import { describe, it, expect } from 'vitest';
import { normalizeDigits } from '@/lib/i18n/normalize-digits';

describe('normalizeDigits', () => {
  it('converts all Arabic-Indic digits to Western', () => {
    expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
  });

  it('leaves Western-only strings unchanged', () => {
    expect(normalizeDigits('01012345678')).toBe('01012345678');
  });

  it('converts mixed Arabic-Indic and ASCII strings', () => {
    expect(normalizeDigits('٠١abc')).toBe('01abc');
  });
});
