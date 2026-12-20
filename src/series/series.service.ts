import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EntityManager } from 'typeorm';
import { decodeCursor, encodeCursor } from '../common/concurrency';
import { ApiError } from '../common/errors/api-error';
import type { Session as StaffSession } from '../common/interfaces/session.interface';
import type { AppConfig } from '../config/app-config';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { OutboxService } from '../messaging/outbox.service';
import type { Warning } from '../sessions/interfaces/warning.interface';
import { localDateOf } from '../sessions/local-time';
import { leaderOverlaps } from '../sessions/overlaps';
import { activeActivity } from '../sessions/sessions.service';
import { visibilityOf, visibleOnly } from '../sessions/visibility';
import { WriteChecksService } from '../sessions/write-checks.service';
import type { CreateSeriesDto } from './dto/create-series.dto';
import type { ListSeriesDto } from './dto/list-series.dto';
import { Series } from './entities/series.entity';
import { generate } from './generate';
import type { SeriesView } from './interfaces/series-view.interface';
import { addDays } from './recurrence';
import { ruleColumns, ruleFrom, ruleOf } from './rules';

/** Repeat rules that write their sessions ahead (FR-005, R-1002). */
@Injectable()
export class SeriesService {
  constructor(
    private readonly checks: WriteChecksService,
    private readonly outbox: OutboxService,
    private readonly transaction: TenantTransaction,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async list(auth: StaffSession, q: ListSeriesDto): Promise<{ items: SeriesView[]; nextCursor: string | null }> {
    const limit = q.limit ?? 50;
    const after = decodeCursor(q.cursor);
    return this.transaction.run(auth.tenantId, async (em) => {
      const query = visibleOnly(em.createQueryBuilder(Series, 's'), 's', visibilityOf(auth));
      if (q.activityId) query.andWhere('s.activityId = :activityId', { activityId: q.activityId });
      if (q.branchId) query.andWhere('s.branchId = :branchId', { branchId: q.branchId });
      if (q.status) query.andWhere('s.status = :status', { status: q.status });
      if (after) query.andWhere('(s.firstDate, s.id) > (CAST(:afterKey AS date), CAST(:afterId AS uuid))', { afterKey: after[0], afterId: after[1] });
      const rows = await query.orderBy('s.firstDate').addOrderBy('s.id').limit(limit + 1).getMany();
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return { items: page.map(view), nextCursor: rows.length > limit && last ? encodeCursor(last.firstDate, last.id) : null };
    });
  }

  async get(auth: StaffSession, seriesId: string): Promise<SeriesView> {
    return this.transaction.run(auth.tenantId, async (em) => view(await findVisible(em, auth, seriesId)));
  }

  async create(auth: StaffSession, dto: CreateSeriesDto): Promise<{ series: SeriesView; generated: number; warnings: Warning[] }> {
    const rule = ruleOf(dto.rule);
    if (dto.endTime <= dto.startTime) throw ApiError.unprocessable('end-before-start', 'The session ends before it starts');
    if (dto.lastDate && dto.lastDate < dto.firstDate) throw ApiError.badRequest(['lastDate']);
    const { timezone } = await this.checks.check(auth, { branchId: dto.branchId, leaderStaffId: dto.leaderStaffId });
    const today = localDateOf(new Date(), timezone);
    const id = randomUUID();
    return this.transaction.run(auth.tenantId, async (em) => {
      await activeActivity(em, dto.activityId);
      await em.insert(Series, {
        id,
        tenantId: auth.tenantId,
        activityId: dto.activityId,
        branchId: dto.branchId,
        ...ruleColumns(rule),
        startTime: dto.startTime,
        endTime: dto.endTime,
        leaderStaffId: dto.leaderStaffId,
        capacity: dto.capacity,
        firstDate: dto.firstDate,
        lastDate: dto.lastDate ?? null,
        timezone,
        generatedThrough: addDays(dto.firstDate, -1),
        previousSeriesId: null,
      });
      const row = await em.findOneByOrFail(Series, { id });
      const ids = await generate(em, row, dto.firstDate > today ? dto.firstDate : today, this.windowEnd(today));
      await this.outbox.announce(em, {
        tenantId: auth.tenantId,
        eventType: 'scheduling.series.created',
        actor: { type: 'STAFF', staffId: auth.staffId },
        payload: { seriesId: id, activityId: dto.activityId, branchId: dto.branchId, firstDate: dto.firstDate, lastDate: dto.lastDate ?? null },
      });
      return { series: view(await em.findOneByOrFail(Series, { id })), generated: ids.length, warnings: await leaderOverlaps(em, ids) };
    });
  }

  /** The last date sessions are written for: today plus the session window (R-1002). */
  windowEnd(today: string): string {
    return addDays(today, this.config.get('SESSION_WINDOW_DAYS', { infer: true }));
  }
}

export async function findVisible(em: EntityManager, auth: StaffSession, seriesId: string, lock = false): Promise<Series> {
  const query = visibleOnly(em.createQueryBuilder(Series, 's'), 's', visibilityOf(auth)).andWhere('s.id = :seriesId', { seriesId });
  if (lock) query.setLock('pessimistic_write');
  const row = await query.getOne();
  if (!row) throw ApiError.notFound();
  return row;
}

export function view(s: Series): SeriesView {
  return {
    seriesId: s.id,
    activityId: s.activityId,
    branchId: s.branchId,
    rule: ruleFrom(s),
    startTime: s.startTime.slice(0, 5),
    endTime: s.endTime.slice(0, 5),
    leaderStaffId: s.leaderStaffId,
    capacity: s.capacity,
    firstDate: s.firstDate,
    lastDate: s.lastDate,
    timezone: s.timezone,
    generatedThrough: s.generatedThrough,
    status: s.status,
    previousSeriesId: s.previousSeriesId,
    version: s.version,
  };
}
