import { Module } from '@nestjs/common';
import { PermissionGuard } from '../common/guards/permission.guard';
import { SessionGuard } from '../common/guards/session.guard';
import { LabelsService } from './labels.service';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { WriteChecksService } from './write-checks.service';

@Module({
  controllers: [SessionsController],
  providers: [SessionsService, WriteChecksService, LabelsService, SessionGuard, PermissionGuard],
  exports: [SessionsService, WriteChecksService, LabelsService],
})
export class SessionsModule {}
