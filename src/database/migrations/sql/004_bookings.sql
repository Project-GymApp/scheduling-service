-- One client's place in one session. Kept for ever: a cancellation changes its
-- status and says who ended it. client_id and the staff ids are People's.

CREATE TABLE bookings (
    id                  uuid          PRIMARY KEY,
    tenant_id           uuid          NOT NULL,
    session_id          uuid          NOT NULL REFERENCES sessions (id),
    client_id           uuid          NOT NULL,
    status              varchar(20)   NOT NULL DEFAULT 'ACTIVE'
                        CONSTRAINT bookings_status CHECK (status IN ('ACTIVE', 'CANCELLED_BY_CLIENT', 'CANCELLED_BY_GYM')),
    booked_at           timestamptz   NOT NULL DEFAULT now(),
    booked_by_type      varchar(10)   NOT NULL CONSTRAINT bookings_booked_by CHECK (booked_by_type IN ('CLIENT', 'STAFF')),
    booked_by_staff_id  uuid,
    ended_at            timestamptz,
    ended_by_type       varchar(10)   CONSTRAINT bookings_ended_by CHECK (ended_by_type IN ('CLIENT', 'STAFF', 'SYSTEM')),
    ended_by_staff_id   uuid,
    CONSTRAINT bookings_staff_booker CHECK ((booked_by_type = 'STAFF') = (booked_by_staff_id IS NOT NULL)),
    CONSTRAINT bookings_ended CHECK ((status = 'ACTIVE') = (ended_at IS NULL))
);

-- One active place per client per session; booking again after a cancellation is allowed (014 US3-2).
CREATE UNIQUE INDEX bookings_one_active ON bookings (session_id, client_id) WHERE status = 'ACTIVE';
CREATE INDEX bookings_by_client ON bookings (tenant_id, client_id, booked_at);
CREATE INDEX bookings_by_session ON bookings (session_id);

ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bookings
    USING (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON bookings TO scheduling_app;
