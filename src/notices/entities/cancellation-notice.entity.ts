import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('cancellation_notices')
export class CancellationNotice {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('uuid') bookingId!: string;
  @Column('varchar', { length: 12 }) status!: 'PENDING' | 'SENT' | 'NO_ADDRESS' | 'ABANDONED';
  @Column('smallint') attempts!: number;
  @Column('timestamptz') nextAttemptAt!: Date;
  @Column('timestamptz') createdAt!: Date;
  @Column('timestamptz') updatedAt!: Date;
}
