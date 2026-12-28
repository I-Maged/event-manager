/**
 * Re-embed every Event and Comment row with the configured provider, then
 * recompute every UserTaste vector from the refreshed event embeddings.
 *
 *   npm run reembed:all -- --allow-writes
 *   PROBE_ALLOW=1 npm run reembed:all
 *
 * Refuses to write until requireProbeTarget confirms the target explicitly.
 *
 * Unlike the old backfills this script never filters on "embedding" IS NULL:
 * every row is re-embedded and overwritten in place, so rows embedded with a
 * previous model become eligible again. No rows are deleted.
 */
import 'dotenv/config'
import { prisma } from '../src/db'
import { eventEmbeddingText } from '../src/lib/ai/embeddings'
import {
  embeddingModelName,
  embeddingProvider,
  type EmbeddingResult,
} from '../src/lib/ai/embeddings-provider'
import { recomputeUserTaste } from '../src/lib/ai/taste'
import { requireProbeTarget } from './preflight'
import {
  EMBED_BATCH_SIZE,
  chunk,
  embedBatch,
  errorMessage,
  isPermanentFailure,
} from './lib/embed-batches'

type TableStats = {
  succeeded: number
  failed: number
  notProcessed: number
}

type EmbeddableRow = { id: string; text: string }

class FatalEmbedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FatalEmbedError'
  }
}

const emptyTableStats = (): TableStats => ({
  succeeded: 0,
  failed: 0,
  notProcessed: 0,
})

async function reembedTable(
  table: 'Event' | 'Comment',
  rows: EmbeddableRow[],
  write: (row: EmbeddableRow, result: EmbeddingResult) => Promise<void>,
  stats: TableStats,
): Promise<void> {
  const total = rows.length
  const batches = chunk(rows, EMBED_BATCH_SIZE)
  let processed = 0

  console.log(
    `${table}: ${total} row(s) in ${batches.length} batch(es) of up to ${EMBED_BATCH_SIZE}`,
  )

  for (const batch of batches) {
    let results: EmbeddingResult[]
    try {
      results = await embedBatch(
        batch.map((row) => row.text),
        {
          onRetry: ({ attempt, maxAttempts, delayMs, error }) => {
            console.warn(
              `  ${table} retry ${attempt}/${maxAttempts - 1} in ${delayMs}ms: ${errorMessage(error)}`,
            )
          },
        },
      )
    } catch (error) {
      if (isPermanentFailure(error)) {
        stats.notProcessed += total - processed
        throw new FatalEmbedError(
          `${table} batch failed permanently: ${errorMessage(error)}`,
        )
      }
      // Transient failures that survived every retry: mark this batch failed,
      // keep going with the remaining batches.
      stats.failed += batch.length
      processed += batch.length
      console.error(
        `${table} batch failed after retries (${batch.length} row(s)): ${errorMessage(error)}`,
      )
      console.error(`  ids: ${batch.map((row) => row.id).join(', ')}`)
      console.log(
        `${table} ${processed}/${total} processed (ok=${stats.succeeded} failed=${stats.failed})`,
      )
      continue
    }

    for (let i = 0; i < batch.length; i++) {
      const row = batch[i]
      const result = results[i]
      if (!result || result.embedding.length === 0 || !result.model) {
        stats.notProcessed += total - processed
        throw new FatalEmbedError(
          `${table} provider returned a malformed result for row ${row.id}`,
        )
      }
      try {
        await write(row, result)
      } catch (error) {
        stats.notProcessed += total - processed
        throw new FatalEmbedError(
          `${table} database write failed for row ${row.id}: ${errorMessage(error)}`,
        )
      }
    }

    stats.succeeded += batch.length
    processed += batch.length
    const model = results[results.length - 1]?.model ?? 'unknown'
    console.log(
      `${table} ${processed}/${total} processed (ok=${stats.succeeded} failed=${stats.failed}) model=${model}`,
    )
  }
}

async function updateEventEmbedding(row: EmbeddableRow, result: EmbeddingResult) {
  await prisma.$executeRaw`
    UPDATE "Event"
    SET "embedding" = ${JSON.stringify(result.embedding)}::vector,
        "embeddedAt" = NOW(),
        "embeddingModel" = ${result.model},
        "embeddingDimensions" = ${result.embedding.length}
    WHERE "id" = ${row.id}
  `
}

async function updateCommentEmbedding(
  row: EmbeddableRow,
  result: EmbeddingResult,
) {
  await prisma.$executeRaw`
    UPDATE "Comment"
    SET "embedding" = ${JSON.stringify(result.embedding)}::vector,
        "embeddedAt" = NOW(),
        "embeddingModel" = ${result.model},
        "embeddingDimensions" = ${result.embedding.length}
    WHERE "id" = ${row.id}
  `
}

async function main(): Promise<void> {
  requireProbeTarget('reembed-all')
  const provider = embeddingProvider()
  const configuredModel = embeddingModelName()
  console.log(`Embedding provider: ${provider} (configured model: ${configuredModel})`)

  const eventStats = emptyTableStats()
  const commentStats = emptyTableStats()
  const tasteStats = {
    recomputed: 0,
    cleared: 0,
    failed: 0,
    total: 0,
    skipped: false,
  }

  let fatal = false
  let eventPhaseAborted = false

  const eventRows = await prisma.$queryRaw<
    {
      id: string
      title: string
      description: string
      category: string
      location: string
      organizerName: string | null
    }[]
  >`
    SELECT "id", "title", "description", "category"::text AS category,
           "location", "organizerName"
    FROM "Event"
    ORDER BY "id"
  `
  const eventItems: EmbeddableRow[] = eventRows.map((event) => ({
    id: event.id,
    text: eventEmbeddingText(event),
  }))

  try {
    await reembedTable('Event', eventItems, updateEventEmbedding, eventStats)
  } catch (error) {
    fatal = true
    eventPhaseAborted = true
    console.error(errorMessage(error))
  }

  if (!fatal) {
    const commentRows = await prisma.$queryRaw<{ id: string; body: string }[]>`
      SELECT "id", "body"
      FROM "Comment"
      ORDER BY "id"
    `
    const commentItems: EmbeddableRow[] = commentRows.map((comment) => ({
      id: comment.id,
      text: comment.body,
    }))
    try {
      await reembedTable(
        'Comment',
        commentItems,
        updateCommentEmbedding,
        commentStats,
      )
    } catch (error) {
      fatal = true
      console.error(errorMessage(error))
    }
  }

  const eventsOk =
    !eventPhaseAborted &&
    eventStats.failed === 0 &&
    eventStats.notProcessed === 0

  // Taste vectors are derived from event vectors only. Comment failures never
  // block this phase; Event failures always do.
  if (eventsOk) {
    const users = await prisma.$queryRaw<{ userId: string }[]>`
      SELECT "userId" FROM "UserTaste"
      UNION
      SELECT DISTINCT "userId" FROM "RSVP"
      ORDER BY "userId"
    `
    tasteStats.total = users.length
    console.log(`UserTaste: recomputing for ${users.length} user(s)`)
    for (let i = 0; i < users.length; i++) {
      const { userId } = users[i]
      try {
        const avg = await recomputeUserTaste(userId)
        if (avg) tasteStats.recomputed++
        else tasteStats.cleared++
      } catch (error) {
        tasteStats.failed++
        console.error(`UserTaste failed for ${userId}: ${errorMessage(error)}`)
      }
      if ((i + 1) % 25 === 0 || i + 1 === users.length) {
        console.log(
          `UserTaste ${i + 1}/${users.length} processed (recomputed=${tasteStats.recomputed} cleared=${tasteStats.cleared} failed=${tasteStats.failed})`,
        )
      }
    }
  } else {
    tasteStats.skipped = true
    console.log('UserTaste: skipped because not every Event row was re-embedded')
  }

  console.log('\nSummary')
  console.log('Table      Succeeded  Failed  Not processed')
  console.log(
    `Event      ${String(eventStats.succeeded).padEnd(10)} ${String(eventStats.failed).padEnd(7)} ${eventStats.notProcessed}`,
  )
  console.log(
    `Comment    ${String(commentStats.succeeded).padEnd(10)} ${String(commentStats.failed).padEnd(7)} ${commentStats.notProcessed}`,
  )
  console.log(
    `UserTaste  ${String(tasteStats.recomputed).padEnd(10)} ${String(tasteStats.failed).padEnd(7)} ${tasteStats.skipped ? tasteStats.total : 0}  (cleared=${tasteStats.cleared}, users=${tasteStats.total})`,
  )

  const failed =
    fatal ||
    eventStats.failed > 0 ||
    eventStats.notProcessed > 0 ||
    commentStats.failed > 0 ||
    commentStats.notProcessed > 0 ||
    tasteStats.failed > 0 ||
    tasteStats.skipped

  if (failed) process.exitCode = 1
}

main()
  .catch((error: unknown) => {
    console.error(errorMessage(error))
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
