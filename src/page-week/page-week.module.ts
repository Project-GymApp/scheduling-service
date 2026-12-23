import { Module } from '@nestjs/common';
import { GymSessionGuard } from '../common/guards/gym-session.guard';
import { PublicReadLimitGuard } from '../common/guards/public-read-limit.guard';
import { PageWeekController } from './page-week.controller';
import { PageWeekService } from './page-week.service';
import { PublicWeekController } from './public-week.controller';

@Module({
  controllers: [PageWeekController, PublicWeekController],
  providers: [PageWeekService, GymSessionGuard, PublicReadLimitGuard],
})
export class PageWeekModule {}
