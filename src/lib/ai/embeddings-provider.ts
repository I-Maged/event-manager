import { requireEnv } from '@/lib/env'
import { fetchWithTimeout } from './provider-http'

const OPENROUTER_BASE = 'https://openrouter.ai/api/v1'
const CLOUDFLARE_BASE = 'https://api.cloudflare.com/client/v4'
const CLOUDFLARE_DEFAULT_MODEL = '@cf/baai/bge-m3'
const OPENROUTER_DEFAULT_MODEL = 'nvidia/nemotron-3-embed-1b:free'
const TIMEOUT_MS = 15_000

export type EmbeddingProvider = 'cloudflare' | 'openrouter'

export type EmbeddingResult = {
  embedding: number[]
  model: string
}

type CloudflareEmbeddingResponse = {
  success?: boolean
  result?: { data?: unknown }
  errors?: unknown
}

export function embeddingProvider(): EmbeddingProvider {
  const raw = process.env.EMBEDDING_PROVIDER?.trim().toLowerCase()
  if (!raw || raw === 'cloudflare') return 'cloudflare'
  if (raw === 'openrouter') return 'openrouter'
  throw new Error(
    `Invalid EMBEDDING_PROVIDER "${raw}". Allowed values: cloudflare, openrouter.`,
  )
}

/** Model name for the configured embedding provider. */
export function embeddingModelName(): string {
  if (embeddingProvider() === 'cloudflare') {
    return process.env.EMBEDDING_MODEL?.trim() || CLOUDFLARE_DEFAULT_MODEL
  }
  return process.env.OPENROUTER_EMBEDDING_MODEL?.trim() || OPENROUTER_DEFAULT_MODEL
}

function openRouterHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${requireEnv('OPENROUTER_API_KEY')}`,
  }
  const siteUrl = process.env.OPENROUTER_SITE_URL
  const siteName = process.env.OPENROUTER_SITE_NAME
  if (siteUrl) h['HTTP-Referer'] = siteUrl
  if (siteName) h['X-Title'] = siteName
  return h
}

function cloudflareErrorMessages(errors: unknown): string {
  if (!Array.isArray(errors)) return ''
  return errors
    .map((err) =>
      err && typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message ?? '')
        : '',
    )
    .filter(Boolean)
    .join('; ')
}

function validVector(vec: unknown): vec is number[] {
  return (
    Array.isArray(vec) &&
    vec.length > 0 &&
    vec.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
}

function validVectors(data: unknown, expected: number): data is number[][] {
  if (!Array.isArray(data) || data.length !== expected) return false
  return data.every(validVector)
}

function orderOpenRouterVectors(json: unknown, expected: number): number[][] {
  const list =
    json && typeof json === 'object' ? (json as { data?: unknown }).data : null
  if (!Array.isArray(list) || list.length !== expected) {
    throw new Error('OpenRouter embeddings returned an incomplete response.')
  }
  const out: number[][] = new Array(expected)
  const seen = new Set<number>()
  for (const item of list) {
    if (!item || typeof item !== 'object') {
      throw new Error('OpenRouter embeddings returned an incomplete response.')
    }
    const { index, embedding } = item as { index?: unknown; embedding?: unknown }
    if (
      typeof index !== 'number' ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= expected ||
      seen.has(index) ||
      !validVector(embedding)
    ) {
      throw new Error('OpenRouter embeddings returned an incomplete response.')
    }
    seen.add(index)
    out[index] = embedding
  }
  if (seen.size !== expected) {
    throw new Error('OpenRouter embeddings returned an incomplete response.')
  }
  return out
}

async function cloudflareEmbedTexts(inputs: string[]): Promise<EmbeddingResult[]> {
  const accountId = requireEnv('CLOUDFLARE_ACCOUNT_ID')
  const token = requireEnv('CLOUDFLARE_API_TOKEN')
  const model = embeddingModelName()
  const url = `${CLOUDFLARE_BASE}/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text: inputs }),
    },
    TIMEOUT_MS,
  )

  const text = await res.text().catch(() => '')
  let json: CloudflareEmbeddingResponse | null = null
  try {
    json = text ? (JSON.parse(text) as CloudflareEmbeddingResponse) : null
  } catch {
    json = null
  }

  const providerMessage = cloudflareErrorMessages(json?.errors)
  if (!res.ok) {
    throw new Error(
      `Cloudflare embeddings failed (${res.status}): ${providerMessage || text.slice(0, 300)}`,
    )
  }
  if (!json) {
    throw new Error('Cloudflare embeddings returned an invalid JSON response.')
  }
  if (json.success !== true) {
    throw new Error(
      `Cloudflare embeddings failed (${res.status}): ${providerMessage || 'provider reported success: false'}`,
    )
  }
  const data = json.result?.data
  if (!validVectors(data, inputs.length)) {
    throw new Error(
      `Cloudflare embeddings returned ${Array.isArray(data) ? data.length : 'no'} vectors for ${inputs.length} input(s).`,
    )
  }
  return data.map((embedding) => ({ embedding, model }))
}

async function openRouterEmbedTexts(inputs: string[]): Promise<EmbeddingResult[]> {
  const model = embeddingModelName()
  const body = JSON.stringify({ model, input: inputs })
  const init: RequestInit = { method: 'POST', headers: openRouterHeaders(), body }
  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(
        `${OPENROUTER_BASE}/embeddings`,
        init,
        TIMEOUT_MS,
      )
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        if (res.status >= 500 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1500))
          lastErr = new Error(
            `OpenRouter embeddings failed (${res.status}): ${text.slice(0, 300)}`,
          )
          continue
        }
        throw new Error(
          `OpenRouter embeddings failed (${res.status}): ${text.slice(0, 300)}`,
        )
      }
      const json: unknown = await res.json()
      const out = orderOpenRouterVectors(json, inputs.length)
      return out.map((embedding) => ({ embedding, model }))
    } catch (err) {
      lastErr = err
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1500))
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error('OpenRouter embeddings failed')
}

export async function embedTexts(inputs: string[]): Promise<EmbeddingResult[]> {
  if (inputs.length === 0) return []
  if (embeddingProvider() === 'cloudflare') return cloudflareEmbedTexts(inputs)
  return openRouterEmbedTexts(inputs)
}

export async function embedText(input: string): Promise<EmbeddingResult> {
  const [result] = await embedTexts([input])
  return result
}
