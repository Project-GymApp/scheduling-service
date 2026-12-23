import { Injectable } from '@nestjs/common';
import { Activity } from '../activities/entities/activity.entity';
import { TenantTransaction } from '../database/tenant-transaction.service';
import { Session } from '../sessions/entities/session.entity';
import type { PageClass } from './interfaces/page-class.interface';

@Injectable()
export class PageWeekService {
  constructor(private readonly transaction: TenantTransaction) {}

  async list(tenantId: string, timezone: string, openBranchIds: string[]): Promise<{ items: PageClass[] }> {
    if (!openBranchIds.length) return { items: [] };
    const items = await this.transaction.run(tenantId, (em) =>
      em
        .createQueryBuilder(Session, 's')
        .innerJoin(Activity, 'a', 'a.id = s.activityId')
        .select('a.name', 'activityName')
        .addSelect('s.branchId', 'branchId')
        .addSelect("to_char(s.localDate, 'YYYY-MM-DD')", 'localDate')
        .addSelect("to_char(s.startTime, 'HH24:MI')", 'startTime')
        .addSelect("to_char(s.endTime, 'HH24:MI')", 'endTime')
        .distinct()
        .where("s.status = 'SCHEDULED' AND s.branchId IN (:...openBranchIds)", { openBranchIds })
        .andWhere('s.localDate >= (now() AT TIME ZONE :timezone)::date AND s.localDate < (now() AT TIME ZONE :timezone)::date + 7', { timezone })
        .orderBy('"localDate"')
        .addOrderBy('"startTime"')
        .addOrderBy('"endTime"')
        .addOrderBy('"activityName"')
        .addOrderBy('"branchId"')
        .getRawMany<PageClass>(),
    );
    return { items };
  }
}
