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
import { clearQueryEmbeddingCache } from '@/lib/ai/query-embedding-cache';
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
) {
  await prisma.$executeRaw`
    UPDATE "Event"
    SET "embedding" = ${vector ? JSON.stringify(vector) : null}::vector,
        "embeddingModel" = ${model},
        "embeddingDimensions" = ${dimensions},
        "embeddedAt" = ${vector ? new Date() : null}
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
  clearQueryEmbeddingCache();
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
  it('averages only events matching the current model/dimensions and stores metadata', async () => {
    const userId = uniqueId('taste-user');
    const matching = await makeEvent({ title: 'Matching' });
    const wrongModel = await makeEvent({ title: 'Wrong model' });
    await makeRsvp({ eventId: matching.id, userId, status: 'GOING' });
    await makeRsvp({ eventId: wrongModel.id, userId, status: 'GOING' });
    await setEventEmbedding(matching.id, [1, 0, 0], 'test-model', 3);
    await setEventEmbedding(wrongModel.id, [0, 1, 0], 'other-model', 3);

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

  it('falls back to keyword results when the search query itself fails', async () => {
    provider.embedText.mockResolvedValue({ embedding: [1, 0], model: 'test-model' });
    const poison = await makeEvent({ title: 'Poison Metadata' });
    const safe = await makeEvent({ title: 'Needle Safe Listing' });
    // Metadata claims 2 dimensions while the stored vector has 3; the CASE
    // guard trusts metadata, so the similarity operator raises on this row.
    await prisma.$executeRaw`
      UPDATE "Event"
      SET "embedding" = ${'[1,0,0]'}::vector,
          "embeddingModel" = 'test-model',
          "embeddingDimensions" = 2,
          "embeddedAt" = NOW()
      WHERE "id" = ${poison.id}
    `;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await semanticEventSearch({ ...baseParams, q: 'Needle' });

    expect(result.semanticUnavailable).toBe(true);
    expect(result.events.map((e) => e.id)).toEqual([safe.id]);
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain('query failed');
    errorSpy.mockRestore();
  });

  it('escapes LIKE metacharacters on the degraded keyword path', async () => {
    provider.embedText.mockRejectedValue(new Error('provider down'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const literal = await makeEvent({ title: '100% Done' });
    const other = await makeEvent({ title: 'Unrelated Picnic' });

    const result = await semanticEventSearch({ ...baseParams, q: '%' });

    expect(result.semanticUnavailable).toBe(true);
    expect(result.events.map((e) => e.id)).toEqual([literal.id]);
    expect(result.events.map((e) => e.id)).not.toContain(other.id);
    errorSpy.mockRestore();
  });
});

describe('semantic event search cutoffs and pagination', () => {
  it('returns zero rows when similarity is below the cutoff and no keyword matches', async () => {
    provider.embedText.mockResolvedValue({ embedding: [0, 1], model: 'test-model' });
    const event = await makeEvent({
      title: 'Kite Festival',
      description: 'An afternoon of outdoor kites.',
    });
    await setEventEmbedding(event.id, [1, 0], 'test-model', 2);

    const result = await semanticEventSearch({ ...baseParams, q: 'zebra' });

    expect(result.semanticUnavailable).toBe(false);
    expect(result.events).toEqual([]);
    expect(result.total).toBe(0);
    expect(result.page).toBe(1);
    expect(result.pageCount).toBe(1);
  });

  it('keeps an exact keyword match even when similarity is below the cutoff', async () => {
    provider.embedText.mockResolvedValue({ embedding: [0, 1], model: 'test-model' });
    const event = await makeEvent({
      title: 'Needle',
      description: 'Needle needle needle: a workshop on needles.',
    });
    const unrelated = await makeEvent({
      title: 'Kite Festival',
      description: 'Kites by the lake.',
    });
    await setEventEmbedding(event.id, [1, 0], 'test-model', 2);
    await setEventEmbedding(unrelated.id, [1, 0], 'test-model', 2);

    const result = await semanticEventSearch({ ...baseParams, q: 'needle' });

    expect(result.semanticUnavailable).toBe(false);
    expect(result.events.map((e) => e.id)).toEqual([event.id]);
    expect(result.total).toBe(1);
  });

  it('orders equal similarity by keyword_rank before date', async () => {
    provider.embedText.mockResolvedValue({ embedding: [1, 0], model: 'test-model' });
    const earlier = await makeEvent({
      title: 'Needle',
      date: new Date(Date.now() + 1 * 24 * 60 * 60 * 1000),
    });
    const later = await makeEvent({
      title: 'Needle Needle Needle Needle',
      description:
        'Needle needle needle needle needle needle needle needle needle needle.',
      date: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    });
    await setEventEmbedding(earlier.id, [1, 0], 'test-model', 2);
    await setEventEmbedding(later.id, [1, 0], 'test-model', 2);

    const result = await semanticEventSearch({ ...baseParams, q: 'needle' });

    expect(result.events.map((e) => e.id)).toEqual([later.id, earlier.id]);
  });

  it('returns the total count and clamps pages in the same round trip', async () => {
    provider.embedText.mockResolvedValue({ embedding: [1, 0], model: 'test-model' });
    const dates = [3, 1, 2].map(
      (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000),
    );
    const created = [];
    for (const date of dates) {
      const event = await makeEvent({
        title: `Needle Event ${date.toISOString()}`,
        date,
      });
      await setEventEmbedding(event.id, [1, 0], 'test-model', 2);
      created.push(event);
    }
    const ordered = [created[1]!, created[2]!, created[0]!];

    const first = await semanticEventSearch({ ...baseParams, q: 'zebra' }, 1, 2);
    expect(first.total).toBe(3);
    expect(first.pageCount).toBe(2);
    expect(first.page).toBe(1);
    expect(first.events.map((e) => e.id)).toEqual(
      ordered.slice(0, 2).map((e) => e.id),
    );

    const second = await semanticEventSearch({ ...baseParams, q: 'zebra' }, 2, 2);
    expect(second.total).toBe(3);
    expect(second.pageCount).toBe(2);
    expect(second.page).toBe(2);
    expect(second.events.map((e) => e.id)).toEqual([ordered[2]!.id]);

    const clamped = await semanticEventSearch({ ...baseParams, q: 'zebra' }, 99, 2);
    expect(clamped.page).toBe(2);
    expect(clamped.events.map((e) => e.id)).toEqual([ordered[2]!.id]);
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
