import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The schema, as TypeORM migrations. Each wraps one SQL file
 * from `sql/`, run verbatim by the owner role: roles, grants and row-level
 * security policies cannot be expressed as entities. Forward only.
 *
 * TypeORM orders migrations by the 13-digit number ending each name.
 */
type MigrationClass = new () => MigrationInterface;

function sqlMigration(name: string, file: string, prepare?: (qr: QueryRunner) => Promise<unknown>): MigrationClass {
  return class implements MigrationInterface {
    readonly name = name;

    async up(qr: QueryRunner): Promise<void> {
      if (prepare) await prepare(qr);
      await qr.query(readFileSync(join(__dirname, 'sql', file), 'utf8'));
    }

    async down(): Promise<void> {
      throw new Error('migrations are forward only');
    }
  };
}

/**
 * `appPassword` is the application role's password. Migration 001 receives it
 * as a transaction-local setting, bound as a parameter - never spliced into SQL.
 */
export function migrations(appPassword: string): MigrationClass[] {
  return [
    sqlMigration('RolesAndGrants0000000000001', '001_roles_and_grants.sql', (qr) =>
      qr.query("SELECT set_config('virtue.app_password', $1, true)", [appPassword]),
    ),
    sqlMigration('Activities0000000000002', '002_activities.sql'),
    sqlMigration('SeriesSessions0000000000003', '003_series_sessions.sql'),
    sqlMigration('Bookings0000000000004', '004_bookings.sql'),
    sqlMigration('SettingsNotices0000000000005', '005_settings_notices.sql'),
    sqlMigration('Outbox0000000000006', '006_outbox.sql'),
    sqlMigration('SeriesLeaderInactive0000000000007', '007_series_leader_inactive.sql'),
    sqlMigration('SessionsSeriesDate0000000000008', '008_sessions_series_date.sql'),
  ];
}
