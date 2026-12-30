# Event Manager

A full-stack Next.js app for discovering, running and attending events, with
semantic search, RSVP waitlists, organizer tools and timezone-aware scheduling.

**Live app:** <https://event-manager-topaz-nine.vercel.app/> — seeded demo events,
open sign-up.

![Event Manager browse and search page](docs/screenshots/browse-search.jpg)

## What you can do

- **Find events:** browse public events, search by keyword or natural-language
  description, and filter by category, date or organizer.
- **RSVP:** mark yourself going, maybe or not going; join the waitlist when an
  event fills and get promoted when a seat opens.
- **Organize:** create and edit events, share private invite links, check
  attendees in and export the roster as CSV.
- **Stay involved:** comment, receive in-app notifications, add events to your
  calendar and revisit promoted events from your wishlist.

## What was hard

- **Semantic search in one SQL statement:** A hard-filtered CTE computes cosine
  similarity and keyword rank in the same query, while
  [natural-language mode](src/lib/ai/nl-search.ts) parses a query into structured
  filters before searching. The cutoffs are calibrated with
  `npm run search:calibrate`, and a provider failure falls back to keyword search
  ([code](src/lib/ai/semantic-events.ts)).
- **RSVP and waitlist concurrency:** Two attendees cancelling at the same moment
  could both see one free seat and promote the same waitlisted person twice. The
  count, upsert and promotion sit inside one transaction-scoped Postgres advisory
  lock, with the race covered by the
  [concurrency test](tests/db/rsvp-concurrency.test.ts)
  ([code](src/lib/rsvp.ts)).
- **Rate limiting with no Redis:** Each check is one atomic Postgres upsert that
  advances a fixed-window counter: per user for most actions and per IP for
  semantic search. Forwarded IP headers are trusted only on Vercel or with
  `TRUST_PROXY_HEADERS` ([code](src/lib/rate-limit.ts)).
- **Timezone-aware scheduling:** Organizers author events with an IANA timezone
  and the app stores a UTC instant, so the server clock never decides a local
  start time. Display and calendar-day labels use the event's zone, including DST
  transitions ([code](src/lib/time.ts)).

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Prisma 7, Neon
Postgres with pgvector, Neon Auth, Vitest and Playwright.

## Run it locally

Copy .env.example to .env, then fill it using the [environment variable list](docs/operations.md#environment-variables).

```bash
npm install
cp .env.example .env
npx prisma migrate deploy
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Tests and CI

`npm test`, `npm run test:db` and `npm run test:http` run the unit/component,
database and HTTP suites, while `npm run verify` runs typecheck, lint and a
production build. CI runs typecheck, lint, unit/component tests, the build and
the database suite, but the HTTP suite is not in CI yet because its roster setup
still needs a real Neon Auth service.

## More

[Documentation](docs/) · [Architecture](docs/architecture.md) ·
[Database](docs/database.md) · [AI](docs/ai.md) · [Operations](docs/operations.md) ·
[Requirements](docs/requirements.md) · [Testing](TESTING.md)

## License

All rights reserved.
