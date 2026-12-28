import { chatComplete } from './chat-provider'
import { sanitizeFilters, ParsedFilters } from './types'

type ParseOutcome = {
  filters: ParsedFilters
  interpreted: boolean
  calledProvider: boolean
}

type CachedParseOutcome = {
  filters: ParsedFilters
  interpreted: boolean
}

const cache = new Map<string, CachedParseOutcome & { expires: number }>()
const TTL = 10 * 60 * 1000

const SYSTEM = `You convert a natural-language event search query into structured filters.
Return ONLY a JSON object with keys: search, category, timeWindow, sort, organizerName.
- search: short keyword string or null
- category: one of MUSIC,SPORTS,TECH,ARTS,FOOD,WELLNESS,COMMUNITY,BUSINESS,EDUCATION,OTHER or null
- timeWindow: "today","week","month" or null
- sort: "date","newest","popular" or null
- organizerName: string or null
Do not include any other keys or prose.`

export async function parseNaturalLanguageQueryDetailed(
  query: string,
): Promise<{ filters: ParsedFilters; interpreted: boolean; calledProvider: boolean }> {
  const trimmed = query.trim().slice(0, 500)
  if (!trimmed) {
    return { filters: sanitizeFilters({}), interpreted: false, calledProvider: false }
  }
  const now = Date.now()
  const cached = cache.get(trimmed)
  if (cached && cached.expires > now) {
    return {
      filters: cached.filters,
      interpreted: cached.interpreted,
      calledProvider: false,
    }
  }
  let result: Omit<ParseOutcome, 'expires'> = {
    filters: sanitizeFilters({}),
    interpreted: false,
    calledProvider: false,
  }
  try {
    const raw = await chatComplete(
      [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: trimmed },
      ],
      { json: true, temperature: 0 },
    )
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      const m = raw.match(/\{[\s\S]*\}/)
      parsed = m ? JSON.parse(m[0]) : {}
    }
    result = {
      filters: sanitizeFilters(parsed),
      interpreted: true,
      calledProvider: true,
    }
  } catch {
    result = {
      filters: sanitizeFilters({ search: trimmed }),
      interpreted: false,
      calledProvider: false,
    }
  }
  cache.set(trimmed, {
    filters: result.filters,
    interpreted: result.interpreted,
    expires: Date.now() + TTL,
  })
  return result
}
