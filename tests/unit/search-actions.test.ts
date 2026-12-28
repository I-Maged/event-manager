import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  getSession: vi.fn(async () => ({ data: null })),
  chatComplete: vi.fn(),
  chatModelName: vi.fn(() => 'test-chat-model'),
}));

vi.mock('@/db', () => ({ prisma: { aIUsage: { create: mocks.create } } }));
vi.mock('@/lib/auth/server', () => ({
  auth: { getSession: mocks.getSession },
}));
vi.mock('@/lib/ai/chat-provider', () => ({
  chatComplete: mocks.chatComplete,
  chatModelName: mocks.chatModelName,
}));

import { searchEventsNL } from '@/app/events/search-actions';

beforeEach(() => {
  mocks.create.mockClear();
  mocks.getSession.mockClear();
  mocks.chatComplete.mockReset();
  mocks.chatModelName.mockClear();
});

describe('searchEventsNL usage logging', () => {
  it('logs a fresh provider parse once and skips logging on a cache hit', async () => {
    const query = `cached jazz request ${Date.now()}-${Math.random()}`;
    mocks.chatComplete.mockResolvedValue(JSON.stringify({ search: 'jazz' }));

    const first = await searchEventsNL(query);
    expect(first.ok).toBe(true);
    expect(first.filters?.search).toBe('jazz');
    expect(mocks.chatComplete).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        userId: undefined,
        feature: 'nl-search',
        model: 'test-chat-model',
      },
    });

    const second = await searchEventsNL(query);
    expect(second).toEqual(first);
    expect(mocks.chatComplete).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('falls back to the raw query without logging when the chat provider fails', async () => {
    const query = `failing chat request ${Date.now()}-${Math.random()}`;
    mocks.chatComplete.mockRejectedValue(new Error('chat unavailable'));

    const result = await searchEventsNL(query);

    expect(result.ok).toBe(true);
    if (!result.ok || !result.filters) {
      throw new Error('expected a fallback filter result');
    }
    expect(result.interpreted).toBe(false);
    expect(result.filters.search).toBe(query);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
