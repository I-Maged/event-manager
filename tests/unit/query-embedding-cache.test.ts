import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  QUERY_EMBEDDING_TTL_MS,
  clearQueryEmbeddingCache,
  getCachedQueryEmbedding,
  setCachedQueryEmbedding,
} from '@/lib/ai/query-embedding-cache';

beforeEach(() => {
  clearQueryEmbeddingCache();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  clearQueryEmbeddingCache();
});

describe('query embedding cache', () => {
  const value = { embedding: [1, 0, 0], model: 'model-a' };

  it('hits for the same model and trimmed query', () => {
    setCachedQueryEmbedding('model-a', 'jazz night', value);
    expect(getCachedQueryEmbedding('model-a', 'jazz night')).toEqual(value);
  });

  it('keys by model id so another model misses', () => {
    setCachedQueryEmbedding('model-a', 'jazz night', value);
    expect(getCachedQueryEmbedding('model-b', 'jazz night')).toBeNull();
  });

  it('keys by the trimmed query text', () => {
    setCachedQueryEmbedding('model-a', 'jazz night', value);
    expect(getCachedQueryEmbedding('model-a', '  jazz night  ')).toBeNull();
  });

  it('expires after about ten minutes', () => {
    setCachedQueryEmbedding('model-a', 'jazz night', value);
    vi.advanceTimersByTime(QUERY_EMBEDDING_TTL_MS - 1);
    expect(getCachedQueryEmbedding('model-a', 'jazz night')).toEqual(value);
    vi.advanceTimersByTime(1);
    expect(getCachedQueryEmbedding('model-a', 'jazz night')).toBeNull();
  });

  it('clear() removes all entries', () => {
    setCachedQueryEmbedding('model-a', 'jazz night', value);
    clearQueryEmbeddingCache();
    expect(getCachedQueryEmbedding('model-a', 'jazz night')).toBeNull();
  });
});
