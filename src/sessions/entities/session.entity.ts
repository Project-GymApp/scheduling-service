import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * `sessions` (migration 003): one occurrence. The wall-clock fields are the
 * truth; `startsAt`/`endsAt` are derived from them at write (research R-1004).
 */
@Entity('sessions')
export class Session {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('uuid') activityId!: string;
  @Column('uuid') branchId!: string;
  @Column('uuid', { nullable: true }) seriesId!: string | null;
  /** The date its series wrote it for; unlike `localDate`, it stays when the session is moved. */
  @Column('date', { nullable: true }) seriesDate!: string | null;
  @Column('date') localDate!: string;
  @Column('time') startTime!: string;
  @Column('time') endTime!: string;
  @Column('timestamptz') startsAt!: Date;
  @Column('timestamptz') endsAt!: Date;
  @Column('uuid') leaderStaffId!: string;
  @Column('boolean') leaderInactive!: boolean;
  @Column('int') capacity!: number;
  @Column('int') bookedCount!: number;
  @Column('varchar', { length: 10 }) status!: 'SCHEDULED' | 'CANCELLED';
  @Column('boolean') detached!: boolean;
  @Column('timestamptz', { nullable: true }) cancelledAt!: Date | null;
  @Column('varchar', { length: 10, nullable: true }) cancelledByType!: 'STAFF' | 'SYSTEM' | null;
  @Column('uuid', { nullable: true }) cancelledByStaffId!: string | null;
  @Column('int') version!: number;
  @Column('timestamptz') createdAt!: Date;
  @Column('timestamptz') updatedAt!: Date;
}
