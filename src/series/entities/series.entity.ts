import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * `series` (migration 003): a repeat rule and what every session it writes
 * shares. Dates are calendar dates (`YYYY-MM-DD`), times wall-clock (`HH:MM:SS`)
 * in `timezone`.
 */
@Entity('series')
export class Series {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('uuid') activityId!: string;
  @Column('uuid') branchId!: string;
  @Column('varchar', { length: 16 }) ruleKind!: 'WEEKLY' | 'MONTHLY_DAY' | 'MONTHLY_WEEKDAY';
  @Column('smallint') interval!: number;
  @Column('smallint', { array: true, nullable: true }) weekdays!: number[] | null;
  @Column('smallint', { nullable: true }) monthDay!: number | null;
  @Column('smallint', { nullable: true }) monthOrdinal!: number | null;
  @Column('smallint', { nullable: true }) monthWeekday!: number | null;
  @Column('time') startTime!: string;
  @Column('time') endTime!: string;
  @Column('uuid') leaderStaffId!: string;
  @Column('boolean') leaderInactive!: boolean;
  @Column('int') capacity!: number;
  @Column('date') firstDate!: string;
  @Column('date', { nullable: true }) lastDate!: string | null;
  @Column('varchar', { length: 64 }) timezone!: string;
  @Column('date') generatedThrough!: string;
  @Column('varchar', { length: 10 }) status!: 'ACTIVE' | 'ENDED';
  @Column('uuid', { nullable: true }) previousSeriesId!: string | null;
  @Column('int') version!: number;
  @Column('timestamptz') createdAt!: Date;
  @Column('timestamptz') updatedAt!: Date;
}
