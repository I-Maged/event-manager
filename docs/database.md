# Database

## Database and Migrations

Application domain tables:

| Table | Purpose |
| --- | --- |
| `Event` | Event identity, metadata, visibility, capacity, timezone, and invite token. |
| `RSVP` | Attendee response status, waitlist promotions, attendee check-in, and notification opt-out. |
| `Comment` | Event discussion messages. |
| `Notification` | User notifications for event changes, cancellations, promotions, comments, and reminders. |
| `RateLimit` | Fixed-window per-scope counters. |

ERD source:

- [Database ERD Markdown](../archify/erd.md)

```mermaid
erDiagram
    EVENT {
        string id PK
        string title
        string description
        datetime date
        string timeZone
        string location
        int maxAttendees
        boolean isPublic
        EventCategory category
        datetime createdAt
        datetime updatedAt
        string userId
        string organizerName
        string inviteToken UK
    }

    RSVP {
        string id PK
        RSVPStatus status
        datetime createdAt
        datetime updatedAt
        datetime promotedAt
        string attendeeName
        datetime checkedInAt
        string checkedInBy
        boolean notifyOnUpdate
        string userId
        string eventId FK
    }

    COMMENT {
        string id PK
        string eventId FK
        string userId
        string authorName
        string body
        datetime createdAt
    }

    NOTIFICATION {
        string id PK
        string userId
        string eventId FK
        NotificationType type
        string title
        string body
        datetime readAt
        datetime createdAt
    }

    RATE_LIMIT {
        string key PK
        int count
        timestamptz windowStart
    }

    EVENT ||--o{ RSVP : "RSVP.eventId -> Event.id; onDelete Cascade"
    EVENT ||--o{ COMMENT : "Comment.eventId -> Event.id; onDelete Cascade"
    EVENT |o--o{ NOTIFICATION : "Notification.eventId -> Event.id; nullable; onDelete Cascade"
```

Notes:

- `Event.inviteToken` is unique when present.
- `RSVP(userId, eventId)` is unique.
- `RateLimit.key` is the primary key.
- `Event.maxAttendees` is either `NULL` or greater than zero at the database
  level.
- `Comment.body` is limited to 1000 characters at the database level.
- Several indexes exist for user, event, status, creation, and read-state queries.
- Neon Auth user IDs are plain strings, not foreign keys, because identity is
  managed externally.
- Run `npm run db:test:drift` to detect schema drift.

## Scheduled Jobs

The `RateLimit` table is garbage collected hourly by a Neon Function Trigger
declared in `neon.ts`.

- Function slug: `ratelimitgc`
- Trigger name: `rate-limit-gc-hourly`
- Cron: `17 * * * *` UTC
- Handler: `functions/rate-limit-cleanup.ts`

Manual cleanup:

```bash
npx tsx scripts/rate-limit-cleanup.ts          # dry run
npx tsx scripts/rate-limit-cleanup.ts --apply  # delete stale rows
```

The in-process sweep is best effort only; the scheduled job is authoritative.
