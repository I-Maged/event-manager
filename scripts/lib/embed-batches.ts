import {
  EmbeddingProviderError,
  embedTexts,
  type EmbeddingResult,
} from '../../src/lib/ai/embeddings-provider'

/**
 * Keep batches at 50 inputs: Cloudflare's embedding schema accepts up to 100
 * strings per request, and 50 leaves headroom while keeping payloads small.
 */
export const EMBED_BATCH_SIZE = 50
export const MAX_ATTEMPTS = 4
export const BASE_DELAY_MS = 1000
export const MAX_DELAY_MS = 30_000

export type EmbeddingRetryInfo = {
  /** 1-based number of the retry that is about to run. */
  attempt: number
  maxAttempts: number
  delayMs: number
  error: unknown
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`Invalid chunk size: ${size}`)
  }
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

/**
 * Permanent failures (400/401/other 4xx, missing credentials, invalid
 * configuration) must stop the run instead of being retried. Anything that is
 * not a retryable EmbeddingProviderError is treated as permanent so a bug or
 * misconfiguration fails fast.
 */
export function isPermanentFailure(error: unknown): boolean {
  if (error instanceof EmbeddingProviderError) return !error.retryable
  return true
}

export function computeBackoffMs(
  attempt: number,
  opts: {
    retryAfterMs?: number | null
    random?: () => number
    baseDelayMs?: number
    maxDelayMs?: number
  } = {},
): number {
  const base = opts.baseDelayMs ?? BASE_DELAY_MS
  const cap = opts.maxDelayMs ?? MAX_DELAY_MS
  if (opts.retryAfterMs != null && Number.isFinite(opts.retryAfterMs)) {
    return Math.min(cap, Math.max(0, opts.retryAfterMs))
  }
  const random = opts.random ?? Math.random
  const exponential = Math.min(cap, base * 2 ** attempt)
  // Jitter spans 0..25% of the exponential step so retries don't align.
  return Math.min(cap, exponential + Math.floor(random() * base * 0.25))
}

export async function withEmbeddingRetry<T>(
  fn: () => Promise<T>,
  opts: {
    maxAttempts?: number
    sleep?: (ms: number) => Promise<void>
    random?: () => number
    onRetry?: (info: EmbeddingRetryInfo) => void
  } = {},
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? MAX_ATTEMPTS
  const sleep =
    opts.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))

  let lastError: unknown
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      if (isPermanentFailure(error) || attempt === maxAttempts - 1) {
        throw error
      }
      const delayMs = computeBackoffMs(attempt, {
        retryAfterMs:
          error instanceof EmbeddingProviderError ? error.retryAfterMs : null,
        random: opts.random,
      })
      opts.onRetry?.({
        attempt: attempt + 1,
        maxAttempts,
        delayMs,
        error,
      })
      await sleep(delayMs)
    }
  }
  throw lastError
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/** Validate a batch's result count; short responses are retryable. */
export function assertCompleteEmbeddingResults(
  texts: readonly string[],
  results: readonly EmbeddingResult[],
): EmbeddingResult[] {
  if (results.length !== texts.length) {
    throw new EmbeddingProviderError(
      `Embedding provider returned ${results.length} result(s) for ${texts.length} input(s).`,
      { retryable: true },
    )
  }
  return results as EmbeddingResult[]
}

/** Embed a batch with retries. Incomplete responses count as retryable failures. */
export async function embedBatch(
  texts: string[],
  opts: {
    sleep?: (ms: number) => Promise<void>
    random?: () => number
    onRetry?: (info: EmbeddingRetryInfo) => void
    embed?: (inputs: string[]) => Promise<EmbeddingResult[]>
  } = {},
): Promise<EmbeddingResult[]> {
  const embed = opts.embed ?? embedTexts
  return withEmbeddingRetry(async () => {
    const results = await embed(texts)
    return assertCompleteEmbeddingResults(texts, results)
  }, opts)
}
