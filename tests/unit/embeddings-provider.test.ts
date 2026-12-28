import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EmbeddingProviderError,
  embedText,
  embedTexts,
  embeddingModelName,
  embeddingProvider,
} from '@/lib/ai/embeddings-provider';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function clearProviderEnv() {
  vi.stubEnv('EMBEDDING_PROVIDER', '');
  vi.stubEnv('EMBEDDING_MODEL', '');
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '');
  vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
  vi.stubEnv('OPENROUTER_API_KEY', '');
  vi.stubEnv('OPENROUTER_EMBEDDING_MODEL', '');
  vi.stubEnv('OPENROUTER_SITE_URL', '');
  vi.stubEnv('OPENROUTER_SITE_NAME', '');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('embedding provider selection', () => {
  it('defaults to Cloudflare with the bge-m3 model', () => {
    clearProviderEnv();
    expect(embeddingProvider()).toBe('cloudflare');
    expect(embeddingModelName()).toBe('@cf/baai/bge-m3');
  });

  it('selects OpenRouter and its model when configured', () => {
    clearProviderEnv();
    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_EMBEDDING_MODEL', 'custom/embed');
    expect(embeddingProvider()).toBe('openrouter');
    expect(embeddingModelName()).toBe('custom/embed');
  });

  it('throws for an unknown provider, naming the allowed values', () => {
    clearProviderEnv();
    vi.stubEnv('EMBEDDING_PROVIDER', 'something-else');
    expect(() => embeddingProvider()).toThrow(/cloudflare.*openrouter/i);
  });

  it('throws actionable errors for missing credentials', async () => {
    clearProviderEnv();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(embedText('hello')).rejects.toThrow(/CLOUDFLARE_ACCOUNT_ID/);
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
    await expect(embedText('hello')).rejects.toThrow(/CLOUDFLARE_API_TOKEN/);

    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    await expect(embedText('hello')).rejects.toThrow(/OPENROUTER_API_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Cloudflare embeddings provider', () => {
  it('sends the documented batch request and returns model-tagged vectors', async () => {
    clearProviderEnv();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct-123');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'cf-secret');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, result: { data: [[1, 2], [3, 4]] } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const results = await embedTexts(['first', 'second']);

    expect(results).toEqual([
      { embedding: [1, 2], model: '@cf/baai/bge-m3' },
      { embedding: [3, 4], model: '@cf/baai/bge-m3' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acct-123/ai/run/@cf/baai/bge-m3',
    );
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer cf-secret',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(init.body))).toEqual({ text: ['first', 'second'] });
  });

  it('returns a single model-tagged vector from embedText', async () => {
    clearProviderEnv();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
    vi.stubEnv('EMBEDDING_MODEL', '@cf/custom/model');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ success: true, result: { data: [[0.5, 0.25]] } }),
      ),
    );

    await expect(embedText('hello')).resolves.toEqual({
      embedding: [0.5, 0.25],
      model: '@cf/custom/model',
    });
  });

  it('throws on a non-ok response instead of returning empty vectors or falling back', async () => {
    clearProviderEnv();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
    vi.stubEnv('OPENROUTER_API_KEY', 'must-not-be-used');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { success: false, errors: [{ message: 'provider exploded' }] },
        503,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(embedText('hello')).rejects.toThrow(
      /Cloudflare embeddings failed \(503\).*provider exploded/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('api.cloudflare.com');
  });

  it('throws when success is false even with HTTP 200', async () => {
    clearProviderEnv();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ success: false, errors: [{ message: 'bad input' }] }, 200),
      ),
    );

    await expect(embedText('hello')).rejects.toThrow(/bad input/);
  });

  it('throws when the response has the wrong number of vectors', async () => {
    clearProviderEnv();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ success: true, result: { data: [[1, 2]] } }),
      ),
    );

    await expect(embedTexts(['one', 'two'])).rejects.toThrow(/1 vectors for 2/);
  });
});

describe('embedding error taxonomy', () => {
  it('marks 429 and 5xx as retryable and keeps Retry-After', async () => {
    clearProviderEnv();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: false, errors: [{ message: 'slow down' }] }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '7' },
        }),
      ),
    );

    await expect(embedText('hello')).rejects.toMatchObject({
      status: 429,
      retryable: true,
      retryAfterMs: 7000,
      message: expect.stringContaining('slow down'),
    });
  });

  it('marks 400 and 401 as permanent with the provider message', async () => {
    for (const status of [400, 401]) {
      clearProviderEnv();
      vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
      vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ success: false, errors: [{ message: 'bad key' }] }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );
      const err = await embedText('hello').catch((e: unknown) => e);
      expect(err).toBeInstanceOf(EmbeddingProviderError);
      expect(err).toMatchObject({ status, retryable: false });
      expect((err as Error).message).toContain('bad key');
    }
  });

  it('wraps network failures as retryable provider errors', async () => {
    clearProviderEnv();
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', 'acct');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', 'token');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(embedText('hello')).rejects.toMatchObject({
      name: 'EmbeddingProviderError',
      status: null,
      retryable: true,
      message: expect.stringContaining('fetch failed'),
    });
  });
});

describe('OpenRouter embeddings fallback', () => {
  it('keeps the existing endpoint, body and model behaviour', async () => {
    clearProviderEnv();
    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-secret');
    vi.stubEnv('OPENROUTER_EMBEDDING_MODEL', 'custom/or-embed');
    vi.stubEnv('OPENROUTER_SITE_URL', 'https://example.test');
    vi.stubEnv('OPENROUTER_SITE_NAME', 'Event Manager');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [
          { index: 1, embedding: [4, 5] },
          { index: 0, embedding: [1, 2] },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const results = await embedTexts(['one', 'two']);

    expect(results).toEqual([
      { embedding: [1, 2], model: 'custom/or-embed' },
      { embedding: [4, 5], model: 'custom/or-embed' },
    ]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/embeddings');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer or-secret',
      'HTTP-Referer': 'https://example.test',
      'X-Title': 'Event Manager',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'custom/or-embed',
      input: ['one', 'two'],
    });
  });

  it('throws when an expected index is missing instead of returning a sparse result', async () => {
    clearProviderEnv();
    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-secret');
    const fetchMock = vi.fn(async () =>
      jsonResponse({ data: [{ index: 0, embedding: [1, 2] }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(embedTexts(['one', 'two'])).rejects.toThrow(
      /OpenRouter embeddings returned an incomplete response/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stores the configured model id even when the response names another', async () => {
    clearProviderEnv();
    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-secret');
    vi.stubEnv('OPENROUTER_EMBEDDING_MODEL', 'configured/embed');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          model: 'some-other-alias/embed-v2',
          data: [{ index: 0, embedding: [1, 2] }],
        }),
      ),
    );

    await expect(embedTexts(['one'])).resolves.toEqual([
      { embedding: [1, 2], model: 'configured/embed' },
    ]);
  });

  it('does not retry inside the provider: one attempt per call', async () => {
    clearProviderEnv();
    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-secret');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ error: { message: 'busy' } }, 503),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(embedTexts(['one'])).rejects.toMatchObject({
      name: 'EmbeddingProviderError',
      status: 503,
      retryable: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws on duplicate or out-of-range indices', async () => {
    clearProviderEnv();
    vi.stubEnv('EMBEDDING_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-secret');
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        data: [
          { index: 0, embedding: [1, 2] },
          { index: 0, embedding: [3, 4] },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(embedTexts(['one', 'two'])).rejects.toThrow(
      /OpenRouter embeddings returned an incomplete response/,
    );
  });
});
