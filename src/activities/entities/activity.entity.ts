import { Column, Entity, PrimaryColumn } from 'typeorm';

/** `activities` (migration 002): what a gym offers. Archived, never deleted. */
@Entity('activities')
export class Activity {
  @PrimaryColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('varchar', { length: 80 }) name!: string;
  @Column('varchar', { length: 80 }) nameKey!: string;
  @Column('varchar', { length: 1000, nullable: true }) description!: string | null;
  @Column('varchar', { length: 10 }) kind!: 'FREE' | 'INCLUDED';
  @Column('varchar', { length: 10 }) status!: 'ACTIVE' | 'ARCHIVED';
  @Column('int') version!: number;
  @Column('timestamptz') createdAt!: Date;
  @Column('timestamptz') updatedAt!: Date;
}
