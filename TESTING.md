# Testing

Testing documentation is maintained in `TESTING.md`; this section summarizes the
available layers and commands.

Commands:

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | Repository lint |
| `npm run verify` | Typecheck, repo-wide lint, build |
| `npm test` | Unit and component tests |
| `npm run test:db` | Database integration tests |
| `npm run test:http` | HTTP contract tests |
| `npm run test:perf` | Performance tests |
| `npm run test:e2e` | Playwright E2E suite |
| `npm run test:e2e:smoke` | Smoke tests |
| `npm run test:all` | Full test sequence |
| `npm run reembed:all -- --allow-writes` | Overwrites every Event/Comment embedding and model metadata, then recomputes all UserTaste rows; the only rollback is another re-embed. Prints the target host and refuses without `--allow-writes` (or `PROBE_ALLOW=1`). |
| `npm run seed:demo -- --allow-writes` | Inserts, re-dates, or re-embeds 12 public demo events under the synthetic organizer “Kultur Collective Berlin”, and upserts synthetic attendee GOING RSVPs with varied counts (idempotent; never touches real users). Prints the target host and refuses without `--allow-writes` (or `PROBE_ALLOW=1`). |

Test layers:

- Unit tests cover utilities, validation, timezone logic, search, and auth cookie
  handling.
- Component tests exercise UI components with Testing Library.
- Database integration tests use an ephemeral Neon branch or a local Postgres
  container, factories, concurrency checks, idempotency checks, and fault
  injection.
- HTTP contract tests launch the built application and verify headers, auth,
  calendar, and CSV behavior.
- E2E tests use desktop Chromium and mobile emulation with seeded roles.
- Performance tests cover browse, RSVP, waitlist, and wishlist-queue flows.
- Hygiene tests prevent non-deterministic test patterns such as `waitForTimeout`
  and skipped test guards.
- Coverage is collected with V8 and configured thresholds.
- `npm run db:test:drift` checks migration/schema consistency.

Ephemeral database tests require setup from `TESTING.md`. Playwright global setup
seeds data and global teardown verifies that tables are empty after the run.

## Local Postgres without Neon

The database suite can run against the same pgvector image CI uses, with no Neon
account or credentials:

```bash
docker run --rm -d --name event-manager-test-db \
  -e POSTGRES_USER=event_manager \
  -e POSTGRES_PASSWORD=event_manager \
  -e POSTGRES_DB=event_manager_test \
  -p 5432:5432 \
  pgvector/pgvector:0.8.0-pg16

export TEST_DB_ALLOW=1
export TEST_DB_TARGET=local-postgres
export DATABASE_URL="postgresql://event_manager:event_manager@127.0.0.1:5432/event_manager_test"
export DATABASE_URL_UNPOOLED="$DATABASE_URL"

npx prisma migrate deploy
npm run test:db
```

`local-postgres` mode requires loopback URLs whose database name ends in `_test`,
refuses `NODE_ENV=production` and `VERCEL=1`, and leaves the Neon branch path
unchanged when it is not selected.

## Continuous integration

`.github/workflows/ci.yml` runs on every branch push and on pull requests to
`main`. The `check` job runs typecheck, repo-wide lint, unit/component tests and a
production build with placeholder values. The `db` job runs migrations and the
database suite against `pgvector/pgvector:0.8.0-pg16`. Neither job needs provider
keys or Neon credentials.

HTTP tests are not in CI yet because only AI provider calls are stubbed; their
roster setup still needs a real Neon Auth service. That leaves a coverage gap:
CI does not yet prove that pages degrade instead of breaking under dependency
failures. Restore the HTTP suite to CI once Neon Auth can be stubbed.
