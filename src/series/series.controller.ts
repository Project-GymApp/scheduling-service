import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { etag, ifMatch } from '../common/concurrency';
import { RequiresPermission } from '../common/decorators/requires-permission.decorator';
import type { AuthenticatedRequest } from '../common/interfaces/session.interface';
import { ChangeSeriesDto } from './dto/change-series.dto';
import { CreateSeriesDto } from './dto/create-series.dto';
import { EndSeriesDto } from './dto/end-series.dto';
import { ListSeriesDto } from './dto/list-series.dto';
import { SeriesService } from './series.service';

@Controller('api/v1/series')
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  @Get()
  @RequiresPermission('sessions.read', 'sessions.read.own')
  list(@Query() q: ListSeriesDto, @Req() req: AuthenticatedRequest) {
    return this.series.list(req.auth, q);
  }

  @Get(':id')
  @RequiresPermission('sessions.read', 'sessions.read.own')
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

  @Post(':id/change')
  @HttpCode(200)
  @RequiresPermission('sessions.write')
  async change(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeSeriesDto,
    @Headers('if-match') match: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const answer = await this.series.change(req.auth, id, ifMatch(match), dto);
    res.setHeader('ETag', etag(answer.series.version));
    return answer;
  }

  @Post(':id/end')
  @HttpCode(200)
  @RequiresPermission('sessions.write')
  async end(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EndSeriesDto,
    @Headers('if-match') match: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const series = await this.series.end(req.auth, id, ifMatch(match), dto);
    res.setHeader('ETag', etag(series.version));
    return series;
  }
}
