-- The gym's booking horizon (014 FR-020, Q5): no row means 7 days.

CREATE TABLE scheduling_settings (
    tenant_id             uuid          PRIMARY KEY,
    booking_horizon_days  smallint      NOT NULL CONSTRAINT settings_horizon CHECK (booking_horizon_days BETWEEN 1 AND 60),
    version               int           NOT NULL DEFAULT 1,
    updated_at            timestamptz   NOT NULL DEFAULT now()
);

-- One row per booking the gym cancelled before the session started: the intent
-- to email that client (research R-1012). It holds no address and no name -
-- those are read from People when the email is built, and never stored here.

CREATE TABLE cancellation_notices (
    id               uuid          PRIMARY KEY,
    tenant_id        uuid          NOT NULL,
    booking_id       uuid          NOT NULL UNIQUE REFERENCES bookings (id),
    status           varchar(12)   NOT NULL DEFAULT 'PENDING'
                     CONSTRAINT notices_status CHECK (status IN ('PENDING', 'SENT', 'NO_ADDRESS', 'ABANDONED')),
    attempts         smallint      NOT NULL DEFAULT 0,
    next_attempt_at  timestamptz   NOT NULL DEFAULT now(),
    created_at       timestamptz   NOT NULL DEFAULT now(),
    updated_at       timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX notices_due ON cancellation_notices (next_attempt_at) WHERE status = 'PENDING';

ALTER TABLE scheduling_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduling_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON scheduling_settings
    USING (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid);

ALTER TABLE cancellation_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cancellation_notices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON cancellation_notices
    USING (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid);
-- The notice worker finds every gym's due notices; it handles each through its own gym.
CREATE POLICY platform_read ON cancellation_notices FOR SELECT
    USING (current_setting('virtue.platform', true) = 'on');

GRANT SELECT, INSERT, UPDATE ON scheduling_settings, cancellation_notices TO scheduling_app;
