import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type AiStubConfig = {
  embeddings: 'ok' | 'fail';
  chat: 'ok' | 'fail';
  vector?: number[];
  chatText?: string;
};

export const DEFAULT_AI_STUB: AiStubConfig = {
  embeddings: 'fail',
  chat: 'fail',
};

export function aiStubConfigPath(): string {
  const branch = process.env.TEST_DB_BRANCH_ID ?? 'local';
  return join(tmpdir(), `event-manager-http-ai-stub-${branch}.json`);
}

/** Control the built app's stubbed AI providers for the next request. */
export function setAiStub(config: Partial<AiStubConfig> = {}): void {
  const next: AiStubConfig = { ...DEFAULT_AI_STUB, ...config };
  writeFileSync(aiStubConfigPath(), JSON.stringify(next), 'utf8');
}

export function resetAiStub(): void {
  setAiStub(DEFAULT_AI_STUB);
}
