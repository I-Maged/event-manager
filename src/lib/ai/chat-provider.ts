import { requireEnv } from '@/lib/env'
import { fetchWithTimeout } from './provider-http'

const OPENROUTER_BASE = 'https://openrouter.ai/api/v1'
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
const OPENROUTER_DEFAULT_MODEL = 'openrouter/free'
const TIMEOUT_MS = 15_000

export type ChatProvider = 'gemini' | 'openrouter'

export type ChatMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export function chatProvider(): ChatProvider {
  const raw = process.env.LLM_PROVIDER?.trim().toLowerCase()
  if (!raw || raw === 'gemini') return 'gemini'
  if (raw === 'openrouter') return 'openrouter'
  throw new Error(`Invalid LLM_PROVIDER "${raw}". Allowed values: gemini, openrouter.`)
}

/** Model name for the configured chat provider. */
export function chatModelName(): string {
  if (chatProvider() === 'gemini') return requireEnv('LLM_MODEL').trim()
  return process.env.OPENROUTER_CHAT_MODEL?.trim() || OPENROUTER_DEFAULT_MODEL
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

async function geminiChat(
  messages: ChatMessage[],
  opts?: { json?: boolean; temperature?: number },
): Promise<string> {
  const model = chatModelName().replace(/^models\/+/, '')
  const apiKey = requireEnv('GEMINI_API_KEY')
  const systemText = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n')
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }))
  const body = {
    ...(systemText
      ? { systemInstruction: { parts: [{ text: systemText }] } }
      : {}),
    contents,
    generationConfig: {
      temperature: opts?.temperature ?? 0.2,
      ...(opts?.json ? { responseMimeType: 'application/json' } : {}),
    },
  }

  const res = await fetchWithTimeout(
    `${GEMINI_BASE}/${model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    },
    TIMEOUT_MS,
  )

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let detail = text.slice(0, 300)
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } }
      if (parsed.error?.message) detail = parsed.error.message
    } catch {
      // Keep the raw response excerpt.
    }
    throw new Error(`Gemini chat failed (${res.status}): ${detail}`)
  }

  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: unknown }[] } }[]
  }
  const parts = json.candidates?.[0]?.content?.parts
  const text = Array.isArray(parts)
    ? parts
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join('')
    : ''
  if (!text) throw new Error('Gemini chat returned no text.')
  return text
}

async function openRouterChat(
  messages: ChatMessage[],
  opts?: { json?: boolean; temperature?: number },
): Promise<string> {
  const res = await fetchWithTimeout(
    `${OPENROUTER_BASE}/chat/completions`,
    {
      method: 'POST',
      headers: openRouterHeaders(),
      body: JSON.stringify({
        model: chatModelName(),
        messages,
        temperature: opts?.temperature ?? 0.2,
        ...(opts?.json ? { response_format: { type: 'json_object' } } : {}),
      }),
    },
    TIMEOUT_MS,
  )
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(
      `OpenRouter chat failed (${res.status}): ${text.slice(0, 300)}`,
    )
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[]
  }
  return json.choices?.[0]?.message?.content ?? ''
}

export async function chatComplete(
  messages: ChatMessage[],
  opts?: { json?: boolean; temperature?: number },
): Promise<string> {
  if (chatProvider() === 'gemini') return geminiChat(messages, opts)
  return openRouterChat(messages, opts)
}
