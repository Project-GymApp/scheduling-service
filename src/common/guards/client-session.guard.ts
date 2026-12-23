import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { isUUID } from 'class-validator';
import { setContextTenant } from '../../observability/correlation';
import { Keys } from '../../security/keys.service';
import { ApiError } from '../errors/api-error';
import type { ClientSession } from '../interfaces/client-session.interface';
import { verifySession } from '../verify-session';

@Injectable()
export class ClientSessionGuard implements CanActivate {
  constructor(private readonly keys: Keys) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { client?: ClientSession }>();
    const { tenantId, payload } = await verifySession(this.keys, req);
    const { client, staff, perms } = payload;
    if (staff !== undefined || perms !== undefined) throw ApiError.unauthorized();
    if (typeof client !== 'string' || !isUUID(client, 'loose')) throw ApiError.unauthorized();

    req.client = { tenantId, clientId: client.toLowerCase() };
    setContextTenant(req.client.tenantId);
    return true;
  }
}
