import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { baseUrl } from './helpers/server';
import { request } from './helpers/client';
import { resetAiStub, setAiStub } from './helpers/ai-stub';
import { prisma, resetDomainTables } from '../support/db';
import { makeEvent } from '../support/factories';
import { RATE_LIMITS, SHARED_RATE_LIMIT_SUBJECT } from '@/lib/rate-limit';

beforeEach(async () => {
  await resetDomainTables();
  resetAiStub();
});

afterEach(() => {
  resetAiStub();
});

const SEMANTIC_UNAVAILABLE =
  'Semantic search is temporarily unavailable; showing text matches only.';
const INTERPRETED_NOTICE =
  'Showing results interpreted from your AI search.';

describe('browse page AI degradation', () => {
  it('renders a usable keyword listing when the embedding provider fails', async () => {
    const event = await makeEvent({
      title: 'Needle Jazz Night',
      isPublic: true,
    });

    const res = await request(`${baseUrl}/events?q=Needle&nl=1`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).toContain(SEMANTIC_UNAVAILABLE);
    expect(html).toContain(INTERPRETED_NOTICE);
  });

  it('keeps attempting semantic search when the NL parse fell back', async () => {
    const event = await makeEvent({
      title: 'Needle Raw Query',
      isPublic: true,
    });

    // nlFallback is display-only: the embedding failure notice proves the
    // semantic path was still attempted for the raw query.
    const res = await request(`${baseUrl}/events?q=Needle&nl=1&nlFallback=1`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).toContain(SEMANTIC_UNAVAILABLE);
    expect(html).not.toContain(INTERPRETED_NOTICE);
  });

  it('keeps plain filter-bar queries on the normal browse path', async () => {
    const event = await makeEvent({
      title: 'Needle Plain Search',
      isPublic: true,
    });

    const res = await request(`${baseUrl}/events?q=Needle`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    // Plain q must not reach the semantic path, even though the embedding
    // provider is failing in this suite.
    expect(html).not.toContain(SEMANTIC_UNAVAILABLE);
    expect(html).not.toContain(INTERPRETED_NOTICE);
  });

  it('keeps LIKE escaping and sort for plain search queries', async () => {
    const percent = await makeEvent({ title: '100% Done', isPublic: true });
    const other = await makeEvent({ title: 'Unrelated Picnic', isPublic: true });
    const early = await makeEvent({
      title: 'Sort Match Early',
      isPublic: true,
      createdAt: new Date(Date.now() - 3_000),
    });
    const late = await makeEvent({
      title: 'Sort Match Late',
      isPublic: true,
      createdAt: new Date(Date.now() - 1_000),
    });

    const percentRes = await request(`${baseUrl}/events?q=%25`);
    const percentHtml = await percentRes.text();
    expect(percentRes.status).toBe(200);
    expect(percentHtml).toContain(percent.title);
    expect(percentHtml).not.toContain(other.title);
    expect(percentHtml).not.toContain(SEMANTIC_UNAVAILABLE);

    const sortRes = await request(
      `${baseUrl}/events?q=${encodeURIComponent('Sort Match')}&sort=newest`,
    );
    const sortHtml = await sortRes.text();
    expect(sortRes.status).toBe(200);
    expect(sortHtml).toContain(early.title);
    expect(sortHtml).toContain(late.title);
    expect(sortHtml.indexOf(late.title)).toBeLessThan(
      sortHtml.indexOf(early.title),
    );
  });

  it('renders the keyword listing and notice when the semantic rate limit is exhausted', async () => {
    setAiStub({ embeddings: 'ok' });
    const token = `needle${Date.now().toString(36)}`;
    const event = await makeEvent({
      title: `Keyword Fallback ${token}`,
      isPublic: true,
    });
    // Proxy trust is off in this suite, so a forged x-forwarded-for must map
    // to the shared bucket: seeding that bucket blocks this request too.
    await prisma.rateLimit.create({
      data: {
        key: `semanticSearch:${SHARED_RATE_LIMIT_SUBJECT}`,
        count: RATE_LIMITS.semanticSearch.limit,
        windowStart: new Date(),
      },
    });

    const res = await request(
      `${baseUrl}/events?q=${encodeURIComponent(token)}&nl=1`,
      { headers: { 'x-forwarded-for': '203.0.113.77' } },
    );
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).toContain(SEMANTIC_UNAVAILABLE);
  });

  it('does not show an embedding-pending marker on public cards', async () => {
    const event = await makeEvent({
      title: 'Unembedded Public Event',
      isPublic: true,
    });

    const res = await request(
      `${baseUrl}/events?q=${encodeURIComponent('Unembedded Public Event')}`,
    );
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).not.toContain('embedding pending');
  });

  it('uses semantic ranking after a chat parse fallback while embeddings work', async () => {
    setAiStub({ embeddings: 'ok', chat: 'fail', vector: [1, 0] });
    const event = await makeEvent({
      title: 'Hidden Lantern Picnic',
      description: 'An evening gathering with music by the water.',
      isPublic: true,
    });
    await prisma.$executeRaw`
      UPDATE "Event"
      SET "embedding" = ${JSON.stringify([1, 0])}::vector,
          "embeddingModel" = ${'@cf/baai/bge-m3'},
          "embeddingDimensions" = ${2},
          "embeddedAt" = NOW()
      WHERE "id" = ${event.id}
    `;

    // The raw query shares no words with the event; it can only be found by
    // semantic ranking. nlFallback=1 is what the client sends after the chat
    // parse fails and falls back to the raw query.
    const res = await request(
      `${baseUrl}/events?q=${encodeURIComponent('zebra-quasar')}&nl=1&nlFallback=1`,
    );
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).not.toContain(SEMANTIC_UNAVAILABLE);
    expect(html).not.toContain(INTERPRETED_NOTICE);
  });
});
