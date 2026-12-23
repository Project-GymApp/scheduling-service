# Virtue Scheduling Service

The gym's timetable: activities, the sessions staff publish (one-off or repeating weekly or monthly),
and clients' bookings - made in the portal or at the front desk, never more than a session's places.
Cancelled sessions are emailed to the clients who held a place.

Specification: `specs/014-scheduling` in the Virtue SaaS repository (`spec.md`, `plan.md`,
`research.md` R-1001-R-1021, `data-model.md`, `contracts/`, `quickstart.md`).

## Architecture

NestJS 11 on Node 24 · PostgreSQL through TypeORM (own `DataSource`, no `@nestjs/typeorm`) · RabbitMQ
through `amqplib` · peers through `@nestjs/axios` · `jose` · `@nestjs/config`, `class-validator`,
`@nestjs/terminus`, `prom-client`.

| Port | Surface |
|---|---|
| `8090` | `/api/v1` staff routes (staff sessions, five permissions) · `/api/v1/me` client routes (client sessions) · `/internal/v1/activities/{id}` (C34, C21 service tokens) · `/public/v1/gyms/{slug}/week` (017, no session, limited per source) and the same week as `/api/v1/page-week` for any session of the gym |
| `8190` | `/health/live`, `/health/ready` (own database), `/metrics` |

```text
src/
  activities/  series/  sessions/  bookings/  settings/  notices/  page-week/
  clients/        People (C2, C3, C4, C35), Organization (C5, C6, C18, C23), Billing (C33); answers validated (dto/)
  common/         guards (staff and client sessions, @RequiresPermission, C21 service tokens), filters,
                  pipes, validators, request interfaces
  messaging/      outbox, relay, broker (exchange virtue.scheduling), consumers
  database/       DataSource, TenantTransaction, naming strategy, migrations (sql/ carries the SQL)
  security/  health/  observability/  config/
```

Each feature folder follows Virtue SaaS `specs/011-nestjs-refactor/contracts/service-template.md`.

### Persistence

Every unit of work runs through `TenantTransaction`: `run(tenantId, em => ...)` fixes the gym
(`virtue.tenant_id`) so row-level security sees exactly one; `system()` fixes none (relay, readiness);
`platform()` sets `virtue.platform`, which only the SELECT policies on `series` and
`cancellation_notices` admit - the series scheduler and the notice worker find work across gyms with
it and write each gym's rows through `run` (R-1018).

## What this service must never have

1. **A DELETE** - in a grant, a statement or a route. Activities are archived, series ended, sessions
   and bookings cancelled. `tests/integration/schema.spec.ts`, `tests/architecture/`.
2. **More bookings than places.** `CHECK (booked_count BETWEEN 0 AND capacity)` holds it whatever the
   code does; a booking is one conditional `UPDATE` (R-1005).
3. **A client's address.** The cancellation email reads it from People when it is sent; nothing here
   stores it (R-1012).
4. **A booking on a guess.** Billing unreachable refuses with `503 eligibility-unavailable` (R-1006).

## Reasons the code does not show

The code carries no comments (constitution, Principle X). What a change here could break without noticing:

- **`If-Match` is required on changes.** A read returns the row's version as an `ETag`; a change without it is `428`, so nobody overwrites a change they have not seen.
- **Service tokens fail closed.** One token is cached per audience and renewed a minute early; concurrent callers share one request. With Auth down the cached token is used until it expires, then outbound calls answer `503`.
- **Logs keep an allowlist of fields.** Anything not on the list is dropped, and the logger is given identifiers, never an event. A failed health check or a wrong setting is reported without its value: a driver error can name hosts and roles.
- **Eligibility is asked before any transaction, and never retried by default,** because a booking waits on it. In the portal's lists a missing answer is `canBook: null`; booking itself still refuses.
- **The staff-deactivated consumer locks series before sessions,** the same order as the scheduler, so the two cannot deadlock.
- **`UNIQUE (series_id, local_date)` makes a repeated or second scheduler write nothing.**
- **A cancellation notice is claimed with a lease and `SKIP LOCKED`.** People and Organization are asked outside the transaction, and it is marked sent once the broker confirms.
- **A session keeps its local date and time;** 18:00 stays 18:00 across a clock change. A time that does not exist moves to the first valid minute after it; one that happens twice takes the first.
- **Known limits:** branch names are read for the first 200 branches; a series cannot be changed from its first day or earlier, only ended and created again.

## Local development

```bash
pnpm install
docker compose up -d          # PostgreSQL on 5446, RabbitMQ on 5672
cp .env.example .env
pnpm migrate
pnpm start:dev
```

With the other services: Virtue SaaS `platform/README.md`.

### Tests

```bash
TEST_DB_URL=postgres://scheduling_owner:owner_password@127.0.0.1:5446/scheduling \
TEST_AMQP_URL=amqp://virtue:virtue@127.0.0.1:5672/scheduling-test pnpm test
```

Without them, Testcontainers starts PostgreSQL and RabbitMQ. Use `127.0.0.1`, not `localhost`.

Operations: [`docs/operations.md`](docs/operations.md). Security notes: [`SECURITY.md`](SECURITY.md).
