-- What a gym offers (014 FR-001, FR-002). Never deleted: archived and reactivated.
-- PAID is not a kind (001 D6): it is deferred, so the database refuses it too.

CREATE TABLE activities (
    id           uuid          PRIMARY KEY,
    tenant_id    uuid          NOT NULL,
    name         varchar(80)   NOT NULL,
    name_key     varchar(80)   NOT NULL,
    description  varchar(1000),
    kind         varchar(10)   NOT NULL CONSTRAINT activities_kind CHECK (kind IN ('FREE', 'INCLUDED')),
    status       varchar(10)   NOT NULL DEFAULT 'ACTIVE' CONSTRAINT activities_status CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    version      int           NOT NULL DEFAULT 1,
    created_at   timestamptz   NOT NULL DEFAULT now(),
    updated_at   timestamptz   NOT NULL DEFAULT now(),
    CONSTRAINT activities_name_unique UNIQUE (tenant_id, name_key)
);

ALTER TABLE activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE activities FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON activities
    USING (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = nullif(current_setting('virtue.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE ON activities TO scheduling_app;
