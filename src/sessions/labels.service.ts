import { Injectable } from '@nestjs/common';
import { OrganizationClient } from '../clients/organization.client';
import { PeopleClient } from '../clients/people.client';
import type { Labels } from './interfaces/labels.interface';

/**
 * Branch names (C23) and people's names (C3) for one list, fetched together
 * outside any transaction. Either peer failing leaves its names null; the
 * list is served all the same (R-1008, FR-282). Never throws.
 */
@Injectable()
export class LabelsService {
  constructor(
    private readonly people: PeopleClient,
    private readonly organization: OrganizationClient,
  ) {}

  async for(tenantId: string, ids: { branchIds?: boolean; staffIds?: string[]; clientIds?: string[] }): Promise<Labels> {
    const wantPeople = (ids.staffIds?.length ?? 0) + (ids.clientIds?.length ?? 0) > 0;
    const [branches, names] = await Promise.all([
      ids.branchIds ? this.organization.branchNames(tenantId) : Promise.resolve(new Map<string, string>()),
      wantPeople ? this.people.names(tenantId, { staffIds: ids.staffIds, clientIds: ids.clientIds }) : Promise.resolve({ clients: new Map(), staff: new Map() }),
    ]);
    return {
      branch: (id) => branches.get(id) ?? null,
      staff: (id) => names.staff.get(id) ?? null,
      client: (id) => names.clients.get(id) ?? null,
    };
  }
}
