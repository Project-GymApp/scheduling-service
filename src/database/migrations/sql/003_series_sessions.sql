-- A series is a repeat rule that writes its sessions ahead (research R-1002);
-- a session is one occurrence, the row a booking holds its place in.
-- branch_id, leader_staff_id are references to other services, never keys.

CREATE TABLE series (
    id                  uuid          PRIMARY KEY,
    tenant_id           uuid          NOT NULL,
    activity_id         uuid          NOT NULL REFERENCES activities (id),
    branch_id           uuid          NOT NULL,
    rule_kind           varchar(16)   NOT NULL,
    "interval"          smallint      NOT NULL CONSTRAINT series_interval CHECK ("interval" >= 1),
    weekdays            smallint[],
    month_day           smallint,
    month_ordinal       smallint,
    month_weekday       smallint,
    start_time          time          NOT NULL,
    end_time            time          NOT NULL,
    leader_staff_id     uuid          NOT NULL,
    capacity            int           NOT NULL CONSTRAINT series_capacity CHECK (capacity >= 1),
    first_date          date          NOT NULL,
    last_date           date,
    timezone            varchar(64)   NOT NULL,
    generated_through   date          NOT NULL,
    status              varchar(10)   NOT NULL DEFAULT 'ACTIVE' CONSTRAINT series_status CHECK (status IN ('ACTIVE', 'ENDED')),
    previous_series_id  uuid          REFERENCES series (id),
    version             int           NOT NULL DEFAULT 1,
    created_at          timestamptz   NOT NULL DEFAULT now(),
    updated_at          timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT series_times CHECK (end_time > start_time),
    CONSTRAINT series_dates CHECK (last_date IS NULL OR last_date >= first_date),
    -- Each kind carries exactly its own rule columns.
    CONSTRAINT series_rule CHECK (
        (rule_kind = 'WEEKLY'
            AND weekdays IS NOT NULL AND cardinality(weekdays) BETWEEN 1 AND 7
            AND weekdays <@ ARRAY[1,2,3,4,5,6,7]::smallint[]
            AND month_day IS NULL AND month_ordinal IS NULL AND month_weekday IS NULL)
        OR (rule_kind = 'MONTHLY_DAY'
            AND month_day BETWEEN 1 AND 31
            AND weekdays IS NULL AND month_ordinal IS NULL AND month_weekday IS NULL)
        OR (rule_kind = 'MONTHLY_WEEKDAY'
            AND month_ordinal IN (1, 2, 3, 4, -1) AND month_weekday BETWEEN 1 AND 7
            AND weekdays IS NULL AND month_day IS NULL)
    )
);

CREATE INDEX series_open ON series (generated_through) WHERE status = 'ACTIVE';

CREATE TABLE sessions (
    id                     uuid          PRIMARY KEY,
    tenant_id              uuid          NOT NULL,
    activity_id            uuid          NOT NULL REFERENCES activities (id),
    branch_id              uuid          NOT NULL,
    series_id              uuid          REFERENCES series (id),
    local_date             date          NOT NULL,
    start_time             time          NOT NULL,
    end_time               time          NOT NULL,
    starts_at              timestamptz   NOT NULL,
    ends_at                timestamptz   NOT NULL,
    leader_staff_id        uuid          NOT NULL,
    leader_inactive        boolean       NOT NULL DEFAULT false,
    capacity               int           NOT NULL CONSTRAINT sessions_capacity CHECK (capacity >= 1),
    -- The capacity invariant (014 FR-017), held by the database whatever the code does.
    booked_count           int           NOT NULL DEFAULT 0 CONSTRAINT sessions_booked CHECK (booked_count BETWEEN 0 AND capacity),
    status                 varchar(10)   NOT NULL DEFAULT 'SCHEDULED' CONSTRAINT sessions_status CHECK (status IN ('SCHEDULED', 'CANCELLED')),
    detached               boolean       NOT NULL DEFAULT false,
    cancelled_at           timestamptz,
    cancelled_by_type      varchar(10)   CONSTRAINT sessions_cancelled_by CHECK (cancelled_by_type IN ('STAFF', 'SYSTEM')),
    cancelled_by_staff_id  uuid,
    version                int           NOT NULL DEFAULT 1,
    created_at             timestamptz   NOT NULL DEFAULT now(),
    updated_at             timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT sessions_times CHECK (end_time > start_time AND ends_at > starts_at),
    CONSTRAINT sessions_one_per_day UNIQUE (series_id, local_date)
);

CREATE INDEX sessions_by_start ON sessions (tenant_id, starts_at);
CREATE INDEX sessions_by_leader ON sessions (tenant_id, leader_staff_id, starts_at);
CREATE INDEX sessions_by_branch ON sessions (tenant_id, branch_id, starts_at);

ALTER TABLE series ENABLE ROW LEVEL SECURITY;
ALTER TABLE series FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON series
    USING (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid);
-- The scheduler finds every gym's open series; it writes each through its own gym (R-1018).
CREATE POLICY platform_read ON series FOR SELECT
    USING (current_setting('virtue.platform', true) = 'on');

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sessions
    USING (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON series, sessions TO scheduling_app;
