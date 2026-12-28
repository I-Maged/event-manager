// Test-only fetch interceptor for the built app server. It is loaded through
// NODE_OPTIONS by tests/http/global-setup.ts and intercepts only the configured
// AI provider hosts, so HTTP tests exercise the real page/provider code without
// network calls or a production test backdoor.
// Loaded through NODE_OPTIONS --require, which requires CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('node:fs');

const configPath = process.env.TEST_AI_STUB_CONFIG;
const realFetch = globalThis.fetch;

function readConfig() {
  if (!configPath) return { embeddings: 'fail', chat: 'fail' };
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch {
    return { embeddings: 'fail', chat: 'fail' };
  }
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function parseBody(init) {
  try {
    return init && typeof init.body === 'string' ? JSON.parse(init.body) : {};
  } catch {
    return {};
  }
}

function stubResponse(url, init, config) {
  const vector = Array.isArray(config.vector) ? config.vector : [1, 0];

  if (url.startsWith('https://api.cloudflare.com/')) {
    if (config.embeddings !== 'ok') {
      return json(503, {
        success: false,
        errors: [{ message: 'stub embedding provider failure' }],
      });
    }
    const body = parseBody(init);
    const count = Array.isArray(body.text) ? body.text.length : 1;
    return json(200, {
      success: true,
      result: { data: Array.from({ length: count }, () => vector) },
    });
  }

  if (url.startsWith('https://generativelanguage.googleapis.com/')) {
    if (config.chat !== 'ok') {
      return json(503, { error: { message: 'stub chat provider failure' } });
    }
    return json(200, {
      candidates: [
        { content: { parts: [{ text: config.chatText ?? '{}' }] } },
      ],
    });
  }

  if (url.startsWith('https://openrouter.ai/')) {
    if (url.endsWith('/embeddings')) {
      if (config.embeddings !== 'ok') {
        return json(503, { error: { message: 'stub embedding provider failure' } });
      }
      const inputs = Array.isArray(parseBody(init).input)
        ? parseBody(init).input
        : [];
      return json(200, {
        data: inputs.map((_, index) => ({ index, embedding: vector })),
      });
    }
    if (config.chat !== 'ok') {
      return json(503, { error: { message: 'stub chat provider failure' } });
    }
    return json(200, {
      choices: [{ message: { content: config.chatText ?? '{}' } }],
    });
  }

  return null;
}

globalThis.fetch = async function patchedFetch(input, init) {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input && typeof input.url === 'string'
          ? input.url
          : '';
  const response = stubResponse(url, init, readConfig());
  if (response) return response;
  return realFetch(input, init);
};
