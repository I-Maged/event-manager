import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma, resetDomainTables } from '../support/db';
import {
  makeComment,
  makeEvent,
  makeRsvp,
  uniqueId,
} from '../support/factories';
import type { EventListParams } from '@/lib/discovery';

const provider = vi.hoisted(() => ({
  embedText: vi.fn(),
  embeddingModelName: vi.fn(() => 'test-model'),
}));

vi.mock('@/lib/ai/embeddings-provider', () => ({
  embedText: provider.embedText,
  embedTexts: vi.fn(),
  embeddingModelName: provider.embeddingModelName,
  embeddingProvider: vi.fn(() => 'cloudflare'),
}));

import {
  embedCommentNow,
  embedEventNow,
} from '@/lib/ai/embeddings';
import { semanticEventSearch } from '@/lib/ai/semantic-events';
import { semanticCommentSearch } from '@/lib/ai/comment-search';
import { recomputeUserTaste } from '@/lib/ai/taste';
import { getRecommendedEvents } from '@/lib/ai/recommendations';

const baseParams: EventListParams = {
  q: '',
  category: null,
  when: 'any',
  sort: 'date',
  organizer: null,
  page: 1,
};

async function setEventEmbedding(
  id: string,
  vector: number[] | null,
  model: string | null,
  dimensions: number | null,
  embeddedAt: Date = new Date(),
) {
  await prisma.$executeRaw`
    UPDATE "Event"
    SET "embedding" = ${vector ? JSON.stringify(vector) : null}::vector,
        "embeddingModel" = ${model},
        "embeddingDimensions" = ${dimensions},
        "embeddedAt" = ${vector ? embeddedAt : null}
    WHERE "id" = ${id}
  `;
}

async function setCommentEmbedding(
  id: string,
  vector: number[] | null,
  model: string | null,
  dimensions: number | null,
) {
  await prisma.$executeRaw`
    UPDATE "Comment"
    SET "embedding" = ${vector ? JSON.stringify(vector) : null}::vector,
        "embeddingModel" = ${model},
        "embeddingDimensions" = ${dimensions},
        "embeddedAt" = ${vector ? new Date() : null}
    WHERE "id" = ${id}
  `;
}

beforeEach(async () => {
  await resetDomainTables();
  provider.embedText.mockReset();
  provider.embeddingModelName.mockReset();
  provider.embeddingModelName.mockReturnValue('test-model');
});

describe('embedding write paths', () => {
  it('embedEventNow stores model, dimensions and vector', async () => {
    provider.embedText.mockResolvedValue({
      embedding: [0.1, 0.2, 0.3],
      model: 'test-embed-model',
    });
    const event = await makeEvent();
    await embedEventNow({
      id: event.id,
      title: event.title,
      description: event.description,
      category: event.category,
      location: event.location,
      organizerName: event.organizerName,
    });
    const [row] = await prisma.$queryRaw<
      { embeddingModel: string | null; embeddingDimensions: number | null; vector: string | null }[]
    >`
      SELECT "embeddingModel", "embeddingDimensions", "embedding"::text AS vector
      FROM "Event" WHERE "id" = ${event.id}
    `;
    expect(row?.embeddingModel).toBe('test-embed-model');
    expect(row?.embeddingDimensions).toBe(3);
    expect(row?.vector).toBe('[0.1,0.2,0.3]');
  });

  it('embedCommentNow stores model, dimensions and vector', async () => {
    provider.embedText.mockResolvedValue({
      embedding: [1, 2],
      model: 'comment-model',
    });
    const event = await makeEvent();
    const comment = await makeComment({ eventId: event.id });
    await embedCommentNow(comment.id, 'comment body');
    const [row] = await prisma.$queryRaw<
      { embeddingModel: string | null; embeddingDimensions: number | null; vector: string | null }[]
    >`
      SELECT "embeddingModel", "embeddingDimensions", "embedding"::text AS vector
      FROM "Comment" WHERE "id" = ${comment.id}
    `;
    expect(row?.embeddingModel).toBe('comment-model');
    expect(row?.embeddingDimensions).toBe(2);
    expect(row?.vector).toBe('[1,2]');
  });
});

describe('per-user taste metadata', () => {
  it('averages only events in the most recently embedded model/dimension group and stores metadata', async () => {
    const userId = uniqueId('taste-user');
    const matching = await makeEvent({ title: 'Matching' });
    const wrongModel = await makeEvent({ title: 'Wrong model' });
    await makeRsvp({ eventId: matching.id, userId, status: 'GOING' });
    await makeRsvp({ eventId: wrongModel.id, userId, status: 'GOING' });
    const now = Date.now();
    await setEventEmbedding(wrongModel.id, [0, 1, 0], 'other-model', 3, new Date(now - 60_000));
    await setEventEmbedding(matching.id, [1, 0, 0], 'test-model', 3, new Date(now));

    const avg = await recomputeUserTaste(userId);

    expect(avg).toEqual([1, 0, 0]);
    const [row] = await prisma.$queryRaw<
      {
        embeddingModel: string | null;
        embeddingDimensions: number | null;
        eventCount: number;
        vector: string | null;
      }[]
    >`
      SELECT "embeddingModel", "embeddingDimensions", "eventCount", "embedding"::text AS vector
      FROM "UserTaste" WHERE "userId" = ${userId}
    `;
    expect(row?.embeddingModel).toBe('test-model');
    expect(row?.embeddingDimensions).toBe(3);
    expect(row?.eventCount).toBe(1);
    expect(row?.vector).toBe('[1,0,0]');
  });
});

describe('vector eligibility guards', () => {
  it('event search ignores another model, another dimension and null vectors without pgvector errors', async () => {
    provider.embedText.mockResolvedValue({ embedding: [1, 0], model: 'test-model' });
    const compatible = await makeEvent({ title: 'Alpha' });
    const wrongModel = await makeEvent({ title: 'Beta' });
    const wrongDims = await makeEvent({ title: 'Gamma' });
    const noVector = await makeEvent({ title: 'Delta' });
    await setEventEmbedding(compatible.id, [1, 0], 'test-model', 2);
    await setEventEmbedding(wrongModel.id, [1, 0], 'other-model', 2);
    await setEventEmbedding(wrongDims.id, [1, 0, 0], 'test-model', 3);
    await setEventEmbedding(noVector.id, null, null, null);

    const result = await semanticEventSearch({ ...baseParams, q: 'needle' });

    expect(result.semanticUnavailable).toBe(false);
    expect(result.events.map((e) => e.id)).toEqual([compatible.id]);
  });

  it('comment search ignores another model and another dimension without pgvector errors', async () => {
    provider.embedText.mockResolvedValue({ embedding: [1, 0], model: 'test-model' });
    const event = await makeEvent();
    const compatible = await makeComment({ eventId: event.id, body: 'one' });
    const wrongModel = await makeComment({ eventId: event.id, body: 'two' });
    const wrongDims = await makeComment({ eventId: event.id, body: 'three' });
    await setCommentEmbedding(compatible.id, [1, 0], 'test-model', 2);
    await setCommentEmbedding(wrongModel.id, [1, 0], 'other-model', 2);
    await setCommentEmbedding(wrongDims.id, [1, 0, 0], 'test-model', 3);

    const results = await semanticCommentSearch(event.id, 'needle', 10);

    expect(results.map((c) => c.id)).toEqual([compatible.id]);
  });

  it('event search falls back to keyword results when the embedding provider fails', async () => {
    provider.embedText.mockRejectedValue(new Error('provider down'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const event = await makeEvent({ title: 'Needle Jazz Night' });

    const result = await semanticEventSearch({ ...baseParams, q: 'Needle' });

    expect(result.semanticUnavailable).toBe(true);
    expect(result.events.map((e) => e.id)).toEqual([event.id]);
    errorSpy.mockRestore();
  });
});

describe('recommendation degradation', () => {
  it('falls back to popular events for stale taste metadata', async () => {
    const userId = uniqueId('rec-user');
    const event = await makeEvent({ title: 'Popular Event' });
    await prisma.$executeRaw`
      INSERT INTO "UserTaste" ("id","userId","embedding","embeddingModel","embeddingDimensions","eventCount","createdAt","updatedAt")
      VALUES (${uniqueId('taste')}, ${userId}, ${'[1,0,0]'}::vector, 'old-model', 3, 1, NOW(), NOW())
    `;

    const result = await getRecommendedEvents({ userId });

    expect(result.events.map((e) => e.id)).toEqual([event.id]);
    expect(result.model).toBeUndefined();
  });

  it('falls back to popular events when provider configuration is invalid', async () => {
    provider.embeddingModelName.mockImplementation(() => {
      throw new Error('Invalid EMBEDDING_PROVIDER');
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const userId = uniqueId('rec-user');
    const event = await makeEvent({ title: 'Still Listed' });

    const result = await getRecommendedEvents({ userId });

    expect(result.events.map((e) => e.id)).toEqual([event.id]);
    errorSpy.mockRestore();
  });

  it('falls back without comparing mismatched vector dimensions', async () => {
    const userId = uniqueId('rec-user');
    const event = await makeEvent({ title: 'Dimension Mismatch' });
    await setEventEmbedding(event.id, [1, 0, 0], 'test-model', 3);
    await prisma.$executeRaw`
      INSERT INTO "UserTaste" ("id","userId","embedding","embeddingModel","embeddingDimensions","eventCount","createdAt","updatedAt")
      VALUES (${uniqueId('taste')}, ${userId}, ${'[1,0]'}::vector, 'test-model', 2, 1, NOW(), NOW())
    `;

    const result = await getRecommendedEvents({ userId });

    expect(result.events.map((e) => e.id)).toEqual([event.id]);
    expect(result.model).toBeUndefined();
  });
});
