export const LOCAL_POSTGRES_TEST_TARGET = 'local-postgres';

/**
 * Explicit opt-in for running database-backed tests against a local/CI
 * Postgres container instead of an ephemeral Neon branch.
 *
 * Production and Vercel always stay on the Neon adapter, even if the flag is
 * present in the environment.
 */
export function isLocalPostgresTestTarget(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env.TEST_DB_TARGET === LOCAL_POSTGRES_TEST_TARGET &&
    env.NODE_ENV !== 'production' &&
    !env.VERCEL?.trim()
  );
}
