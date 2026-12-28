import { createHash } from 'crypto';
import { isIP } from 'node:net';
import { prisma } from '@/db';

/** Shared client-facing message for every throttled action. */
export const RATE_LIMIT_MESSAGE = 'Too many requests — please wait a moment.';

export type RateLimitScope =
  | 'comment'
  | 'commentSearch'
  | 'rsvp'
  | 'invite'
  | 'accept'
  | 'eventEdit'
  | 'eventCreate'
  | 'commentDelete'
  | 'checkIn'
  | 'nlSearch'
  | 'recommendation'
  | 'copilot'
  | 'semanticSearch';

/**
 * Per-user budgets for the actions that write (or fan out notifications).
 * `comment` is tightest because one comment fans out up to 20 notifications;
 * `eventEdit` fans out to every holder of the event; `eventCreate` bounds
 * unbounded event creation (10/hour).
 *
 * Cheap, idempotent, caller-scoped toggles (`markRead`, `dismissPromotion`,
 * `setNotifyOnUpdate`) are deliberately unlimited.
 */
export const RATE_LIMITS: Record<
  RateLimitScope,
  { limit: number; windowMs: number }
> = {
  comment: { limit: 5, windowMs: 60_000 },
  // Search is read-only and must not consume the comment-posting budget.
  commentSearch: { limit: 30, windowMs: 60_000 },
  rsvp: { limit: 30, windowMs: 60_000 },
  invite: { limit: 10, windowMs: 60_000 },
  accept: { limit: 10, windowMs: 60_000 },
  eventEdit: { limit: 10, windowMs: 60_000 },
  eventCreate: { limit: 10, windowMs: 60 * 60_000 },
  commentDelete: { limit: 30, windowMs: 60_000 },
  checkIn: { limit: 60, windowMs: 60_000 },
  nlSearch: { limit: 20, windowMs: 60 * 60_000 },
  recommendation: { limit: 30, windowMs: 60_000 },
  copilot: { limit: 10, windowMs: 60 * 60_000 },
  // Per-IP budget for the semantic event-search path (query embedding).
  semanticSearch: { limit: 60, windowMs: 10 * 60_000 },
};

/**
 * Fixed-window counter in Postgres (this stack has no Redis).
 *
 * One atomic statement: insert-or-increment, resetting the window when it has
 * elapsed. `ON CONFLICT ("key")` is valid because `key` is the primary key, so
 * concurrent callers cannot both read then write the same count. Returns false
 * once the current window's count exceeds `limit`.
 *
 * `windowStart` is timestamptz, so the `now() - interval` comparison needs no
 * session-timezone conversion.
 */
export async function consume(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimit"."windowStart" < now() - (${windowMs}::int * interval '1 millisecond')
        THEN 1
        ELSE "RateLimit"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimit"."windowStart" < now() - (${windowMs}::int * interval '1 millisecond')
        THEN now()
        ELSE "RateLimit"."windowStart"
      END
    RETURNING "count"
  `;
  return Number(rows[0]?.count ?? 1) <= limit;
}

/**
 * Lazy cleanup of rows whose window is long past. Rows are tiny, but the table
 * is otherwise unbounded; sweeping every Nth call keeps it out of the request
 * path for all but a rare caller. Failures are logged, never surfaced.
 *
 * This is **best effort only**: `callsSinceCleanup` is module state, so on
 * serverless (many instances, frequent cold starts) the sweep may never fire
 * per process. The authoritative GC is the scheduled job in
 * `scripts/sql/rate-limit-cleanup.sql` (Neon scheduled function/cron):
 *
 *   DELETE FROM "RateLimit" WHERE "windowStart" < now() - interval '1 day';
 */
const CLEANUP_EVERY = 500;
const CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;
let callsSinceCleanup = 0;

/** Delete counters whose window ended before `olderThan`. Returns rows removed. */
export async function deleteStaleRateLimits(olderThan: Date): Promise<number> {
  const result = await prisma.rateLimit.deleteMany({
    where: { windowStart: { lt: olderThan } },
  });
  return result.count;
}

async function sweepStaleRows(): Promise<void> {
  callsSinceCleanup += 1;
  if (callsSinceCleanup < CLEANUP_EVERY) return;
  callsSinceCleanup = 0;
  try {
    await deleteStaleRateLimits(new Date(Date.now() - CLEANUP_AGE_MS));
  } catch (error) {
    console.error('rate limit cleanup failed', { error });
  }
}

/** Short, non-reversible id for logs (never log the raw Managed Auth id). */
function logUser(userId: string): string {
  return createHash('sha256').update(userId).digest('hex').slice(0, 12);
}

/** Hash a limiter subject so raw IPs/user ids are not stored as keys. */
export function hashRateLimitSubject(subject: string): string {
  return createHash('sha256').update(subject).digest('hex').slice(0, 32);
}

/**
 * Subject used when a client address cannot be trusted (no trusted proxy or
 * invalid forwarded header). Everyone shares one bucket so the limit still
 * binds instead of being bypassed with a forged header.
 */
export const SHARED_RATE_LIMIT_SUBJECT = hashRateLimitSubject('shared');

/**
 * Whether `x-forwarded-for` is trustworthy. Vercel overwrites it, so VERCEL=1
 * is sufficient there; other deployments must opt in explicitly when a proxy
 * they control sets it.
 */
function trustForwardedHeaders(): boolean {
  return (
    process.env.VERCEL?.trim() === '1' ||
    process.env.TRUST_PROXY_HEADERS?.trim() === '1'
  );
}

function parseIpHop(value: string | null | undefined): string | null {
  if (!value) return null;
  const candidate = value.trim();
  if (!candidate) return null;
  let ip = candidate;
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end === -1) return null;
    ip = ip.slice(1, end);
  } else {
    const parts = ip.split(':');
    if (
      parts.length === 2 &&
      /^\d+$/.test(parts[1] ?? '') &&
      isIP(parts[0] ?? '')
    ) {
      ip = parts[0] ?? ip;
    }
  }
  return isIP(ip) ? ip.toLowerCase() : null;
}

/**
 * Extract and validate the first `x-forwarded-for` hop. Returns null for
 * malformed values (including ports/brackets that do not contain a valid IP).
 */
export function firstValidForwardedIp(value: string | null): string | null {
  if (!value) return null;
  return parseIpHop(value.split(',')[0]);
}

/**
 * Extract and validate the rightmost `x-forwarded-for` hop. A proxy we control
 * appends the address it saw, so the rightmost hop is the only one a client
 * cannot forge when `TRUST_PROXY_HEADERS=1`.
 */
export function lastValidForwardedIp(value: string | null): string | null {
  if (!value) return null;
  const hops = value.split(',');
  return parseIpHop(hops[hops.length - 1]);
}

/**
 * Resolve the hashed limiter subject for a request. Without trusted proxy
 * configuration every caller shares one bucket. When trust is configured,
 * Vercel's dedicated header wins; otherwise only the rightmost hop appended by
 * our own proxy is trusted.
 */
export function clientRateLimitSubject(
  getHeader: (name: string) => string | null,
): string {
  if (!trustForwardedHeaders()) return SHARED_RATE_LIMIT_SUBJECT;
  if (process.env.VERCEL?.trim() === '1') {
    const vercelForwarded = firstValidForwardedIp(
      getHeader('x-vercel-forwarded-for'),
    );
    if (vercelForwarded) return hashRateLimitSubject(vercelForwarded);
  }
  const forwarded = lastValidForwardedIp(getHeader('x-forwarded-for'));
  if (forwarded) return hashRateLimitSubject(forwarded);
  const realIp = parseIpHop(getHeader('x-real-ip'));
  return realIp ? hashRateLimitSubject(realIp) : SHARED_RATE_LIMIT_SUBJECT;
}

/**
 * Enforce the per-user budget for `scope`. Returns a client-facing error object
 * for the action to return, or null when the caller may proceed.
 *
 * Fails **open** by design: a limiter outage (missing table, DB error) must not
 * take down commenting or RSVP, and during a real DB outage the action fails
 * anyway. The failure is logged with a stable marker and a hashed user id so it
 * can be alerted on without leaking identities. Revisit fail-closed only if
 * abuse is actually observed on the `comment` scope.
 *
 * Callers invoke this after the auth guard, so only authenticated users are
 * counted and keys are `{scope}:{userId}`.
 */
export async function enforceRateLimit(
  scope: RateLimitScope,
  userId: string,
): Promise<{ ok: false; error: string } | null> {
  const { limit, windowMs } = RATE_LIMITS[scope];
  try {
    await sweepStaleRows();
    const allowed = await consume(`${scope}:${userId}`, limit, windowMs);
    return allowed ? null : { ok: false, error: RATE_LIMIT_MESSAGE };
  } catch (error) {
    console.error('rate limit check failed (failing open)', {
      scope,
      user: logUser(userId),
      error,
    });
    return null;
  }
}
