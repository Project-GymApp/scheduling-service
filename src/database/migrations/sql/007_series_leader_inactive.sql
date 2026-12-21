-- The leader of the series was deactivated (Q7): sessions the scheduler writes later need a new leader too.
ALTER TABLE series ADD COLUMN leader_inactive boolean NOT NULL DEFAULT false;
