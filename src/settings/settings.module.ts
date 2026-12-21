import { Module } from '@nestjs/common';
import { PermissionGuard } from '../common/guards/permission.guard';
import { SessionGuard } from '../common/guards/session.guard';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({ controllers: [SettingsController], providers: [SettingsService, SessionGuard, PermissionGuard] })
export class SettingsModule {}
