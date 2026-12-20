import { Module } from '@nestjs/common';
import { PermissionGuard } from '../common/guards/permission.guard';
import { SessionGuard } from '../common/guards/session.guard';
import { ActivitiesInternalController } from './activities-internal.controller';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';

@Module({ controllers: [ActivitiesController, ActivitiesInternalController], providers: [ActivitiesService, SessionGuard, PermissionGuard], exports: [ActivitiesService] })
export class ActivitiesModule {}
