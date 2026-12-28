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
  /** Model identity reported by the provider for this response. */
  model: string
}

type CloudflareEmbeddingResponse = {
  success?: boolean
  result?: { data?: unknown }
  errors?: unknown
}

type OpenRouterEmbeddingResponse = {
  data?: unknown
  model?: unknown
}

/**
 * A failed provider call. `retryable` is true for transient failures (429,
 * 408, 5xx, network/timeout, incomplete response) and false for permanent
 * ones (400, 401, other 4xx, misconfiguration). `retryAfterMs` carries the
 * provider's Retry-After hint when one was sent.
 */
export class EmbeddingProviderError extends Error {
  readonly status: number | null
  readonly retryable: boolean
  readonly retryAfterMs: number | null

  constructor(
    message: string,
    opts: {
      status?: number | null
      retryable: boolean
      retryAfterMs?: number | null
    },
  ) {
    super(message)
    this.name = 'EmbeddingProviderError'
    this.status = opts.status ?? null
    this.retryable = opts.retryable
    this.retryAfterMs = opts.retryAfterMs ?? null
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

function parseRetryAfterMs(value: string | null): number | null {
  if (!value) return null
  const seconds = Number(value.trim())
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
  const at = Date.parse(value)
  if (Number.isNaN(at)) return null
  return Math.max(0, at - Date.now())
}

async function providerFetch(
  label: string,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetchWithTimeout(url, init, TIMEOUT_MS)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new EmbeddingProviderError(
      `${label} embeddings request failed: ${detail || 'network error'}`,
      { retryable: true },
    )
  }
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
    throw new EmbeddingProviderError(
      'OpenRouter embeddings returned an incomplete response.',
      { retryable: true },
    )
  }
  const out: number[][] = new Array(expected)
  const seen = new Set<number>()
  for (const item of list) {
    if (!item || typeof item !== 'object') {
      throw new EmbeddingProviderError(
        'OpenRouter embeddings returned an incomplete response.',
        { retryable: true },
      )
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
      throw new EmbeddingProviderError(
        'OpenRouter embeddings returned an incomplete response.',
        { retryable: true },
      )
    }
    seen.add(index)
    out[index] = embedding
  }
  if (seen.size !== expected) {
    throw new EmbeddingProviderError(
      'OpenRouter embeddings returned an incomplete response.',
      { retryable: true },
    )
  }
  return out
}

async function cloudflareEmbedTexts(inputs: string[]): Promise<EmbeddingResult[]> {
  const accountId = requireEnv('CLOUDFLARE_ACCOUNT_ID')
  const token = requireEnv('CLOUDFLARE_API_TOKEN')
  // The Cloudflare response carries no model field. The honest identity is
  // the model id of the endpoint actually invoked.
  const model = embeddingModelName()
  const url = `${CLOUDFLARE_BASE}/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`

  const res = await providerFetch('Cloudflare', url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text: inputs }),
  })

  const text = await res.text().catch(() => '')
  let json: CloudflareEmbeddingResponse | null = null
  try {
    json = text ? (JSON.parse(text) as CloudflareEmbeddingResponse) : null
  } catch {
    json = null
  }

  const providerMessage = cloudflareErrorMessages(json?.errors)
  if (!res.ok) {
    throw new EmbeddingProviderError(
      `Cloudflare embeddings failed (${res.status}): ${providerMessage || text.slice(0, 300)}`,
      {
        status: res.status,
        retryable: isRetryableStatus(res.status),
        retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')),
      },
    )
  }
  if (!json) {
    throw new EmbeddingProviderError(
      'Cloudflare embeddings returned an invalid JSON response.',
      { status: res.status, retryable: true },
    )
  }
  if (json.success !== true) {
    throw new EmbeddingProviderError(
      `Cloudflare embeddings failed (${res.status}): ${providerMessage || 'provider reported success: false'}`,
      { status: res.status, retryable: true },
    )
  }
  const data = json.result?.data
  if (!validVectors(data, inputs.length)) {
    throw new EmbeddingProviderError(
      `Cloudflare embeddings returned ${Array.isArray(data) ? data.length : 'no'} vectors for ${inputs.length} input(s).`,
      { status: res.status, retryable: true },
    )
  }
  return data.map((embedding) => ({ embedding, model }))
}

async function openRouterEmbedTexts(inputs: string[]): Promise<EmbeddingResult[]> {
  const requestedModel = embeddingModelName()
  const body = JSON.stringify({ model: requestedModel, input: inputs })

  const res = await providerFetch('OpenRouter', `${OPENROUTER_BASE}/embeddings`, {
    method: 'POST',
    headers: openRouterHeaders(),
    body,
  })

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new EmbeddingProviderError(
      `OpenRouter embeddings failed (${res.status}): ${text.slice(0, 300)}`,
      {
        status: res.status,
        retryable: isRetryableStatus(res.status),
        retryAfterMs: parseRetryAfterMs(res.headers.get('retry-after')),
      },
    )
  }

  let json: OpenRouterEmbeddingResponse
  try {
    json = (await res.json()) as OpenRouterEmbeddingResponse
  } catch {
    throw new EmbeddingProviderError(
      'OpenRouter embeddings returned an invalid JSON response.',
      { status: res.status, retryable: true },
    )
  }
  const out = orderOpenRouterVectors(json, inputs.length)
  // Prefer the model the provider says produced the vectors; fall back to the
  // requested model only when the response omits it.
  const reported =
    typeof json.model === 'string' && json.model.trim().length > 0
      ? json.model.trim()
      : requestedModel
  return out.map((embedding) => ({ embedding, model: reported }))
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
