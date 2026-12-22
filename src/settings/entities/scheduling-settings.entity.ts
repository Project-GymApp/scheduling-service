import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('scheduling_settings')
export class SchedulingSettings {
  @PrimaryColumn('uuid') tenantId!: string;
  @Column('smallint') bookingHorizonDays!: number;
  @Column('int') version!: number;
  @Column('timestamptz') updatedAt!: Date;
}
