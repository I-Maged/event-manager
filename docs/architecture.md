# Event Manager architecture

## Overview

Event Manager is designed around organizer and attendee workflows:

- Organizers create events, manage visibility, monitor RSVPs and waitlists,
  check attendees in, manage private invites, and send event updates.
- Attendees discover upcoming public events, RSVP, join waitlists, comment, and
  manage their saved events and notifications.
- The public browse experience supports search, category filtering, time
  windows, sorting, organizer filtering, and pagination.
- Private events remain accessible only to the organizer and RSVP holders
  after invite acceptance.
- Event times are authored with timezone information rather than relying only on
  the server clock.

## Architecture

The primary interactive architecture diagram is stored as a standalone HTML
artifact:

- [Event Manager Runtime Architecture](../archify/architecture/event-manager.architecture.html)

Open that file in a browser to use pan/zoom, search, focus, relationship
tracing, theme switching, and exports.

### Component overview

Core runtime components:

- Browser clients: React UI rendered through React Server Components and client
  components.
- Next.js server: App Router runtime and server rendering.
- Auth layer: Neon Auth SDK and proxy integration.
- Server actions and route handlers: mutations and API endpoints.
- Domain services: events, RSVP, invitations, comments, notifications, and
  check-in.
- Rate limiter: per-user fixed-window budgets and best-effort sweeps.
- Data access: Prisma client with the Neon adapter.
- Neon Postgres: managed PostgreSQL database.
- RateLimit GC: Neon Function and scheduled trigger for counter cleanup.

### Mermaid architecture overview

```mermaid
graph LR
    Browser[Browser clients] --> Next[Next.js server]
    Next --> Actions[Server actions and route handlers]
    Auth[Neon Auth layer] --> Next
    Actions --> Domain[Domain services]
    Domain --> Data[Prisma data access]
    Data --> Postgres[(Neon Postgres)]
    GC[Neon RateLimit GC] -. hourly cleanup .-> Postgres
    Next --> Auth
```

### Primary request / data path

1. Browser clients send requests to the Next.js server.
2. Auth middleware verifies and manages the session.
3. Server actions and route handlers validate input.
4. Domain services apply business rules, concurrency controls, and notification
   rules.
5. Data access queries Neon PostgreSQL through Prisma.
6. Responses revalidate affected paths and return to the browser.

## Trust boundaries

- Browser client boundary: untrusted user-facing code and network traffic.
- Application server boundary: Next.js server, auth integration, server
  actions, domain services, rate limiter, and data access.
- Neon-managed services boundary: PostgreSQL and the scheduled cleanup function,
  plus the externally managed Neon Auth identity service.

## External dependencies

- Neon PostgreSQL
- Neon Auth
- Neon Functions and function triggers
- React and Next.js runtime
- Prisma Client and Prisma Neon adapter
- Node.js runtime
- Browser clients using the generated UI

## Technology Stack

| Area | Technology |
| --- | --- |
| Framework | Next.js App Router 16 |
| UI | React 19, Tailwind CSS 4 |
| Identity | Neon Auth |
| Database | Neon PostgreSQL |
| ORM | Prisma 7 with Neon adapter |
| Language | TypeScript |
| Testing | Vitest, Testing Library, Playwright, axe-core |
| Styling | Tailwind CSS 4 |
| Runtime jobs | Neon Function Trigger |
| Data validation | Server-side form validation |

## Domain Model

Primary entities:

- `Event`: event identity and scheduling state.
- `RSVP`: attendee response, waitlist state, promotion state, opt-out, and
  check-in.
- `Comment`: event discussion message.
- `Notification`: in-app user notification.
- `RateLimit`: throttling counter.

Cardinality:

- One `Event` can have zero or more `RSVP` records.
- One `Event` can have zero or more `Comment` records.
- One `Event` can have zero or more `Notification` records.
- A `Notification` can refer to zero or one `Event`.
- Attendee identity is managed by Neon Auth and is not represented as a database
  foreign key in this application schema.

## HTTP and Application Surface

Primary API routes:

| Route | Purpose |
| --- | --- |
| `/api/auth/[...path]` | Neon Auth proxy |
| `/api/events/[id]/calendar` | ICS calendar export |
| `/api/events/[id]/attendees` | Attendee CSV export |

Major application routes:

| Route | Purpose |
| --- | --- |
| `/` | Marketing and redirect entry point |
| `/auth/sign-in`, `/auth/sign-up` | Authentication pages |
| `/events` | Public event discovery |
| `/events/new` | Event creation |
| `/events/[id]` | Event detail |
| `/events/[id]/edit` | Event editing and deletion |
| `/invite/[token]` | Private invite acceptance |
| `/my-events` | Organizer dashboard |
| `/wishlist` | Saved promotions and waitlists |
| `/notifications` | Notification center |
| `/account` | Account identity details |

Server actions handle event creation, edits, comments, invitations, RSVPs,
notifications, and check-in workflows.

## Runtime Behavior

- Next.js App Router runs in Node.js.
- Dynamic request boundaries are used for session-sensitive pages.
- Server Components and route handlers access the database at request time.
- Prisma uses the Neon adapter over the pooled connection URL.
- Time-sensitive event counts use RepeatableRead snapshots.
- RSVP operations use PostgreSQL advisory transaction locks.
- React `cache` deduplicates event and count reads during a render.
- Server error correlation is handled by instrumentation.
- Rate-limit modules retain process-local state and use the durable table as the
  long-lived counter source.

## Project Structure

```text
event-manager/
├── archify/              # Reference diagrams
├── functions/            # Neon runtime functions
├── prisma/               # Schema and migrations
├── scripts/              # Database and test automation
├── src/
│   ├── app/              # Routes, pages, layouts, and server actions
│   ├── components/       # Shared UI components
│   ├── db.ts             # Prisma client initialization
│   ├── lib/              # Domain and integration logic
│   └── proxy.ts          # Auth middleware
├── tests/
│   ├── components/       # Component tests
│   ├── db/               # Database integration tests
│   ├── e2e/              # Playwright tests
│   ├── http/             # HTTP contract tests
│   ├── perf/             # Performance tests
│   └── unit/             # Unit tests
├── TESTING.md
├── package.json
└── README.md
```
