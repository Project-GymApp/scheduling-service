import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { CreateSeriesDto } from './dto/create-series.dto';
import { ListSeriesDto } from './dto/list-series.dto';
import { SeriesService } from './series.service';

@Controller('api/v1/series')
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  @Get()
  @RequiresPermission('sessions.read', 'sessions.read.own', 'sessions.write')
  list(@Query() q: ListSeriesDto, @Req() req: AuthenticatedRequest) {
    return this.series.list(req.auth, q);
  }

  @Get(':id')
  @RequiresPermission('sessions.read', 'sessions.read.own', 'sessions.write')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const series = await this.series.get(req.auth, id);
    res.setHeader('ETag', etag(series.version));
    return series;
  }

  @Post()
  @RequiresPermission('sessions.write')
  async create(@Body() dto: CreateSeriesDto, @Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    const answer = await this.series.create(req.auth, dto);
    res.setHeader('ETag', etag(answer.series.version));
    return answer;
  }
}
