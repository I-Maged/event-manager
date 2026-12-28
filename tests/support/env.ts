import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LOCAL_POSTGRES_TEST_TARGET } from '../../src/lib/db-target';

/**
 * Safety guard for every database-backed test run.
 *
 * The integration, HTTP, and E2E layers write and truncate real rows. By
 * default they are only allowed to touch an ephemeral Neon branch created by
 * `npm run db:test:up`, so this module refuses to continue unless:
 *
 *   - `TEST_DB_ALLOW=1` is set explicitly,
 *   - both URLs are present and parse,
 *   - the pooled URL really is a `-pooler` host,
 *   - pooled and unpooled URLs resolve to the same Neon endpoint/branch,
 *   - neither host equals the app database host in `.env` (the production /
 *     development branch),
 *   - when `NEON_AUTH_BASE_URL` is set it is not the app auth service from
 *     `.env` (a test run must never authenticate against production).
 *
 * `TEST_DB_TARGET=local-postgres` selects the separate local/CI Postgres mode.
 * It is refused in production and on Vercel, and only accepts loopback URLs
 * for the same database whose name ends in `_test`.
 *
 * Only hosts are ever printed. Credentials stay in `.env.test`.
 */

export type TestDbTarget = {
  pooledUrl: string;
  unpooledUrl: string;
  pooledHost: string;
  unpooledHost: string;
  endpoint: string;
  authHost: string | null;
};

function hostOf(connectionString: string): string {
  return new URL(connectionString).host;
}

/** Neon endpoint id from a host (`ep-x-pooler.c-6…` -> `ep-x`). */
function endpointOf(host: string): string {
  return host.split('.')[0].replace(/-pooler$/, '');
}

function readEnvFileVar(file: string, name: string): string | null {
  if (!existsSync(file)) return null;
  const text = readFileSync(file, 'utf8');
  const match = new RegExp(`^\\s*${name}\\s*=\\s*(.*)$`, 'm').exec(text);
  if (!match) return null;
  const value = match[1].trim().replace(/^["']|["']$/g, '');
  return value.length > 0 ? value : null;
}

/** Hosts declared in the repo's `.env` (the app / production branch). */
export function appDatabaseHosts(): string[] {
  const envPath = resolve(process.cwd(), '.env');
  const hosts: string[] = [];
  for (const name of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED']) {
    const raw = readEnvFileVar(envPath, name);
    if (!raw) continue;
    try {
      hosts.push(hostOf(raw));
    } catch {
      // Unparseable app env is not this guard's problem.
    }
  }
  return hosts;
}

/** Neon Auth base URL declared in `.env` (the app / production auth service). */
export function appAuthBaseUrl(): string | null {
  return readEnvFileVar(resolve(process.cwd(), '.env'), 'NEON_AUTH_BASE_URL');
}

type LocalDatabaseTarget = {
  hostname: string;
  port: string;
  database: string;
};

function localDatabaseTarget(connectionString: string): LocalDatabaseTarget {
  const url = new URL(connectionString);
  return {
    hostname: url.hostname.replace(/^\[|\]$/g, '').toLowerCase(),
    port: url.port || '5432',
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
  };
}

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1'
  );
}

function validateLocalPostgresTargets(
  pooledUrl: string,
  unpooledUrl: string,
  problems: string[],
): void {
  const pooled = localDatabaseTarget(pooledUrl);
  const unpooled = localDatabaseTarget(unpooledUrl);

  if (!isLoopbackHost(pooled.hostname)) {
    problems.push(
      `DATABASE_URL host "${pooled.hostname}" is not a loopback address; ` +
        'local-postgres tests may only target localhost, 127.0.0.1 or ::1.',
    );
  }
  if (!isLoopbackHost(unpooled.hostname)) {
    problems.push(
      `DATABASE_URL_UNPOOLED host "${unpooled.hostname}" is not a loopback address; ` +
        'local-postgres tests may only target localhost, 127.0.0.1 or ::1.',
    );
  }
  if (!pooled.database.endsWith('_test')) {
    problems.push(
      `DATABASE_URL database "${pooled.database}" must end in "_test" in local-postgres mode.`,
    );
  }
  if (!unpooled.database.endsWith('_test')) {
    problems.push(
      `DATABASE_URL_UNPOOLED database "${unpooled.database}" must end in "_test" in local-postgres mode.`,
    );
  }
  if (
    pooled.hostname !== unpooled.hostname ||
    pooled.port !== unpooled.port ||
    pooled.database !== unpooled.database
  ) {
    problems.push(
      'DATABASE_URL and DATABASE_URL_UNPOOLED must target the same local database ' +
        '(host, port and database name).',
    );
  }
}

export function describeTestDatabaseTarget(target: TestDbTarget): string {
  const lines = [
    `DATABASE_URL          -> ${target.pooledHost}`,
    `DATABASE_URL_UNPOOLED -> ${target.unpooledHost}`,
    `endpoint              -> ${target.endpoint}`,
  ];
  if (target.authHost) lines.push(`NEON_AUTH_BASE_URL    -> ${target.authHost}`);
  return lines.join('\n');
}

/**
 * Validates the current process env and returns the resolved target.
 * Throws with every problem listed, so a misconfigured run fails loudly
 * instead of silently writing to the wrong branch.
 */
export function assertTestDatabaseSafety(
  env: NodeJS.ProcessEnv = process.env,
): TestDbTarget {
  const problems: string[] = [];

  if (env.TEST_DB_ALLOW !== '1') {
    problems.push(
      'TEST_DB_ALLOW is not "1" — refusing to run destructive DB tests.',
    );
  }
  if (env.NODE_ENV === 'production') {
    problems.push('NODE_ENV=production — tests must never run in production mode.');
  }

  const pooledUrl = env.DATABASE_URL?.trim() ?? '';
  const unpooledUrl = env.DATABASE_URL_UNPOOLED?.trim() ?? '';
  if (!pooledUrl) problems.push('DATABASE_URL is not set.');
  if (!unpooledUrl) problems.push('DATABASE_URL_UNPOOLED is not set.');

  let pooledHost = '';
  let unpooledHost = '';
  if (pooledUrl && unpooledUrl) {
    try {
      pooledHost = hostOf(pooledUrl);
      unpooledHost = hostOf(unpooledUrl);
    } catch {
      problems.push('DATABASE_URL or DATABASE_URL_UNPOOLED is not a valid URL.');
    }
  }

  const localPostgres = env.TEST_DB_TARGET === LOCAL_POSTGRES_TEST_TARGET;
  let authHost = '';

  if (localPostgres) {
    if (env.VERCEL?.trim()) {
      problems.push(
        'VERCEL is set — local-postgres tests must never run in a Vercel deployment.',
      );
    }
    if (pooledHost && unpooledHost) {
      validateLocalPostgresTargets(pooledUrl, unpooledUrl, problems);
    }
  } else {
    if (pooledHost && unpooledHost) {
      if (!pooledHost.includes('-pooler')) {
        problems.push(
          `DATABASE_URL host "${pooledHost}" is not a Neon pooled (-pooler) host.`,
        );
      }
      if (pooledHost === unpooledHost) {
        problems.push(
          'DATABASE_URL and DATABASE_URL_UNPOOLED resolve to the same host; ' +
            'the migration URL must be the direct one.',
        );
      }
      if (endpointOf(pooledHost) !== endpointOf(unpooledHost)) {
        problems.push(
          `pooled (${endpointOf(pooledHost)}) and unpooled (${endpointOf(unpooledHost)}) ` +
            'URLs point at different branches.',
        );
      }

      for (const appHost of appDatabaseHosts()) {
        if (
          appHost === pooledHost ||
          appHost === unpooledHost ||
          endpointOf(appHost) === endpointOf(pooledHost)
        ) {
          problems.push(
            `refusing to target the app database from .env (${appHost}). ` +
              'Create an ephemeral branch with `npm run db:test:up`.',
          );
          break;
        }
      }

      const allowlist = (env.TEST_DB_HOST_ALLOWLIST ?? '')
        .split(',')
        .map((suffix) => suffix.trim())
        .filter(Boolean);
      if (
        allowlist.length > 0 &&
        !allowlist.some((suffix) => pooledHost.endsWith(suffix))
      ) {
        problems.push(
          `DATABASE_URL host does not match TEST_DB_HOST_ALLOWLIST (${allowlist.join(', ')}).`,
        );
      }
    }

    const authUrl = env.NEON_AUTH_BASE_URL?.trim() ?? '';
    if (authUrl) {
      try {
        authHost = hostOf(authUrl);
      } catch {
        problems.push('NEON_AUTH_BASE_URL is not a valid URL.');
      }
    }
    if (authHost) {
      const appAuth = appAuthBaseUrl();
      if (appAuth) {
        try {
          if (hostOf(appAuth) === authHost) {
            problems.push(
              `NEON_AUTH_BASE_URL points at the app auth service from .env (${authHost}). ` +
                'The test branch must use its own auth URL; run `npm run db:test:up` again.',
            );
          }
        } catch {
          // Unparseable app auth URL is not this guard's problem.
        }
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(
      [
        'Refusing to run database-backed tests:',
        ...problems.map((problem) => `  - ${problem}`),
        '',
        localPostgres
          ? 'Use a loopback Postgres database whose name ends in "_test" (CI uses pgvector/pgvector:0.8.0-pg16).'
          : 'Set up an ephemeral branch with `npm run db:test:up` (see TESTING.md).',
      ].join('\n'),
    );
  }

  const target: TestDbTarget = {
    pooledUrl,
    unpooledUrl,
    pooledHost,
    unpooledHost,
    endpoint: localPostgres ? 'local-postgres' : endpointOf(pooledHost),
    authHost: authHost || null,
  };

  // Hosts only — never credentials.
  console.log(`[test-db] target:\n${describeTestDatabaseTarget(target)}`);
  return target;
}
