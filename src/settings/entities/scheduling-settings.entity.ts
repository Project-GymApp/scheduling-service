import { Column, Entity, PrimaryColumn } from 'typeorm';

/** `scheduling_settings` (migration 005): one row per gym that changed the default. */
@Entity('scheduling_settings')
export class SchedulingSettings {
  @PrimaryColumn('uuid') tenantId!: string;
  @Column('smallint') bookingHorizonDays!: number;
  @Column('int') version!: number;
  @Column('timestamptz') updatedAt!: Date;
}
