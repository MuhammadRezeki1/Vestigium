import {
  Controller,
  Post,
  Param,
  Body,
  Req,
  Res,
  UseGuards,
  HttpCode,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';
import { GpsService } from './gps.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RedisService } from '../../common/redis.service.js';
import { RoleCode, GpsBatchSchema } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';
import { config } from '@fleetops/config';

@Controller('trips')
@UseGuards(SessionGuard, RolesGuard)
export class GpsController {
  constructor(
    private readonly gpsService: GpsService,
    private readonly redis: RedisService
  ) {}

  @Post(':id/gps-points')
  @Roles(RoleCode.DRIVER)
  @HttpCode(200)
  async ingestPoints(
    @Req() req: FleetOpsRequest,
    @Param('id') tripId: string,
    @Body() body: any,
    @Res({ passthrough: true }) res: Response
  ) {
    const limit = await this.redis.consumeRateLimit(
      `gps:${req.membership!.id}`,
      config.GPS_RATE_LIMIT_PER_MINUTE,
      60
    );

    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'GPS ingestion rate limit exceeded',
          details: { retryAfterSeconds: limit.retryAfterSeconds },
        },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    const validated = GpsBatchSchema.parse(body);
    const result = await this.gpsService.ingestBatch(req.membership!, tripId, validated);
    return { data: result };
  }
}

