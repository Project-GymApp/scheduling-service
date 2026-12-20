import { Module } from '@nestjs/common';
import { PermissionGuard } from '../common/guards/permission.guard';
import { SessionGuard } from '../common/guards/session.guard';
import { SessionsModule } from '../sessions/sessions.module';
import { SeriesController } from './series.controller';
import { SeriesService } from './series.service';

@Module({ imports: [SessionsModule], controllers: [SeriesController], providers: [SeriesService, SessionGuard, PermissionGuard], exports: [SeriesService] })
export class SeriesModule {}
