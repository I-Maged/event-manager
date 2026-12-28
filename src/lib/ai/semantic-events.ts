import { prisma } from '@/db'
import { embedText, embeddingModelName } from './embeddings-provider'
import { addDaysInZone } from '@/lib/time'
import type { EventListParams } from '@/lib/discovery'
import type { Event } from '@/generated/prisma'
import { getPublicEventsPageCore } from '@/lib/events'
import {
  SHARED_RATE_LIMIT_SUBJECT,
  enforceRateLimit,
} from '@/lib/rate-limit'
import { MIN_KEYWORD_RANK, searchMinSimilarity } from './search-config'
import {
  getCachedQueryEmbedding,
  setCachedQueryEmbedding,
} from './query-embedding-cache'

type SemanticEventRow = {
  total: number
  pageCount: number
  page: number
  id: string | null
  title: string | null
  description: string | null
  date: Date | string | null
  timeZone: string | null
  location: string | null
  maxAttendees: number | null
  isPublic: boolean | null
  category: string | null
  createdAt: Date | string | null
  updatedAt: Date | string | null
  userId: string | null
  organizerName: string | null
  inviteToken: string | null
  embeddedAt: Date | string | null
  embeddingModel: string | null
  embeddingDimensions: number | null
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value)
}

function rowToEvent(row: SemanticEventRow): Event {
  return {
    id: row.id as string,
    title: row.title as string,
    description: row.description as string,
    date: toDate(row.date as Date | string),
    timeZone: row.timeZone,
    location: row.location as string,
    maxAttendees: row.maxAttendees,
    isPublic: row.isPublic as boolean,
    category: row.category as Event['category'],
    createdAt: toDate(row.createdAt as Date | string),
    updatedAt: toDate(row.updatedAt as Date | string),
    userId: row.userId as string,
    organizerName: row.organizerName,
    inviteToken: row.inviteToken,
    embeddedAt: row.embeddedAt == null ? null : toDate(row.embeddedAt),
    embeddingModel: row.embeddingModel,
    embeddingDimensions: row.embeddingDimensions,
  }
}

/**
 * Semantic event search with a calibrated cosine-similarity cutoff and a
 * full-text keyword branch, both evaluated in one SQL statement.
 *
 * Scan cost: `Event.embedding` is an untyped pgvector column with no ANN
 * index, so the similarity expression scans every row that passes the hard
 * filters. That is an accepted trade at the current corpus size; revisit
 * indexing/typing before the eligible event count grows substantially.
 *
 * Ordering is similarity-first when a query is present. With no query the
 * existing browse query (and its date/newest/popular sort) is used unchanged.
 */
export async function semanticEventSearch(
  params: EventListParams,
  page = 1,
  pageSize = 12,
  opts: { rateLimitSubject?: string } = {},
) {
  const now = new Date()
  const trimmedQuery = params.q.trim()
  const take = Math.max(1, Math.floor(pageSize))

  if (!trimmedQuery) {
    const browse = await getPublicEventsPageCore(
      { ...params, page },
      now,
      take,
    )
    return { ...browse, semanticUnavailable: false }
  }

  const upper =
    params.when === 'any'
      ? null
      : addDaysInZone(
          now,
          params.when === 'today' ? 1 : params.when === 'week' ? 7 : 30,
        )
  const minSimilarity = searchMinSimilarity()
  const rateLimitSubject = opts.rateLimitSubject ?? SHARED_RATE_LIMIT_SUBJECT

  let semanticUnavailable = false
  let embedding: { embedding: number[]; model: string } | null = null
  try {
    const configuredModel = embeddingModelName()
    const cached = getCachedQueryEmbedding(configuredModel, trimmedQuery)
    if (cached) {
      embedding = cached
    } else {
      // Only cache misses can spend provider budget, so repeat/cached searches
      // do not consume the per-IP limiter or call the provider.
      const limited = await enforceRateLimit(
        'semanticSearch',
        rateLimitSubject,
      )
      if (limited) {
        semanticUnavailable = true
      } else {
        const result = await embedText(trimmedQuery)
        setCachedQueryEmbedding(configuredModel, trimmedQuery, result)
        embedding = result
      }
    }
  } catch (err) {
    console.error('semantic event search embedding failed', err)
    semanticUnavailable = true
  }

  if (!embedding) {
    // Provider failure or rate limit: render the existing keyword listing with
    // the existing unavailable notice instead of throwing.
    const fallback = await getPublicEventsPageCore(
      { ...params, q: trimmedQuery, page },
      now,
      take,
    )
    return { ...fallback, semanticUnavailable: true }
  }

  const vector = JSON.stringify(embedding.embedding)
  const model = embedding.model
  const dimensions = embedding.embedding.length

  try {
    // Every ${...} below is a bound parameter; SQL keywords/shape are static.
    const rows = await prisma.$queryRaw<SemanticEventRow[]>`
      WITH filtered AS (
        SELECT
          e."id", e."title", e."description", e."date", e."timeZone",
          e."location", e."maxAttendees", e."isPublic", e."category",
          e."createdAt", e."updatedAt", e."userId", e."organizerName",
          e."inviteToken", e."embeddedAt", e."embeddingModel",
          e."embeddingDimensions",
          CASE
            WHEN e."embeddingModel" = ${model}
             AND e."embeddingDimensions" = ${dimensions}
             AND e."embedding" IS NOT NULL
            THEN 1 - (e."embedding" <=> ${vector}::vector)
            ELSE NULL
          END AS similarity,
          ts_rank(
            to_tsvector(
              'english',
              e."title" || ' ' || e."description" || ' ' || e."location" || ' ' ||
              coalesce(e."organizerName", '')
            ),
            websearch_to_tsquery('english', ${trimmedQuery}::text)
          ) AS keyword_rank
        FROM "Event" e
        WHERE e."isPublic" = true
          AND e."date" >= ${now}::timestamptz
          AND (${upper}::timestamptz IS NULL OR e."date" < ${upper}::timestamptz)
          AND (${params.category}::"EventCategory" IS NULL OR e."category" = ${params.category}::"EventCategory")
          AND (${params.organizer}::text IS NULL OR e."userId" = ${params.organizer}::text)
      ),
      matched AS (
        SELECT *
        FROM filtered
        WHERE similarity >= ${minSimilarity}::float8
           OR keyword_rank >= ${MIN_KEYWORD_RANK}::real
      ),
      bounds AS (
        SELECT
          count(*)::int AS total,
          greatest(1, ceil(count(*)::numeric / ${take}::int)::int) AS "pageCount"
        FROM matched
      ),
      page_bounds AS (
        SELECT
          total,
          "pageCount",
          least(greatest(${page}::int, 1), "pageCount") AS page
        FROM bounds
      )
      SELECT
        pb.total, pb."pageCount", pb.page,
        p."id", p."title", p."description", p."date", p."timeZone",
        p."location", p."maxAttendees", p."isPublic", p."category",
        p."createdAt", p."updatedAt", p."userId", p."organizerName",
        p."inviteToken", p."embeddedAt", p."embeddingModel",
        p."embeddingDimensions"
      FROM page_bounds pb
      LEFT JOIN LATERAL (
        SELECT m.*
        FROM matched m
        ORDER BY m.similarity DESC NULLS LAST, m.keyword_rank DESC,
                 m."date" ASC, m."id" ASC
        LIMIT ${take}::int
        OFFSET ((pb.page - 1) * ${take}::int)
      ) p ON true
    `

    const meta = rows[0]
    if (!meta) {
      return {
        events: [] as Event[],
        total: 0,
        page: 1,
        pageCount: 1,
        semanticUnavailable,
      }
    }

    const events = rows
      .filter((row) => row.id !== null)
      .map((row) => rowToEvent(row))

    return {
      events,
      total: Number(meta.total),
      page: Number(meta.page),
      pageCount: Number(meta.pageCount),
      semanticUnavailable,
    }
  } catch (err) {
    console.error('semantic event search query failed', err)
  }

  const fallback = await getPublicEventsPageCore(
    { ...params, q: trimmedQuery, page },
    now,
    take,
  )
  return { ...fallback, semanticUnavailable: true }
}
