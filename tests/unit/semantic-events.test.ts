import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventListParams } from '@/lib/discovery';
import { clearQueryEmbeddingCache } from '@/lib/ai/query-embedding-cache';

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  embedText: vi.fn(),
  embeddingModelName: vi.fn(() => 'test-model'),
  enforceRateLimit: vi.fn(),
  getPublicEventsPageCore: vi.fn(),
}));

vi.mock('@/db', () => ({
  prisma: { $queryRaw: mocks.queryRaw },
}));
vi.mock('@/lib/ai/embeddings-provider', () => ({
  embedText: mocks.embedText,
  embeddingModelName: mocks.embeddingModelName,
}));
vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: mocks.enforceRateLimit,
  SHARED_RATE_LIMIT_SUBJECT: 'shared-hash',
}));
vi.mock('@/lib/events', () => ({
  getPublicEventsPageCore: mocks.getPublicEventsPageCore,
}));

import { semanticEventSearch } from '@/lib/ai/semantic-events';
import { DEFAULT_MIN_SIMILARITY, MIN_KEYWORD_RANK } from '@/lib/ai/search-config';

const baseParams: EventListParams = {
  q: '',
  category: null,
  when: 'any',
  sort: 'date',
  organizer: null,
  page: 1,
};

function emptyMetaRow() {
  return {
    total: 0,
    pageCount: 1,
    page: 1,
    id: null,
    title: null,
    description: null,
    date: null,
    timeZone: null,
    location: null,
    maxAttendees: null,
    isPublic: null,
    category: null,
    createdAt: null,
    updatedAt: null,
    userId: null,
    organizerName: null,
    inviteToken: null,
    embeddedAt: null,
    embeddingModel: null,
    embeddingDimensions: null,
  };
}

function searchCall() {
  const call = mocks.queryRaw.mock.calls.at(-1);
  if (!call) throw new Error('expected a $queryRaw call');
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  return { sql: strings.join('?'), values };
}

beforeEach(() => {
  clearQueryEmbeddingCache();
  mocks.queryRaw.mockReset();
  mocks.embedText.mockReset();
  mocks.embeddingModelName.mockReset();
  mocks.embeddingModelName.mockReturnValue('test-model');
  mocks.enforceRateLimit.mockReset();
  mocks.enforceRateLimit.mockResolvedValue(null);
  mocks.getPublicEventsPageCore.mockReset();
  mocks.embedText.mockResolvedValue({ embedding: [0.1, 0.2, 0.3], model: 'test-model' });
  mocks.queryRaw.mockResolvedValue([emptyMetaRow()]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('semanticEventSearch parameters', () => {
  it('binds model, dimensions, cutoff, query and filters as parameters', async () => {
    vi.stubEnv('SEARCH_MIN_SIMILARITY', '0.42');

    await semanticEventSearch(
      {
        ...baseParams,
        q: '  jazz night  ',
        category: 'MUSIC',
        when: 'week',
        organizer: 'org-1',
      },
      2,
      5,
      { rateLimitSubject: 'hashed-ip' },
    );

    const { sql, values } = searchCall();
    expect(values).toContain('test-model');
    expect(values).toContain(3);
    expect(values).toContain(0.42);
    expect(values).toContain('jazz night');
    expect(values).toContain(MIN_KEYWORD_RANK);
    expect(values).toContain('MUSIC');
    expect(values).toContain('org-1');
    expect(values).toContain(2);
    expect(values).toContain(5);
    expect(values).toContain(JSON.stringify([0.1, 0.2, 0.3]));

    // Values are never interpolated into the SQL text.
    expect(sql).not.toContain('jazz night');
    expect(sql).not.toContain('test-model');
    expect(sql).not.toContain('org-1');
    expect(sql).toContain('websearch_to_tsquery');
    expect(sql).toContain('<=>');
    expect(sql).toMatch(
      /ORDER BY m\.similarity DESC NULLS LAST,\s+m\.keyword_rank DESC,\s+m\."date" ASC/,
    );
  });

  it('maps the metadata-only row to an empty page', async () => {
    const result = await semanticEventSearch({ ...baseParams, q: 'jazz' });

    expect(result.events).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.page).toBe(1);
    expect(result.pageCount).toBe(1);
    expect(result.semanticUnavailable).toBe(false);
  });

  it('uses the default cutoff when the env var is missing', async () => {
    await semanticEventSearch({ ...baseParams, q: 'jazz' });
    const { values } = searchCall();
    expect(values).toContain(DEFAULT_MIN_SIMILARITY);
  });
});

describe('semanticEventSearch cache and fallback', () => {
  it('two identical searches make one provider call and one limiter hit', async () => {
    const params = { ...baseParams, q: 'jazz', page: 1 };

    await semanticEventSearch(params, 1, 12, { rateLimitSubject: 'ip-hash' });
    await semanticEventSearch(
      { ...params, q: '  jazz  ' },
      1,
      12,
      { rateLimitSubject: 'ip-hash' },
    );

    expect(mocks.embedText).toHaveBeenCalledTimes(1);
    expect(mocks.embedText).toHaveBeenCalledWith('jazz');
    expect(mocks.enforceRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.enforceRateLimit).toHaveBeenCalledWith('semanticSearch', 'ip-hash');
    expect(mocks.queryRaw).toHaveBeenCalledTimes(2);
  });

  it('does not cache provider failures', async () => {
    mocks.embedText
      .mockRejectedValueOnce(new Error('provider down'))
      .mockResolvedValueOnce({ embedding: [1, 0], model: 'test-model' });
    mocks.getPublicEventsPageCore.mockResolvedValue({
      events: [],
      total: 0,
      page: 1,
      pageCount: 1,
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const first = await semanticEventSearch({ ...baseParams, q: 'jazz' });
    const second = await semanticEventSearch({ ...baseParams, q: 'jazz' });

    expect(first.semanticUnavailable).toBe(true);
    expect(second.semanticUnavailable).toBe(false);
    expect(mocks.embedText).toHaveBeenCalledTimes(2);
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain('embedding failed');
    errorSpy.mockRestore();
  });

  it('falls back to the keyword listing when the search query fails', async () => {
    mocks.queryRaw.mockRejectedValueOnce(new Error('different vector dimensions'));
    mocks.getPublicEventsPageCore.mockResolvedValue({
      events: [{ id: 'keyword-row' }],
      total: 1,
      page: 1,
      pageCount: 1,
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await semanticEventSearch(
      { ...baseParams, q: 'jazz' },
      1,
      12,
      { rateLimitSubject: 'ip-hash' },
    );

    expect(result.semanticUnavailable).toBe(true);
    expect(result.events.map((event) => event.id)).toEqual(['keyword-row']);
    expect(result.total).toBe(1);
    expect(mocks.getPublicEventsPageCore).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'jazz', page: 1 }),
      expect.any(Date),
      12,
    );
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain('query failed');
    errorSpy.mockRestore();
  });

  it('degrades to the keyword path when the limiter blocks, without calling the provider', async () => {
    mocks.enforceRateLimit.mockResolvedValue({
      ok: false,
      error: 'Too many requests — please wait a moment.',
    });
    mocks.getPublicEventsPageCore.mockResolvedValue({
      events: [{ id: 'keyword-row' }],
      total: 1,
      page: 1,
      pageCount: 1,
    });

    const result = await semanticEventSearch(
      { ...baseParams, q: 'jazz' },
      1,
      12,
      { rateLimitSubject: 'ip-hash' },
    );

    expect(result.semanticUnavailable).toBe(true);
    expect(result.events.map((event) => event.id)).toEqual(['keyword-row']);
    expect(mocks.embedText).not.toHaveBeenCalled();
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.getPublicEventsPageCore).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'jazz', page: 1 }),
      expect.any(Date),
      12,
    );
  });

  it('keeps the browse path (and its sort) when no query is present', async () => {
    mocks.getPublicEventsPageCore.mockResolvedValue({
      events: [],
      total: 3,
      page: 1,
      pageCount: 1,
    });

    const result = await semanticEventSearch({ ...baseParams, sort: 'popular' });

    expect(result.semanticUnavailable).toBe(false);
    expect(result.total).toBe(3);
    expect(mocks.getPublicEventsPageCore).toHaveBeenCalledWith(
      expect.objectContaining({ sort: 'popular' }),
      expect.any(Date),
      12,
    );
    expect(mocks.embedText).not.toHaveBeenCalled();
    expect(mocks.queryRaw).not.toHaveBeenCalled();
  });
});
