import { describe, expect, it } from 'vitest';
import { isLocalPostgresTestTarget } from '../../src/lib/db-target';
import {
  appAuthBaseUrl,
  appDatabaseHosts,
  assertTestDatabaseSafety,
} from '../support/env';

const SAFE_ENV = {
  TEST_DB_ALLOW: '1',
  NODE_ENV: 'test',
  DATABASE_URL:
    'postgresql://user:pass@ep-guard-test-pooler.c-6.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  DATABASE_URL_UNPOOLED:
    'postgresql://user:pass@ep-guard-test.c-6.eu-central-1.aws.neon.tech/neondb?sslmode=require',
} as NodeJS.ProcessEnv;

const LOCAL_ENV = {
  TEST_DB_ALLOW: '1',
  TEST_DB_TARGET: 'local-postgres',
  NODE_ENV: 'test',
  DATABASE_URL:
    'postgresql://user:pass@127.0.0.1:5432/event_manager_test',
  DATABASE_URL_UNPOOLED:
    'postgresql://user:pass@127.0.0.1:5432/event_manager_test',
} as NodeJS.ProcessEnv;

describe('test database guard', () => {
  it('accepts a pooled/direct Neon branch pair', () => {
    const target = assertTestDatabaseSafety(SAFE_ENV);
    expect(target.endpoint).toBe('ep-guard-test');
    expect(target.pooledHost).toContain('-pooler');
  });

  it('refuses without the explicit opt-in', () => {
    expect(() =>
      assertTestDatabaseSafety({ ...SAFE_ENV, TEST_DB_ALLOW: '' }),
    ).toThrow(/TEST_DB_ALLOW/);
  });

  it('refuses production mode', () => {
    expect(() =>
      assertTestDatabaseSafety({ ...SAFE_ENV, NODE_ENV: 'production' }),
    ).toThrow(/must never run in production/);
  });

  it('refuses a non-pooled application URL', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...SAFE_ENV,
        DATABASE_URL: SAFE_ENV.DATABASE_URL_UNPOOLED,
      }),
    ).toThrow(/-pooler/);
  });

  it('refuses pooled and direct URLs from different branches', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...SAFE_ENV,
        DATABASE_URL_UNPOOLED:
          'postgresql://user:pass@ep-other.c-6.eu-central-1.aws.neon.tech/neondb?sslmode=require',
      }),
    ).toThrow(/different branches/);
  });

  it('refuses the app database host from .env', () => {
    const appHost = appDatabaseHosts()[0];
    if (!appHost) return; // no local .env in this checkout
    const pooled = appHost.includes('-pooler') ? appHost : pooledVariant(appHost);
    const direct = appHost.includes('-pooler')
      ? appHost.replace('-pooler', '')
      : appHost;
    expect(() =>
      assertTestDatabaseSafety({
        ...SAFE_ENV,
        DATABASE_URL: `postgresql://user:pass@${pooled}/neondb`,
        DATABASE_URL_UNPOOLED: `postgresql://user:pass@${direct}/neondb`,
      }),
    ).toThrow(/app database/);
  });

  it('accepts a branch-scoped auth URL', () => {
    const target = assertTestDatabaseSafety({
      ...SAFE_ENV,
      NEON_AUTH_BASE_URL:
        'https://ep-guard-test.neonauth.c-6.eu-central-1.aws.neon.tech/neondb/auth',
    });
    expect(target.authHost).toContain('neonauth');
  });

  it('refuses the app auth service from .env', () => {
    const appAuth = appAuthBaseUrl();
    if (!appAuth) return; // no local .env in this checkout
    expect(() =>
      assertTestDatabaseSafety({
        ...SAFE_ENV,
        NEON_AUTH_BASE_URL: appAuth,
      }),
    ).toThrow(/app auth service/);
  });

  it('refuses an unparseable auth URL', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...SAFE_ENV,
        NEON_AUTH_BASE_URL: 'not-a-url',
      }),
    ).toThrow(/NEON_AUTH_BASE_URL is not a valid URL/);
  });

  it('keeps Neon host checks when local-postgres mode is off', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...LOCAL_ENV,
        TEST_DB_TARGET: '',
      }),
    ).toThrow(/-pooler/);
  });
});

describe('local-postgres test database guard', () => {
  it('accepts an explicit loopback _test pair', () => {
    const target = assertTestDatabaseSafety(LOCAL_ENV);
    expect(target.endpoint).toBe('local-postgres');
    expect(target.pooledHost).toBe('127.0.0.1:5432');
  });

  it('selects the local adapter only outside production and Vercel', () => {
    expect(isLocalPostgresTestTarget(LOCAL_ENV)).toBe(true);
    expect(
      isLocalPostgresTestTarget({ ...LOCAL_ENV, NODE_ENV: 'production' }),
    ).toBe(false);
    expect(isLocalPostgresTestTarget({ ...LOCAL_ENV, VERCEL: '1' })).toBe(
      false,
    );
    expect(
      isLocalPostgresTestTarget({
        ...LOCAL_ENV,
        TEST_DB_TARGET: undefined,
      }),
    ).toBe(false);
  });

  it('refuses without the explicit opt-in', () => {
    expect(() =>
      assertTestDatabaseSafety({ ...LOCAL_ENV, TEST_DB_ALLOW: '' }),
    ).toThrow(/TEST_DB_ALLOW/);
  });

  it('refuses production mode', () => {
    expect(() =>
      assertTestDatabaseSafety({ ...LOCAL_ENV, NODE_ENV: 'production' }),
    ).toThrow(/must never run in production/);
  });

  it('refuses Vercel', () => {
    expect(() =>
      assertTestDatabaseSafety({ ...LOCAL_ENV, VERCEL: '1' }),
    ).toThrow(/VERCEL is set/);
  });

  it('refuses a non-loopback pooled URL', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...LOCAL_ENV,
        DATABASE_URL:
          'postgresql://user:pass@db.example.com:5432/event_manager_test',
      }),
    ).toThrow(/DATABASE_URL host "db\.example\.com" is not a loopback/);
  });

  it('refuses a non-loopback unpooled URL', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...LOCAL_ENV,
        DATABASE_URL_UNPOOLED:
          'postgresql://user:pass@db.example.com:5432/event_manager_test',
      }),
    ).toThrow(/DATABASE_URL_UNPOOLED host "db\.example\.com" is not a loopback/);
  });

  it('refuses a pooled database without the _test suffix', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...LOCAL_ENV,
        DATABASE_URL:
          'postgresql://user:pass@127.0.0.1:5432/event_manager',
      }),
    ).toThrow(/DATABASE_URL database "event_manager" must end in "_test"/);
  });

  it('refuses an unpooled database without the _test suffix', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...LOCAL_ENV,
        DATABASE_URL_UNPOOLED:
          'postgresql://user:pass@127.0.0.1:5432/event_manager',
      }),
    ).toThrow(
      /DATABASE_URL_UNPOOLED database "event_manager" must end in "_test"/,
    );
  });

  it('refuses pooled and unpooled URLs that target different local databases', () => {
    expect(() =>
      assertTestDatabaseSafety({
        ...LOCAL_ENV,
        DATABASE_URL_UNPOOLED:
          'postgresql://user:pass@127.0.0.1:5432/other_test',
      }),
    ).toThrow(/must target the same local database/);
  });
});

function pooledVariant(host: string): string {
  const [endpoint, ...rest] = host.split('.');
  return [`${endpoint}-pooler`, ...rest].join('.');
}
