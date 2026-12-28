/**
 * Read-only calibration for the semantic-event search cutoffs.
 *
 *   npx tsx scripts/search-calibration.ts
 *
 * Embeds a fixed set of on-topic and deliberately off-topic queries with the
 * configured provider, then prints the top similarity and keyword-rank matches
 * from the public, upcoming event corpus. Use the table to choose
 * DEFAULT_MIN_SIMILARITY and MIN_KEYWORD_RANK in src/lib/ai/search-config.ts.
 * No rows are written and no credentials are printed. Recorded outputs live
 * beside this script as `search-calibration-<YYYY-MM-DD>.md`.
 */
import 'dotenv/config'
import { prisma } from '../src/db'
import { embedTexts } from '../src/lib/ai/embeddings-provider'
import {
  MIN_KEYWORD_RANK,
  searchMinSimilarity,
} from '../src/lib/ai/search-config'

type Label = 'on-topic' | 'off-topic'

const QUERIES: { label: Label; query: string }[] = [
  { label: 'on-topic', query: 'live acoustic music in Berlin' },
  { label: 'on-topic', query: 'AI retrieval engineering meetup' },
  { label: 'on-topic', query: 'vegetarian supper club' },
  { label: 'on-topic', query: 'contemporary art exhibition tour' },
  { label: 'on-topic', query: 'morning yoga class' },
  { label: 'on-topic', query: 'community repair cafe' },
  { label: 'on-topic', query: 'startup founders breakfast' },
  { label: 'on-topic', query: 'beginner SQL workshop' },
  { label: 'on-topic', query: '5k running group' },
  { label: 'on-topic', query: 'board game night' },
  { label: 'off-topic', query: 'quantum chromodynamics lecture' },
  { label: 'off-topic', query: 'corporate tax audit' },
  { label: 'off-topic', query: 'medieval falconry tournament' },
  { label: 'off-topic', query: 'deep sea coral taxonomy' },
  { label: 'off-topic', query: 'penguin migration patterns' },
  { label: 'off-topic', query: 'fusion reactor plasma instability' },
]

type CalibrationRow = {
  id: string
  title: string
  similarity: number | null
  keyword_rank: number
}

function fmt(value: number | null): string {
  return value == null ? '   NULL' : value.toFixed(4)
}

function printTop(
  heading: string,
  rows: CalibrationRow[],
  sort: (a: CalibrationRow, b: CalibrationRow) => number,
): void {
  console.log(heading)
  const top = [...rows].sort(sort).slice(0, 5)
  if (top.length === 0) {
    console.log('  (no eligible rows)')
    return
  }
  top.forEach((row, index) => {
    console.log(
      `  ${index + 1}. similarity=${fmt(row.similarity)} keyword_rank=${fmt(row.keyword_rank)}  ${row.title}`,
    )
  })
}

async function main(): Promise<void> {
  const minSimilarity = searchMinSimilarity()
  const results = await embedTexts(QUERIES.map((entry) => entry.query))
  const first = results[0]
  if (!first) throw new Error('Provider returned no query embeddings.')

  const model = first.model
  const dimensions = first.embedding.length
  const now = new Date()

  console.log(
    `Calibration corpus: public, upcoming events (model=${model}, dims=${dimensions})`,
  )
  console.log(
    `Current cutoffs: similarity >= ${minSimilarity}, keyword_rank >= ${MIN_KEYWORD_RANK}`,
  )
  console.log(
    'Note: PostgreSQL ts_rank returns 1e-20 for no lexical match; values below 0.0001 display as 0.0000.',
  )
  console.log('')

  for (let i = 0; i < QUERIES.length; i += 1) {
    const { label, query } = QUERIES[i]!
    const result = results[i]!
    const vector = JSON.stringify(result.embedding)

    // Same similarity/keyword expressions as the search, without the cutoff
    // or pagination, so the full distribution is visible.
    const rows = await prisma.$queryRaw<CalibrationRow[]>`
      WITH filtered AS (
        SELECT
          e."id",
          e."title",
          CASE
            WHEN e."embeddingModel" = ${result.model}
             AND e."embeddingDimensions" = ${result.embedding.length}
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
            websearch_to_tsquery('english', ${query}::text)
          ) AS keyword_rank
        FROM "Event" e
        WHERE e."isPublic" = true
          AND e."date" >= ${now}::timestamptz
      )
      SELECT "id", "title", similarity, keyword_rank
      FROM filtered
    `

    const semanticPass = rows.filter(
      (row) => row.similarity != null && row.similarity >= minSimilarity,
    )
    const keywordPass = rows.filter(
      (row) => row.keyword_rank >= MIN_KEYWORD_RANK,
    )
    const combined = rows.filter(
      (row) =>
        (row.similarity != null && row.similarity >= minSimilarity) ||
        row.keyword_rank >= MIN_KEYWORD_RANK,
    )
    const maxKeyword = rows.reduce(
      (max, row) => Math.max(max, row.keyword_rank),
      0,
    )

    console.log(
      `[${label}] "${query}"  (eligible=${rows.length}, max_keyword=${fmt(maxKeyword)})`,
    )
    printTop(
      '  Top 5 by similarity:',
      rows,
      (a, b) =>
        (b.similarity ?? -Infinity) - (a.similarity ?? -Infinity) ||
        b.keyword_rank - a.keyword_rank,
    )
    printTop(
      '  Top 5 by keyword_rank:',
      rows.filter((row) => row.keyword_rank > 1e-6),
      (a, b) =>
        b.keyword_rank - a.keyword_rank ||
        (b.similarity ?? -Infinity) - (a.similarity ?? -Infinity),
    )
    console.log(
      `  Pass current cutoffs: similarity=${semanticPass.length}, keyword=${keywordPass.length}, combined=${combined.length}`,
    )
    if (combined.length === 0) console.log('  RETURNED: 0 rows')
    console.log('')
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
