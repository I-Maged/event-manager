import { prisma } from '@/db'
import { embedText } from './embeddings-provider'

export function eventEmbeddingText(event: {
  title: string
  description: string
  category: string
  location: string
  organizerName?: string | null
}) {
  return [
    event.title,
    event.description,
    `Category: ${event.category}`,
    `Location: ${event.location}`,
    event.organizerName ? `Organizer: ${event.organizerName}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export async function embedEventNow(event: {
  id: string
  title: string
  description: string
  category: string
  location: string
  organizerName?: string | null
}) {
  const { embedding, model } = await embedText(eventEmbeddingText(event))
  await prisma.$executeRaw`
    UPDATE "Event"
    SET "embedding" = ${JSON.stringify(embedding)}::vector,
        "embeddedAt" = NOW(),
        "embeddingModel" = ${model},
        "embeddingDimensions" = ${embedding.length}
    WHERE "id" = ${event.id}
  `
  return embedding
}

export async function embedCommentNow(commentId: string, body: string) {
  const { embedding, model } = await embedText(body)
  await prisma.$executeRaw`
    UPDATE "Comment"
    SET "embedding" = ${JSON.stringify(embedding)}::vector,
        "embeddedAt" = NOW(),
        "embeddingModel" = ${model},
        "embeddingDimensions" = ${embedding.length}
    WHERE "id" = ${commentId}
  `
  return embedding
}
