/**
 * Seed realistic public demo events owned by a synthetic organizer.
 *
 *   npm run seed:demo -- --allow-writes
 *   PROBE_ALLOW=1 npm run seed:demo
 *
 * Refuses to write until requireProbeTarget confirms the target explicitly.
 *
 * Idempotent: rows are keyed by fixed title + the seed organizer id. Existing
 * future rows are left alone, expired rows are re-dated to their rolling
 * offset, and rows without a current-provider embedding are re-embedded.
 * Embeddings go through the same provider path as the app.
 */
import 'dotenv/config'
import { prisma } from '../src/db'
import { eventEmbeddingText } from '../src/lib/ai/embeddings'
import {
  embeddingModelName,
  embeddingProvider,
  type EmbeddingResult,
} from '../src/lib/ai/embeddings-provider'
import {
  DEFAULT_TIME_ZONE,
  addDaysInZone,
  dayKeyIn,
  isValidTimeZone,
  zonedTimeToUtc,
} from '../src/lib/time'
import {
  DEMO_EVENTS,
  DEMO_ORGANIZER_ID,
  DEMO_ORGANIZER_NAME,
  type DemoEventSeed,
} from './demo-events.data'
import {
  EMBED_BATCH_SIZE,
  chunk,
  embedBatch,
  errorMessage,
  isPermanentFailure,
} from './lib/embed-batches'
import { requireProbeTarget } from './preflight'

type ExistingRow = {
  id: string
  title: string
  date: Date
  timeZone: string | null
  embeddingModel: string | null
  embeddingDimensions: number | null
  hasEmbedding: boolean
}

type PendingRow = {
  kind: 'add' | 'refresh'
  def: DemoEventSeed
  date: Date
  existingId?: string
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** Local date + time for a seed's rolling offset, converted to UTC. */
function seedDate(def: DemoEventSeed, now: Date, timeZone: string): Date {
  const shifted = addDaysInZone(now, def.dayOffset, timeZone)
  const key = dayKeyIn(shifted, timeZone)
  return zonedTimeToUtc(
    `${key}T${pad(def.hour)}:${pad(def.minute)}`,
    timeZone,
  )
}

function validateSeedDefinitions(): string[] {
  const errors: string[] = []
  const titles = new Set<string>()
  for (const def of DEMO_EVENTS) {
    if (titles.has(def.title)) errors.push(`duplicate seed title: ${def.title}`)
    titles.add(def.title)
    if (!Number.isInteger(def.dayOffset) || def.dayOffset < 1) {
      errors.push(`invalid dayOffset for: ${def.title}`)
    }
    if (def.title.trim() !== def.title || def.title.length === 0) {
      errors.push(`invalid title: "${def.title}"`)
    }
  }
  return errors
}

async function insertEvent(
  def: DemoEventSeed,
  date: Date,
  timeZone: string,
  result: EmbeddingResult,
): Promise<void> {
  await prisma.$queryRaw`
    INSERT INTO "Event" (
      "id", "title", "description", "date", "timeZone", "location",
      "maxAttendees", "isPublic", "category", "createdAt", "updatedAt",
      "userId", "organizerName",
      "embedding", "embeddedAt", "embeddingModel", "embeddingDimensions"
    )
    VALUES (
      gen_random_uuid()::text, ${def.title}, ${def.description}, ${date},
      ${timeZone}, ${def.location}, ${def.maxAttendees}, true,
      ${def.category}::"EventCategory", NOW(), NOW(),
      ${DEMO_ORGANIZER_ID}, ${DEMO_ORGANIZER_NAME},
      ${JSON.stringify(result.embedding)}::vector, NOW(), ${result.model},
      ${result.embedding.length}
    )
    RETURNING "id"
  `
}

async function refreshEmbedding(
  id: string,
  result: EmbeddingResult,
): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "Event"
    SET "embedding" = ${JSON.stringify(result.embedding)}::vector,
        "embeddedAt" = NOW(),
        "embeddingModel" = ${result.model},
        "embeddingDimensions" = ${result.embedding.length},
        "updatedAt" = NOW()
    WHERE "id" = ${id}
  `
}

async function main(): Promise<void> {
  requireProbeTarget('seed-demo-events')
  const definitionErrors = validateSeedDefinitions()
  if (definitionErrors.length > 0) {
    for (const err of definitionErrors) console.error(err)
    process.exitCode = 1
    return
  }

  const zoneRaw = process.env.APP_TIME_ZONE?.trim() || DEFAULT_TIME_ZONE
  if (!isValidTimeZone(zoneRaw)) {
    console.error(`APP_TIME_ZONE is not a valid IANA zone: ${zoneRaw}`)
    process.exitCode = 1
    return
  }
  const timeZone = zoneRaw
  const now = new Date()

  const provider = embeddingProvider()
  const configuredModel = embeddingModelName()
  console.log(
    `Seeding ${DEMO_EVENTS.length} demo event(s) as "${DEMO_ORGANIZER_NAME}" ` +
      `(userId=${DEMO_ORGANIZER_ID}); provider=${provider} model=${configuredModel} zone=${timeZone}`,
  )

  const existingRows = await prisma.$queryRaw<ExistingRow[]>`
    SELECT "id", "title", "date", "timeZone", "embeddingModel",
           "embeddingDimensions", ("embedding" IS NOT NULL) AS "hasEmbedding"
    FROM "Event"
    WHERE "userId" = ${DEMO_ORGANIZER_ID}
    ORDER BY "createdAt"
  `
  const existingByTitle = new Map<string, ExistingRow>()
  for (const row of existingRows) {
    if (!existingByTitle.has(row.title)) existingByTitle.set(row.title, row)
  }

  let added = 0
  let redated = 0
  let refreshed = 0
  let skipped = 0
  let failed = 0
  let handled = 0

  const pending: PendingRow[] = []

  for (const def of DEMO_EVENTS) {
    const targetDate = seedDate(def, now, timeZone)
    const existing = existingByTitle.get(def.title)

    if (!existing) {
      pending.push({ kind: 'add', def, date: targetDate })
      continue
    }

    let touched = false
    if (existing.date.getTime() < now.getTime()) {
      await prisma.event.update({
        where: { id: existing.id },
        data: { date: targetDate, timeZone },
      })
      redated++
      touched = true
    }

    const embeddingCurrent =
      existing.hasEmbedding &&
      existing.embeddingDimensions != null &&
      existing.embeddingModel === configuredModel
    if (!embeddingCurrent) {
      pending.push({
        kind: 'refresh',
        def,
        date: targetDate,
        existingId: existing.id,
      })
    } else {
      handled++
      if (!touched) skipped++
    }
  }

  const batches = chunk(pending, EMBED_BATCH_SIZE)
  let fatal = false

  for (const batch of batches) {
    let results: EmbeddingResult[]
    try {
      results = await embedBatch(
        batch.map((row) =>
          eventEmbeddingText({
            title: row.def.title,
            description: row.def.description,
            category: row.def.category,
            location: row.def.location,
            organizerName: DEMO_ORGANIZER_NAME,
          }),
        ),
        {
          onRetry: ({ attempt, maxAttempts, delayMs, error }) => {
            console.warn(
              `  seed retry ${attempt}/${maxAttempts - 1} in ${delayMs}ms: ${errorMessage(error)}`,
            )
          },
        },
      )
    } catch (error) {
      if (isPermanentFailure(error)) {
        console.error(`Seed embedding failed permanently: ${errorMessage(error)}`)
        failed += batch.length
        handled += batch.length
        fatal = true
        break
      }
      failed += batch.length
      handled += batch.length
      console.error(
        `Seed batch failed after retries (${batch.length} row(s)): ${errorMessage(error)}`,
      )
      console.error(`  titles: ${batch.map((row) => row.def.title).join(' | ')}`)
      continue
    }

    for (let i = 0; i < batch.length; i++) {
      const task = batch[i]
      const result = results[i]
      if (!result || result.embedding.length === 0 || !result.model) {
        failed++
        handled++
        console.error(`Provider returned a malformed result for: ${task.def.title}`)
        continue
      }
      try {
        if (task.kind === 'add') {
          await insertEvent(task.def, task.date, timeZone, result)
          added++
          handled++
        } else if (task.existingId) {
          await refreshEmbedding(task.existingId, result)
          refreshed++
          handled++
        }
      } catch (error) {
        failed++
        handled++
        console.error(`Failed to write "${task.def.title}": ${errorMessage(error)}`)
      }
    }

    console.log(
      `Seed progress: ${handled}/${DEMO_EVENTS.length} handled ` +
        `(added=${added} redated=${redated} refreshed=${refreshed} skipped=${skipped} failed=${failed})`,
    )
  }

  console.log('\nSeed summary')
  console.log(`added=${added}`)
  console.log(`redated=${redated}`)
  console.log(`embedding-refreshed=${refreshed}`)
  console.log(`skipped=${skipped}`)
  console.log(`failed=${failed}`)

  if (failed > 0 || fatal) process.exitCode = 1
}

main()
  .catch((error: unknown) => {
    console.error(errorMessage(error))
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
