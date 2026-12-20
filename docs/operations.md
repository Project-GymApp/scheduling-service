# Scheduling Service - operations

## Events

Every change writes its event to `outbox` in the same transaction. The relay (every `RELAY_INTERVAL_MS`)
publishes in order to `virtue.scheduling` and marks each row published on the broker's confirm. With the
broker down, changes keep succeeding and rows wait. `scheduling_events_published_total{type}` counts
what went out.

## Consumed queues

`scheduling.people.client-deactivated`, `scheduling.people.staff-deactivated`,
`scheduling.organization.branch-deactivated`, each with a `.dlq` on `scheduling.dlx`. A message with no
resolvable gym, or a handler failing three times, goes to the dead-letter queue and stays there.
