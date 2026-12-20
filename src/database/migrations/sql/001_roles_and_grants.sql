-- The restricted application role. RLS is unbypassable only when the role is
-- not the owner, not a superuser and holds no BYPASSRLS;
-- tests/integration/schema.spec.ts asserts all three.
--
-- No DELETE is granted on any table, ever (014 data-model): activities are
-- archived, series ended, sessions and bookings cancelled. Constitution VII is
-- a grant here, not a convention.
--
-- Cross-gym reads (the series scheduler, research R-1018) are not a role: a
-- transaction sets virtue.platform = 'on', which only the SELECT policy on
-- `series` admits.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scheduling_app') THEN
        EXECUTE format('CREATE ROLE scheduling_app LOGIN PASSWORD %L', current_setting('virtue.app_password'));
    ELSE
        EXECUTE format('ALTER ROLE scheduling_app LOGIN PASSWORD %L', current_setting('virtue.app_password'));
    END IF;
END
$$;

ALTER ROLE scheduling_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

DO $$
BEGIN
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO scheduling_app', current_database());
END
$$;

GRANT USAGE ON SCHEMA public TO scheduling_app;
