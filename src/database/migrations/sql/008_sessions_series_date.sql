-- The date the series wrote the session for. It stays when the session is moved, so the series never
-- writes that date again, and a session can move onto a date that has its own.
ALTER TABLE sessions ADD COLUMN series_date date;
-- The owner is bound by row security too (FORCE); this rewrite is every gym's.
ALTER TABLE sessions NO FORCE ROW LEVEL SECURITY;
UPDATE sessions SET series_date = local_date WHERE series_id IS NOT NULL;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE sessions ADD CONSTRAINT sessions_series_date CHECK (series_id IS NULL OR series_date IS NOT NULL);
ALTER TABLE sessions DROP CONSTRAINT sessions_one_per_day;
ALTER TABLE sessions ADD CONSTRAINT sessions_one_per_day UNIQUE (series_id, series_date);
