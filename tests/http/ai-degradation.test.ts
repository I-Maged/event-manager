import { beforeEach, describe, expect, it } from 'vitest';
import { baseUrl } from './helpers/server';
import { request } from './helpers/client';
import { resetDomainTables } from '../support/db';
import { makeEvent } from '../support/factories';

beforeEach(async () => {
  await resetDomainTables();
});

describe('browse page AI degradation', () => {
  it('renders a usable keyword listing when the embedding provider fails', async () => {
    const event = await makeEvent({
      title: 'Needle Jazz Night',
      isPublic: true,
    });

    const res = await request(
      `${baseUrl}/events?q=Needle&nl=1`,
    );
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).toContain(
      'Semantic search is temporarily unavailable; showing text matches only.',
    );
    expect(html).toContain(
      'Showing results interpreted from your AI search.',
    );
  });

  it('keeps attempting semantic search when the NL parse fell back', async () => {
    const event = await makeEvent({
      title: 'Needle Raw Query',
      isPublic: true,
    });

    // nlFallback is display-only: the embedding failure notice proves the
    // semantic path was still attempted for the raw query.
    const res = await request(
      `${baseUrl}/events?q=Needle&nl=1&nlFallback=1`,
    );
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).toContain(
      'Semantic search is temporarily unavailable; showing text matches only.',
    );
    expect(html).not.toContain(
      'Showing results interpreted from your AI search.',
    );
  });

  it('attempts semantic search for a plain query and degrades to keyword matches', async () => {
    const event = await makeEvent({
      title: 'Needle Plain Search',
      isPublic: true,
    });

    const res = await request(`${baseUrl}/events?q=Needle`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain(event.title);
    expect(html).toContain(
      'Semantic search is temporarily unavailable; showing text matches only.',
    );
  });
});
