import type { EmbeddingResult } from './embeddings-provider'

/**
 * In-process cache for query embeddings.
 *
 * Keyed by configured model id plus the trimmed query, because vectors from
 * different models must never be mixed. This cache is intentionally
 * per-instance: on serverless, every new/cold instance starts empty and pays
 * one provider call for the first unseen query. Failures are never cached.
 */
export const QUERY_EMBEDDING_TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 500;

type CacheEntry = {
  value: EmbeddingResult;
  expires: number;
};

const cache = new Map<string, CacheEntry>();

function keyFor(model: string, trimmedQuery: string): string {
  return `${model}\u0000${trimmedQuery}`;
}

export function getCachedQueryEmbedding(
  model: string,
  trimmedQuery: string,
): EmbeddingResult | null {
  const key = keyFor(model, trimmedQuery);
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

export function setCachedQueryEmbedding(
  model: string,
  trimmedQuery: string,
  value: EmbeddingResult,
): void {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (entry.expires <= now) cache.delete(key);
  }
  while (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(keyFor(model, trimmedQuery), {
    value,
    expires: now + QUERY_EMBEDDING_TTL_MS,
  });
}

/** Test/maintenance hook: drop every cached query embedding. */
export function clearQueryEmbeddingCache(): void {
  cache.clear();
}
