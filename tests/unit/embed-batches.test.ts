import { describe, expect, it, vi } from 'vitest';
import { EmbeddingProviderError } from '@/lib/ai/embeddings-provider';
import {
  chunk,
  computeBackoffMs,
  embedBatch,
  isPermanentFailure,
  withEmbeddingRetry,
} from '../../scripts/lib/embed-batches';

describe('chunk', () => {
  it('splits into fixed-size batches and keeps the tail', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 50)).toEqual([]);
  });
});

describe('backoff', () => {
  it('doubles the delay per attempt with jitter', () => {
    expect(computeBackoffMs(0, { random: () => 0 })).toBe(1000);
    expect(computeBackoffMs(1, { random: () => 0 })).toBe(2000);
    expect(computeBackoffMs(2, { random: () => 0 })).toBe(4000);
    expect(computeBackoffMs(0, { random: () => 0.99 })).toBe(1247);
  });

  it('uses Retry-After when present and caps it', () => {
    expect(computeBackoffMs(0, { retryAfterMs: 7000, random: () => 0 })).toBe(7000);
    expect(computeBackoffMs(0, { retryAfterMs: 120_000, random: () => 0 })).toBe(30_000);
  });
});

describe('withEmbeddingRetry', () => {
  it('retries transient errors with increasing delays and then succeeds', async () => {
    const sleep = vi.fn(async (ms: number) => {
      void ms;
    });
    const onRetry = vi.fn();
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new EmbeddingProviderError('rate limited', { status: 429, retryable: true }))
      .mockRejectedValueOnce(new EmbeddingProviderError('server error', { status: 503, retryable: true }))
      .mockResolvedValue('ok');

    await expect(
      withEmbeddingRetry(fn, { sleep, random: () => 0, onRetry }),
    ).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000]);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onRetry.mock.calls[0][0]).toMatchObject({ attempt: 1, maxAttempts: 4, delayMs: 1000 });
  });

  it('fails fast on permanent errors without sleeping or retrying', async () => {
    const sleep = vi.fn(async (ms: number) => {
      void ms;
    });
    const fn = vi.fn(async () => {
      throw new EmbeddingProviderError('invalid token', { status: 401, retryable: false });
    });

    await expect(withEmbeddingRetry(fn, { sleep })).rejects.toMatchObject({
      status: 401,
      retryable: false,
      message: 'invalid token',
    });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('treats non-provider errors as permanent', async () => {
    const sleep = vi.fn(async (ms: number) => {
      void ms;
    });
    const fn = vi.fn(async () => {
      throw new Error('Missing required environment variable');
    });

    await expect(withEmbeddingRetry(fn, { sleep })).rejects.toThrow(/Missing required/);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(isPermanentFailure(new Error('boom'))).toBe(true);
  });

  it('gives up after the maximum number of attempts', async () => {
    const sleep = vi.fn(async (ms: number) => {
      void ms;
    });
    const fn = vi.fn(async () => {
      throw new EmbeddingProviderError('still down', { status: 503, retryable: true });
    });

    await expect(withEmbeddingRetry(fn, { sleep })).rejects.toMatchObject({
      status: 503,
      retryable: true,
    });
    expect(fn).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(3);
  });
});

describe('embedBatch completeness', () => {
  it('retries a short response as a transient failure', async () => {
    const sleep = vi.fn(async (ms: number) => {
      void ms;
    });
    const embed = vi
      .fn<(inputs: string[]) => Promise<{ embedding: number[]; model: string }[]>>()
      .mockResolvedValueOnce([{ embedding: [1], model: 'm' }])
      .mockResolvedValueOnce([{ embedding: [1], model: 'm' }])
      .mockResolvedValueOnce([
        { embedding: [1], model: 'm' },
        { embedding: [2], model: 'm' },
      ]);

    const results = await embedBatch(['one', 'two'], {
      embed,
      sleep,
      random: () => 0,
    });

    expect(embed).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(results).toEqual([
      { embedding: [1], model: 'm' },
      { embedding: [2], model: 'm' },
    ]);
  });

  it('throws a retryable provider error after repeated short responses', async () => {
    const sleep = vi.fn(async (ms: number) => {
      void ms;
    });
    const embed = vi.fn(async () => [{ embedding: [1], model: 'm' }]);

    await expect(
      embedBatch(['one', 'two'], { embed, sleep, random: () => 0 }),
    ).rejects.toMatchObject({
      name: 'EmbeddingProviderError',
      retryable: true,
      message: expect.stringContaining('1 result(s) for 2 input(s)'),
    });
    expect(embed).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(3);
  });
});
