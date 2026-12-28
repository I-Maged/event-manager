import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chatComplete,
  chatModelName,
  chatProvider,
} from '@/lib/ai/chat-provider';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function clearProviderEnv() {
  vi.stubEnv('LLM_PROVIDER', '');
  vi.stubEnv('LLM_MODEL', '');
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.stubEnv('OPENROUTER_API_KEY', '');
  vi.stubEnv('OPENROUTER_CHAT_MODEL', '');
  vi.stubEnv('OPENROUTER_SITE_URL', '');
  vi.stubEnv('OPENROUTER_SITE_NAME', '');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('chat provider selection', () => {
  it('defaults to Gemini and requires LLM_MODEL with no hardcoded fallback', () => {
    clearProviderEnv();
    expect(chatProvider()).toBe('gemini');
    expect(() => chatModelName()).toThrow(/LLM_MODEL/);
  });

  it('selects OpenRouter and its configured/default model', () => {
    clearProviderEnv();
    vi.stubEnv('LLM_PROVIDER', 'openrouter');
    expect(chatProvider()).toBe('openrouter');
    expect(chatModelName()).toBe('openrouter/free');
    vi.stubEnv('OPENROUTER_CHAT_MODEL', 'custom/chat');
    expect(chatModelName()).toBe('custom/chat');
  });

  it('throws for an unknown provider, naming the allowed values', () => {
    clearProviderEnv();
    vi.stubEnv('LLM_PROVIDER', 'nope');
    expect(() => chatProvider()).toThrow(/gemini.*openrouter/i);
  });

  it('requires GEMINI_API_KEY for Gemini', async () => {
    clearProviderEnv();
    vi.stubEnv('LLM_MODEL', 'gemini-test');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      chatComplete([{ role: 'user', content: 'hi' }]),
    ).rejects.toThrow(/GEMINI_API_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Gemini chat provider', () => {
  it('sends systemInstruction, contents and JSON generationConfig, then joins text parts', async () => {
    clearProviderEnv();
    vi.stubEnv('LLM_MODEL', 'gemini-test-model');
    vi.stubEnv('GEMINI_API_KEY', 'gem-key');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        candidates: [
          {
            content: {
              parts: [{ text: '{"search":' }, { text: '"music"}' }],
            },
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const text = await chatComplete(
      [
        { role: 'system', content: 'system rules' },
        { role: 'user', content: 'find music' },
      ],
      { json: true, temperature: 0.1 },
    );

    expect(text).toBe('{"search":"music"}');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent',
    );
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'x-goog-api-key': 'gem-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      systemInstruction: { parts: [{ text: 'system rules' }] },
      contents: [{ role: 'user', parts: [{ text: 'find music' }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    });
  });

  it('does not duplicate the models segment when LLM_MODEL already starts with models/', async () => {
    clearProviderEnv();
    vi.stubEnv('LLM_MODEL', 'models/gemini-test-model');
    vi.stubEnv('GEMINI_API_KEY', 'gem-key');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        candidates: [{ content: { parts: [{ text: 'ok' }] } }],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      chatComplete([{ role: 'user', content: 'hello' }]),
    ).resolves.toBe('ok');

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent',
    );
  });

  it('omits responseMimeType when JSON is not requested and maps assistant to model', async () => {
    clearProviderEnv();
    vi.stubEnv('LLM_MODEL', 'gemini-test-model');
    vi.stubEnv('GEMINI_API_KEY', 'gem-key');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        candidates: [{ content: { parts: [{ text: 'plain reply' }] } }],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      chatComplete([
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' },
        { role: 'user', content: 'again' },
      ]),
    ).resolves.toBe('plain reply');

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.generationConfig).toEqual({ temperature: 0.2 });
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual([
      'user',
      'model',
      'user',
    ]);
  });

  it('throws with status and provider message on a non-ok response', async () => {
    clearProviderEnv();
    vi.stubEnv('LLM_MODEL', 'gemini-test-model');
    vi.stubEnv('GEMINI_API_KEY', 'gem-key');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({ error: { message: 'quota exhausted' } }, 429),
      ),
    );

    await expect(
      chatComplete([{ role: 'user', content: 'hello' }]),
    ).rejects.toThrow(/Gemini chat failed \(429\).*quota exhausted/);
  });

  it('throws when no candidate text is returned', async () => {
    clearProviderEnv();
    vi.stubEnv('LLM_MODEL', 'gemini-test-model');
    vi.stubEnv('GEMINI_API_KEY', 'gem-key');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ candidates: [] })));

    await expect(
      chatComplete([{ role: 'user', content: 'hello' }]),
    ).rejects.toThrow(/no text/i);
  });
});

describe('OpenRouter chat fallback', () => {
  it('keeps the existing endpoint, headers and chat-completions body', async () => {
    clearProviderEnv();
    vi.stubEnv('LLM_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'or-secret');
    vi.stubEnv('OPENROUTER_CHAT_MODEL', 'custom/or-chat');
    vi.stubEnv('OPENROUTER_SITE_URL', 'https://example.test');
    vi.stubEnv('OPENROUTER_SITE_NAME', 'Event Manager');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const messages = [
      { role: 'system' as const, content: 'rules' },
      { role: 'user' as const, content: 'hello' },
    ];
    await expect(
      chatComplete(messages, { json: true, temperature: 0.3 }),
    ).resolves.toBe('{"ok":true}');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer or-secret',
      'HTTP-Referer': 'https://example.test',
      'X-Title': 'Event Manager',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'custom/or-chat',
      messages,
      temperature: 0.3,
      response_format: { type: 'json_object' },
    });
  });
});
