/**
 * Seed realistic public demo events owned by a synthetic organizer.
 *
 *   npm run seed:demo -- --allow-writes
 *   PROBE_ALLOW=1 npm run seed:demo
 *
 * Refuses to write until requireProbeTarget confirms the target explicitly.
 *
 * Idempotent: rows are keyed by fixed title + the seed organizer id. Existing
 * future rows keep their date, expired rows are re-dated to their rolling
 * offset, and rows without a current-provider embedding (or with the old
 * organizer name) are re-embedded and renamed together. Embeddings go through
 * the same provider path as the app. Synthetic attendee RSVPs are upserted on
 * the seeded events without touching real users or other events.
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
  DEMO_ATTENDEES,
  DEMO_EVENTS,
  DEMO_ORGANIZER_ID,
  DEMO_ORGANIZER_NAME,
  type DemoAttendee,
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
  organizerName: string | null
  embeddingModel: string | null
  embeddingDimensions: number | null
  hasEmbedding: boolean
}

type PendingRow = {
  kind: 'add' | 'refresh'
  def: DemoEventSeed
  date: Date
  existingId?: string
  rename?: boolean
}

type AttendanceSummary = {
  attendees: number
  written: number
  removed: number
  skippedEvents: number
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
  if (DEMO_ATTENDEES.length === 0) {
    errors.push('DEMO_ATTENDEES must not be empty')
  }
  const attendeeIds = new Set<string>()
  for (const attendee of DEMO_ATTENDEES) {
    if (!attendee.id.trim() || attendeeIds.has(attendee.id)) {
      errors.push(`invalid or duplicate attendee id: "${attendee.id}"`)
    }
    attendeeIds.add(attendee.id)
    if (!attendee.name.trim()) {
      errors.push(`invalid attendee name for: "${attendee.id}"`)
    }
  }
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
    if (
      !Number.isInteger(def.goingCount) ||
      def.goingCount < 1 ||
      def.goingCount > DEMO_ATTENDEES.length
    ) {
      errors.push(`invalid goingCount for: ${def.title}`)
    }
    if (def.maxAttendees != null && def.goingCount > def.maxAttendees) {
      errors.push(`goingCount exceeds maxAttendees for: ${def.title}`)
    }
  }
  return errors
}

async function insertEvent(
  def: DemoEventSeed,
  date: Date,
  timeZone: string,
  result: EmbeddingResult,
): Promise<string> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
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
  return rows[0].id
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
        "organizerName" = ${DEMO_ORGANIZER_NAME},
        "updatedAt" = NOW()
    WHERE "id" = ${id}
  `
}

/**
 * Upsert the deterministic synthetic attendee RSVPs. Each event takes a
 * rotating slice of DEMO_ATTENDEES sized by its goingCount. Only rows for the
 * reserved synthetic ids and seeded event ids are ever read or written.
 */
async function seedAttendance(
  eventIdByTitle: Map<string, string>,
): Promise<AttendanceSummary> {
  const desired: { attendee: DemoAttendee; eventId: string }[] = []
  let skippedEvents = 0

  DEMO_EVENTS.forEach((def, index) => {
    const eventId = eventIdByTitle.get(def.title)
    if (!eventId) {
      skippedEvents++
      return
    }
    for (let offset = 0; offset < def.goingCount; offset++) {
      const attendee =
        DEMO_ATTENDEES[(index + offset) % DEMO_ATTENDEES.length]
      desired.push({ attendee, eventId })
    }
  })

  const syntheticIds = DEMO_ATTENDEES.map((attendee) => attendee.id)
  const eventIds = [...new Set(desired.map((row) => row.eventId))]

  let removed = 0
  if (eventIds.length > 0) {
    const existing = await prisma.rSVP.findMany({
      where: { eventId: { in: eventIds }, userId: { in: syntheticIds } },
      select: { id: true, eventId: true, userId: true },
    })
    const desiredKeys = new Set(
      desired.map((row) => `${row.attendee.id}:${row.eventId}`),
    )
    const staleIds = existing
      .filter((row) => !desiredKeys.has(`${row.userId}:${row.eventId}`))
      .map((row) => row.id)
    if (staleIds.length > 0) {
      const result = await prisma.rSVP.deleteMany({
        where: { id: { in: staleIds }, userId: { in: syntheticIds } },
      })
      removed = result.count
    }
  }

  let written = 0
  for (const { attendee, eventId } of desired) {
    await prisma.rSVP.upsert({
      where: { userId_eventId: { userId: attendee.id, eventId } },
      create: {
        userId: attendee.id,
        eventId,
        status: 'GOING',
        attendeeName: attendee.name,
      },
      update: {
        status: 'GOING',
        attendeeName: attendee.name,
      },
    })
    written++
  }

  return {
    attendees: DEMO_ATTENDEES.length,
    written,
    removed,
    skippedEvents,
  }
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
    SELECT "id", "title", "date", "timeZone", "organizerName", "embeddingModel",
           "embeddingDimensions", ("embedding" IS NOT NULL) AS "hasEmbedding"
    FROM "Event"
    WHERE "userId" = ${DEMO_ORGANIZER_ID}
    ORDER BY "createdAt"
  `
  const existingByTitle = new Map<string, ExistingRow>()
  const eventIdByTitle = new Map<string, string>()
  for (const row of existingRows) {
    if (!existingByTitle.has(row.title)) {
      existingByTitle.set(row.title, row)
      eventIdByTitle.set(row.title, row.id)
    }
  }

  let added = 0
  let redated = 0
  let refreshed = 0
  let renamed = 0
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
    const organizerCurrent = existing.organizerName === DEMO_ORGANIZER_NAME
    if (!embeddingCurrent || !organizerCurrent) {
      pending.push({
        kind: 'refresh',
        def,
        date: targetDate,
        existingId: existing.id,
        rename: !organizerCurrent,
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
          const newId = await insertEvent(task.def, task.date, timeZone, result)
          eventIdByTitle.set(task.def.title, newId)
          added++
          handled++
        } else if (task.existingId) {
          await refreshEmbedding(task.existingId, result)
          refreshed++
          if (task.rename) renamed++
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

  const attendance = await seedAttendance(eventIdByTitle)

  console.log('\nSeed summary')
  console.log(`added=${added}`)
  console.log(`redated=${redated}`)
  console.log(`embedding-refreshed=${refreshed}`)
  console.log(`organizer-renamed=${renamed}`)
  console.log(`skipped=${skipped}`)
  console.log(`failed=${failed}`)
  console.log(`synthetic-attendees=${attendance.attendees}`)
  console.log(`rsvps-upserted=${attendance.written}`)
  console.log(`rsvps-removed=${attendance.removed}`)
  console.log(`rsvps-skipped-events=${attendance.skippedEvents}`)

  if (failed > 0 || fatal) process.exitCode = 1
}

main()
  .catch((error: unknown) => {
    console.error(errorMessage(error))
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
