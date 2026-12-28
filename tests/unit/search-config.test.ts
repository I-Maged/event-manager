import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MIN_SIMILARITY,
  MIN_KEYWORD_RANK,
  parseMinSimilarity,
  searchMinSimilarity,
} from '@/lib/ai/search-config';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('SEARCH_MIN_SIMILARITY parsing', () => {
  it('accepts valid numbers in 0..1, including whitespace', () => {
    expect(parseMinSimilarity('0')).toBe(0);
    expect(parseMinSimilarity('0.35')).toBe(0.35);
    expect(parseMinSimilarity(' 0.72 ')).toBe(0.72);
    expect(parseMinSimilarity('1')).toBe(1);
  });

  it.each(['abc', '-0.01', '1.01', 'NaN', 'Infinity', '0.5x', '1,2'])(
    'falls back to the documented default for invalid value %s',
    (invalid) => {
      expect(parseMinSimilarity(invalid)).toBe(DEFAULT_MIN_SIMILARITY);
    },
  );

  it('uses the documented default when the env var is missing or empty', () => {
    expect(parseMinSimilarity(undefined)).toBe(DEFAULT_MIN_SIMILARITY);
    expect(parseMinSimilarity('')).toBe(DEFAULT_MIN_SIMILARITY);
    expect(parseMinSimilarity('   ')).toBe(DEFAULT_MIN_SIMILARITY);

    vi.stubEnv('SEARCH_MIN_SIMILARITY', '');
    expect(searchMinSimilarity()).toBe(DEFAULT_MIN_SIMILARITY);
  });

  it('reads a valid configured value at call time', () => {
    vi.stubEnv('SEARCH_MIN_SIMILARITY', '0.41');
    expect(searchMinSimilarity()).toBe(0.41);
  });

  it('ignores an invalid configured value and warns', () => {
    vi.stubEnv('SEARCH_MIN_SIMILARITY', 'not-a-number');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(searchMinSimilarity()).toBe(DEFAULT_MIN_SIMILARITY);
    expect(warn).toHaveBeenCalled();
  });

  it('keeps the calibrated keyword cutoff a finite positive rank threshold', () => {
    expect(Number.isFinite(MIN_KEYWORD_RANK)).toBe(true);
    expect(MIN_KEYWORD_RANK).toBeGreaterThan(0.01);
  });
});
