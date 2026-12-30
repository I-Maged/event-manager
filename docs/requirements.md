# Requirements

## Features

### Event discovery and browsing

- Upcoming public event grid with 12 events per page.
- Text search, category filter, time window filters (`today`, `week`, `month`),
  sort by date, newest, or popular.
- Organizer filtering and pagination.
- Category count summary.
- Event detail pages for public and permitted private events.
- Empty state, loading behavior, and not-found handling.

### Event lifecycle

- Create events with required future dates.
- Edit event metadata, visibility, capacity, date, time zone, location, and
  category.
- Delete events.
- Event organizer ownership is enforced server-side.
- Capacity cannot be reduced below the current number of `GOING` attendees.
- Increasing capacity promotes waitlisted attendees in FIFO order.
- Past events cannot receive new RSVPs or comments.

### RSVP, waitlist, and notifications

- RSVP statuses: `GOING`, `MAYBE`, `NOT_GOING`, and `WAITLISTED`.
- Waitlist assignment when an event is at capacity.
- Automatic promotion of waitlisted attendees when capacity increases.
- “You got in!” promotion banner on the wishlist page.
- Opt-in update notifications per RSVP.
- Best-effort fan-out that does not roll back the originating write.

### Organizer tools

- Organizer dashboard for upcoming and past events.
- Stats and filtering on `my-events`.
- Attendee roster and CSV export.
- Per-attendee check-in and undo.
- Invite link generation, revocation, and regeneration for private events.
- Event update and cancellation fan-out to opted-in holders.

### Comments, notifications, and engagement

- Threaded discussion support with author and organizer delete permissions.
- Comment body is limited to 1000 characters.
- In-app notification center with unread counts.
- Mark one or all notifications as read.
- Upcoming-events widget with lazy reminder generation.

### Scheduling, calendar, and timezone support

- IANA timezone support for event wall clocks.
- Default application timezone fallback via `APP_TIME_ZONE`.
- ICS calendar export with fixed two-hour event duration.
- Google Calendar link generation.
- Browse day boundaries are calculated in the configured application time zone.

### Data export

- Attendee CSV export with 500-row streaming pages and spreadsheet formula
  injection protection.

## Functional Requirements

- FR-01 Authentication and session management is handled through Neon Auth; protected
  routes require authenticated users.
- FR-02 Users can create, edit, and delete their own events.
- FR-03 Public event discovery supports search, category, time window, sort,
  organizer filtering, and pagination.
- FR-04 Event detail access respects public and private visibility rules.
- FR-05 Attendees can RSVP as `GOING`, `MAYBE`, or `NOT_GOING`; full events place
  attendees on a waitlist.
- FR-06 Capacity cannot fall below current `GOING` attendance, and capacity
  increases promote eligible waitlisted attendees.
- FR-07 Organizers can view rosters, export attendees, and check attendees in and
  out.
- FR-08 Users can add comments and authors or event organizers can delete them.
- FR-09 Notification fan-out supports promotion, event update, event cancellation,
  comment, and reminder types.
- FR-10 Private events use reusable, revocable, and regenerable invite tokens.
- FR-11 Calendar export supports ICS generation and Google Calendar links.
- FR-12 CSV attendee export streams rows and neutralizes spreadsheet formula
  injection.
- FR-13 The notifications page lazily generates reminders for events occurring
  within 48 hours.
- FR-14 Event date input, parsing, validation, and display are timezone-aware.
- FR-15 Write-heavy operations use per-user rate limits.

## Non-Functional Requirements

- NFR-01 Static quality is gated through TypeScript and scoped ESLint.
- NFR-02 Request rendering uses cache and query patterns that avoid repeated
  database work.
- NFR-03 RSVP capacity mutations are serialized with PostgreSQL advisory locks.
- NFR-04 Notification fan-out is best effort and does not roll back parent writes.
- NFR-05 Requests receive security, transport, framing, referrer, and content
  type headers.
- NFR-06 User-generated content is rendered with React escaping; SQL access is
  parameterized through Prisma.
- NFR-07 Interactive views are covered by accessibility testing in E2E.
- NFR-08 Event wall-clock behavior is controlled through IANA timezone handling
  and configuration.
- NFR-09 Schema changes are migration-only and protected by drift checks.
- NFR-10 Required environment values are validated at runtime.
- NFR-11 Server-side failures are correlated through an instrumentation error
  hook.
- NFR-12 Database tests run against isolated disposable Neon branches with safety
  guards.
