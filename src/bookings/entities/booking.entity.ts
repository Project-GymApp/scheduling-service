import { Column, Entity, PrimaryColumn } from 'typeorm';

/** `bookings` (migration 004): one client's place in one session, kept after it ends. */
@Entity('bookings')
export class Booking {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('uuid') sessionId!: string;
  @Column('uuid') clientId!: string;
  @Column('varchar', { length: 20 }) status!: 'ACTIVE' | 'CANCELLED_BY_CLIENT' | 'CANCELLED_BY_GYM';
  @Column('timestamptz') bookedAt!: Date;
  @Column('varchar', { length: 10 }) bookedByType!: 'CLIENT' | 'STAFF';
  @Column('uuid', { nullable: true }) bookedByStaffId!: string | null;
  @Column('timestamptz', { nullable: true }) endedAt!: Date | null;
  @Column('varchar', { length: 10, nullable: true }) endedByType!: 'CLIENT' | 'STAFF' | 'SYSTEM' | null;
  @Column('uuid', { nullable: true }) endedByStaffId!: string | null;
}
