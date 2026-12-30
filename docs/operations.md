# Operations

## Getting Started

### Prerequisites

- Node.js 20.9 or newer (CI and Vercel run Node 24)
- npm
- Neon account and project credentials

### Installation

```bash
npm install
cp .env.example .env
```

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Pooled PostgreSQL connection used by app runtime. |
| `DATABASE_URL_UNPOOLED` | Yes | Direct connection used by Prisma CLI and introspection. |
| `NEON_AUTH_BASE_URL` | Yes | Neon Auth endpoint used by server and client auth. |
| `NEON_AUTH_COOKIE_SECRET` | Yes | Secret used to sign and encrypt auth cookies. |
| `APP_TIME_ZONE` | No | Fallback IANA timezone for event wall clocks and browse boundaries; defaults to `UTC`. |

Set deploy environment values separately because `.env` is gitignored.

### Database setup

```bash
npx prisma migrate deploy
```

For local development, use:

```bash
npx prisma migrate dev
```

Do not run `prisma db push` against this database. Constraints and migration-only
behavior live in migration SQL and can be dropped by push.

### Run the application

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Production build:

```bash
npm run build
npm run start
```

## Configuration

- `APP_TIME_ZONE` controls fallback event timezone parsing and browse day
  boundaries.
- `NODE_ENV` affects caching, cookie handling, and Prisma client caching.
- Security headers are configured for all routes and include `nosniff`, strict
  referrer policy, `X-Frame-Options: DENY`, HSTS, a permissions policy, and a
  report-only Content Security Policy.
- Next.js enables App Router cache components, partial prefetching, and the
  React compiler.
- Managed Auth session cookies are handled by Neon Auth, with render-safe cookie
  refresh in server components.

## Rate limiting

- Per-user fixed-window rate limits for write and fan-out operations.
- Durable rate-limit counters in PostgreSQL.
- Hourly Neon Function garbage collection for stale counters.

The query-embedding cache is in-process and keyed by model id plus the trimmed
query for ten minutes. It is per instance: a cold serverless instance starts
empty and pays one provider call for the first unseen query. The semantic path
is rate-limited per client IP via the Postgres limiter (`semanticSearch`,
60 requests per 10 minutes): forwarded IP headers are trusted only on Vercel
(`VERCEL=1`) or with `TRUST_PROXY_HEADERS=1`, the address must pass `net.isIP`,
and otherwise all untrusted callers share one budget. Rate-limited or
provider-failed requests render the keyword listing with the existing
unavailable notice instead of an error page.

## Security

- Authentication is provided by Neon Auth through a proxied route.
- Authenticated routes are protected by middleware.
- Server actions enforce organizer ownership and visibility rules.
- Check-in, attendee export, roster, and invite management are organizer-only.
- Private events return not-found style responses to unauthorized users where
  appropriate.
- Comments can be deleted by their author or by the event organizer.
- CSV output neutralizes spreadsheet formula injection.
- Database access uses parameterized Prisma queries.
- Security headers include:
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `X-Frame-Options: DENY`
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- Content Security Policy starts in report-only mode.

## Deployment

- The application is a Next.js production deployment target.
- Configure all environment variables in the deployment environment.
- Run database migrations before serving production traffic.
- Deploy the Neon function and trigger that perform hourly RateLimit cleanup.
- Use the direct `DATABASE_URL_UNPOOLED` connection only for migration and
  introspection operations.
- Set `APP_TIME_ZONE` explicitly in the deploy environment because `.env` is
  gitignored.
