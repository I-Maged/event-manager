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
    for (const [raw, expected] of [
      ['0', 0],
      ['0.35', 0.35],
      [' 0.72 ', 0.72],
      ['1', 1],
    ] as const) {
      vi.stubEnv('SEARCH_MIN_SIMILARITY', raw);
      expect(searchMinSimilarity(), raw).toBe(expected);
    }
  });

  it.each(['abc', '-0.01', '1.01', 'NaN', 'Infinity', '0.5x', '1,2'])(
    'falls back to the documented default for invalid env value %s',
    (invalid) => {
      vi.stubEnv('SEARCH_MIN_SIMILARITY', invalid);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(searchMinSimilarity()).toBe(DEFAULT_MIN_SIMILARITY);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('Invalid SEARCH_MIN_SIMILARITY'),
      );
    },
  );

  it('uses the documented default when the env var is missing or empty', () => {
    expect(parseMinSimilarity(undefined)).toBe(DEFAULT_MIN_SIMILARITY);
    expect(parseMinSimilarity('')).toBe(DEFAULT_MIN_SIMILARITY);
    expect(parseMinSimilarity('   ')).toBe(DEFAULT_MIN_SIMILARITY);

    vi.stubEnv('SEARCH_MIN_SIMILARITY', '');
    expect(searchMinSimilarity()).toBe(DEFAULT_MIN_SIMILARITY);

    vi.stubEnv('SEARCH_MIN_SIMILARITY', '   ');
    expect(searchMinSimilarity()).toBe(DEFAULT_MIN_SIMILARITY);
  });

  it('warns once per distinct invalid configured value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv('SEARCH_MIN_SIMILARITY', 'warn-once-test');
    expect(searchMinSimilarity()).toBe(DEFAULT_MIN_SIMILARITY);
    expect(searchMinSimilarity()).toBe(DEFAULT_MIN_SIMILARITY);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('keeps the calibrated keyword cutoff a finite positive rank threshold', () => {
    expect(Number.isFinite(MIN_KEYWORD_RANK)).toBe(true);
    expect(MIN_KEYWORD_RANK).toBeGreaterThan(0.01);
  });
});
