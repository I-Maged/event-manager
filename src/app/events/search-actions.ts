'use server'

import { auth } from '@/lib/auth/server'
import { enforceRateLimit } from '@/lib/rate-limit'
import { prisma } from '@/db'
import { parseNaturalLanguageQueryDetailed } from '@/lib/ai/nl-search'
import { chatModelName } from '@/lib/ai/chat-provider'

export async function searchEventsNL(query: string) {
  const { data: session } = await auth.getSession()
  const userId = session?.user?.id ?? null

  if (userId) {
    const limited = await enforceRateLimit('nlSearch', userId)
    if (limited) return { ok: false as const, error: limited.error, filters: null }
  }

  const parsed = await parseNaturalLanguageQueryDetailed(query)

  // Best-effort usage log: only when a generation call actually succeeded.
  if (parsed.calledProvider) {
    try {
      await prisma.aIUsage.create({
        data: {
          userId: userId ?? undefined,
          feature: 'nl-search',
          model: chatModelName(),
        },
      })
    } catch (err) {
      console.error('ai usage log failed', err)
    }
  }

  return { ok: true as const, filters: parsed.filters, interpreted: parsed.interpreted }
}
