import { prisma } from '@/db'

function parseVector(text: string | null): number[] | null {
  if (!text) return null
  const m = text.trim().match(/^\[(.*)\]$/)
  if (!m) return null
  const parts = m[1].split(',').map((s) => Number(s.trim()))
  if (parts.some((n) => Number.isNaN(n))) return null
  return parts
}

export type UserTasteVector = {
  embedding: number[]
  model: string
  dimensions: number
}

export async function getUserTaste(userId: string): Promise<UserTasteVector | null> {
  const rows = await prisma.$queryRaw<
    { embedding: string | null; embeddingModel: string | null; embeddingDimensions: number | null }[]
  >`
    SELECT "embedding"::text AS embedding,
           "embeddingModel",
           "embeddingDimensions"
    FROM "UserTaste"
    WHERE "userId" = ${userId}
  `
  const row = rows[0]
  if (
    !row ||
    !row.embedding ||
    row.embeddingModel == null ||
    row.embeddingDimensions == null
  ) {
    return null
  }
  const embedding = parseVector(row.embedding)
  if (!embedding || embedding.length !== row.embeddingDimensions) return null
  return { embedding, model: row.embeddingModel, dimensions: row.embeddingDimensions }
}

export async function recomputeUserTaste(userId: string): Promise<number[] | null> {
  const rows = await prisma.$queryRaw<
    {
      id: string
      embedding: string | null
      embeddingModel: string | null
      embeddingDimensions: number | null
      status: string
      createdAt: Date
    }[]
  >`
    SELECT e."id", e."embedding"::text AS embedding,
           e."embeddingModel", e."embeddingDimensions",
           r."status", r."createdAt"
    FROM "RSVP" r
    JOIN "Event" e ON e."id" = r."eventId"
    WHERE r."userId" = ${userId}
      AND r."status" IN ('GOING','MAYBE')
      AND e."embedding" IS NOT NULL
      AND e."embeddingModel" IS NOT NULL
      AND e."embeddingDimensions" IS NOT NULL
    ORDER BY e."embeddedAt" DESC NULLS LAST
  `

  // Different models and dimensions cannot be compared or averaged. Use the
  // model and dimensions of the most recently embedded valid event and ignore
  // every row that does not share them.
  let model: string | null = null
  let dimensions: number | null = null
  for (const r of rows) {
    const vec = parseVector(r.embedding)
    if (
      vec &&
      r.embeddingModel != null &&
      r.embeddingDimensions != null &&
      vec.length === r.embeddingDimensions
    ) {
      model = r.embeddingModel
      dimensions = vec.length
      break
    }
  }

  const compatible =
    model == null || dimensions == null
      ? []
      : rows
          .filter(
            (r) =>
              r.embeddingModel === model &&
              r.embeddingDimensions === dimensions,
          )
          .map((r) => ({ r, vec: parseVector(r.embedding) }))
          .filter(
            (entry): entry is { r: (typeof rows)[number]; vec: number[] } =>
              entry.vec != null && entry.vec.length === dimensions,
          )

  if (model == null || dimensions == null || compatible.length === 0) {
    await prisma.$executeRaw`DELETE FROM "UserTaste" WHERE "userId" = ${userId}`
    return null
  }
  const dims = dimensions
  const tasteModel = model

  const now = Date.now()
  let sum: number[] | null = null
  let weightTotal = 0
  for (const { r, vec } of compatible) {
    const base = r.status === 'GOING' ? 1 : 0.5
    // recency decay: half-life 30 days
    const ageDays = (now - new Date(r.createdAt).getTime()) / (1000 * 60 * 60 * 24)
    const recency = Math.exp(-ageDays / 30)
    const w = base * Math.max(0.1, recency)
    if (!sum) sum = new Array<number>(dims).fill(0)
    for (let i = 0; i < vec.length; i++) sum[i] += vec[i] * w
    weightTotal += w
  }
  if (!sum || weightTotal === 0) return null
  const avg = sum.map((v) => v / weightTotal)
  const json = JSON.stringify(avg)
  await prisma.$executeRaw`
    INSERT INTO "UserTaste" ("id","userId","embedding","embeddingModel","embeddingDimensions","eventCount","createdAt","updatedAt")
    VALUES (gen_random_uuid()::text, ${userId}, ${json}::vector, ${tasteModel}, ${dims}, ${compatible.length}, NOW(), NOW())
    ON CONFLICT ("userId") DO UPDATE
      SET "embedding" = ${json}::vector,
          "embeddingModel" = ${tasteModel},
          "embeddingDimensions" = ${dims},
          "eventCount" = ${compatible.length},
          "updatedAt" = NOW()
  `
  return avg
}
