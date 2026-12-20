import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { decodeCursor, encodeCursor, pgCode, pgConstraint } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import type { Session } from '../common/interfaces/session.interface';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OutboxService } from '../messaging/outbox.service';
import { Series } from '../series/entities/series.entity';
import { cancelSessions } from '../sessions/cancellation';
import { Session as ScheduledSession } from '../sessions/entities/session.entity';
import type { CreateActivityDto } from './dto/create-activity.dto';
import type { ListActivitiesDto } from './dto/list-activities.dto';
import type { UpdateActivityDto } from './dto/update-activity.dto';
import { Activity } from './entities/activity.entity';
import type { ActivityView } from './interfaces/activity-view.interface';

const nameTaken = () => ApiError.conflict('name-taken', 'This gym already has an activity with that name');
const nameKey = (name: string) => name.trim().toLowerCase();

/** What a gym offers (FR-001, FR-002). Archived, never deleted. */
@Injectable()
export class ActivitiesService {
  constructor(
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
  ) {}

  async list(session: Session, q: ListActivitiesDto): Promise<{ items: ActivityView[]; nextCursor: string | null }> {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    return this.transaction.run(session.tenantId, async (em) => {
      const query = em.createQueryBuilder(Activity, 'a');
      if (q.status) query.andWhere('a.status = :status', { status: q.status });
      if (q.kind) query.andWhere('a.kind = :kind', { kind: q.kind });
      if (q.q) query.andWhere("a.nameKey LIKE '%' || :q || '%'", { q: escapeLike(nameKey(q.q)) });
      if (after) query.andWhere('(a.nameKey, a.id) > (:afterKey, CAST(:afterId AS uuid))', { afterKey: after[0], afterId: after[1] });
      const rows = await query.orderBy('a.nameKey').addOrderBy('a.id').limit(limit + 1).getMany();
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return { items: page.map(view), nextCursor: rows.length > limit && last ? encodeCursor(last.nameKey, last.id) : null };
    });
  }

  /** C34's answer: what a plan needs to know of an activity. */
  async summary(tenantId: string, activityId: string): Promise<{ activityId: string; name: string; kind: Activity['kind']; status: Activity['status'] }> {
    const a = await this.transaction.run(tenantId, (em) => find(em, activityId));
    return { activityId: a.id, name: a.name, kind: a.kind, status: a.status };
  }

  async get(session: Session, activityId: string): Promise<ActivityView> {
    return this.transaction.run(session.tenantId, async (em) => view(await find(em, activityId)));
  }

  async create(session: Session, dto: CreateActivityDto): Promise<ActivityView> {
    const id = randomUUID();
    try {
      return await this.transaction.run(session.tenantId, async (em) => {
        await em.insert(Activity, {
          id,
          tenantId: session.tenantId,
          name: dto.name,
          nameKey: nameKey(dto.name),
          description: dto.description ?? null,
          kind: dto.kind,
        });
        await this.outbox.announce(em, {
          tenantId: session.tenantId,
          eventType: 'scheduling.activity.created',
          actor: { type: 'STAFF', staffId: session.staffId },
          payload: { activityId: id, name: dto.name, kind: dto.kind },
        });
        return view(await find(em, id));
      });
    } catch (err) {
      if (pgCode(err) === '23505' && pgConstraint(err) === 'activities_name_unique') throw nameTaken();
      throw err;
    }
  }

  async update(session: Session, activityId: string, version: number, dto: UpdateActivityDto): Promise<ActivityView> {
    try {
      return await this.transaction.run(session.tenantId, async (em) => {
        const row = await find(em, activityId, true);
        if (row.version !== version) throw ApiError.preconditionFailed();
        const set: QueryDeepPartialEntity<Activity> = {};
        const changed: string[] = [];
        if (dto.name !== undefined && dto.name !== row.name) {
          Object.assign(set, { name: dto.name, nameKey: nameKey(dto.name) });
          changed.push('name');
        }
        if (dto.description !== undefined && (dto.description ?? null) !== row.description) {
          set.description = dto.description ?? null;
          changed.push('description');
        }
        if (dto.kind !== undefined && dto.kind !== row.kind) {
          set.kind = dto.kind;
          changed.push('kind');
        }
        if (!changed.length) return view(row);
        await em.update(Activity, { id: activityId }, { ...set, version: () => 'version + 1', updatedAt: () => 'now()' });
        await this.outbox.announce(em, {
          tenantId: session.tenantId,
          eventType: 'scheduling.activity.updated',
          actor: { type: 'STAFF', staffId: session.staffId },
          payload: { activityId, changedFields: changed },
        });
        return view(await find(em, activityId));
      });
    } catch (err) {
      if (pgCode(err) === '23505' && pgConstraint(err) === 'activities_name_unique') throw nameTaken();
      throw err;
    }
  }

  /**
   * Archive: no new scheduling; its active series end today in their own
   * timezone and every future session is cancelled as FR-013 (FR-002).
   * Reactivate brings back only the activity. Already in that state is an
   * answer, not a change.
   */
  async setStatus(session: Session, activityId: string, version: number, status: 'ACTIVE' | 'ARCHIVED'): Promise<ActivityView & { cancelledSessions: number }> {
    return this.transaction.run(session.tenantId, async (em) => {
      const row = await find(em, activityId, true);
      if (row.status === status) return { ...view(row), cancelledSessions: 0 };
      if (row.version !== version) throw ApiError.preconditionFailed();
      let cancelled: string[] = [];
      await em.update(Activity, { id: activityId }, { status, version: () => 'version + 1', updatedAt: () => 'now()' });
      const actor = { type: 'STAFF', staffId: session.staffId } as const;
      if (status === 'ARCHIVED') {
        await em
          .createQueryBuilder()
          .update(Series)
          .set({
            status: 'ENDED',
            lastDate: () => "LEAST(COALESCE(last_date, (now() AT TIME ZONE timezone)::date), (now() AT TIME ZONE timezone)::date)",
            version: () => 'version + 1',
            updatedAt: () => 'now()',
          })
          .where("activity_id = :activityId AND status = 'ACTIVE'", { activityId })
          .execute();
        const future = await em
          .createQueryBuilder(ScheduledSession, 's')
          .select('s.id', 'id')
          .where("s.activityId = :activityId AND s.status = 'SCHEDULED' AND s.startsAt > now()", { activityId })
          .getRawMany<{ id: string }>();
        cancelled = await cancelSessions(em, this.outbox, session.tenantId, future.map((f) => f.id), actor);
      }
      await this.outbox.announce(em, {
        tenantId: session.tenantId,
        eventType: status === 'ARCHIVED' ? 'scheduling.activity.archived' : 'scheduling.activity.reactivated',
        actor,
        payload: { activityId, name: row.name, kind: row.kind },
      });
      return { ...view(await find(em, activityId)), cancelledSessions: cancelled.length };
    });
  }
}

export async function find(em: EntityManager, activityId: string, lock = false): Promise<Activity> {
  const row = await em.findOne(Activity, { where: { id: activityId }, lock: lock ? { mode: 'pessimistic_write' } : undefined });
  if (!row) throw ApiError.notFound();
  return row;
}

export function view(a: Activity): ActivityView {
  return {
    activityId: a.id,
    name: a.name,
    description: a.description,
    kind: a.kind,
    status: a.status,
    version: a.version,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
