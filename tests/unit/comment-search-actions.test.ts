import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  enforceRateLimit: vi.fn(),
  semanticCommentSearch: vi.fn(),
  usageCreate: vi.fn(),
  embeddingModelName: vi.fn(() => 'test-model'),
}));

vi.mock('@/lib/auth/server', () => ({ auth: { getSession: mocks.getSession } }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock('@/lib/ai/comment-search', () => ({
  semanticCommentSearch: mocks.semanticCommentSearch,
}));
vi.mock('@/lib/ai/embeddings-provider', () => ({
  embeddingModelName: mocks.embeddingModelName,
}));
vi.mock('@/db', () => ({
  prisma: { aIUsage: { create: mocks.usageCreate } },
}));

import { searchComments } from '@/app/events/[id]/comments/search-actions';

beforeEach(() => {
  mocks.getSession.mockReset();
  mocks.enforceRateLimit.mockReset();
  mocks.semanticCommentSearch.mockReset();
  mocks.usageCreate.mockReset();
  mocks.getSession.mockResolvedValue({ data: { user: { id: 'user-1' } } });
  mocks.enforceRateLimit.mockResolvedValue(null);
  mocks.semanticCommentSearch.mockResolvedValue([]);
  mocks.usageCreate.mockResolvedValue({});
});

describe('searchComments rate-limit scope', () => {
  it('uses the dedicated commentSearch scope, not the posting comment scope', async () => {
    await searchComments('event-1', 'needle');

    expect(mocks.enforceRateLimit).toHaveBeenCalledWith(
      'commentSearch',
      'user-1',
    );
    expect(mocks.semanticCommentSearch).toHaveBeenCalledWith(
      'event-1',
      'needle',
      10,
    );
  });

  it('returns the limiter error without searching when limited', async () => {
    mocks.enforceRateLimit.mockResolvedValue({
      ok: false,
      error: 'Too many requests — please wait a moment.',
    });

    const result = await searchComments('event-1', 'needle');

    expect(result).toEqual({
      ok: false,
      error: 'Too many requests — please wait a moment.',
      comments: [],
    });
    expect(mocks.semanticCommentSearch).not.toHaveBeenCalled();
  });
});
