import {
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { MapService } from './map.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller('map')
@UseGuards(SessionGuard, RolesGuard)
export class MapController {
  constructor(private readonly mapService: MapService) {}

  @Get('stops')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async getStops(@Req() req: FleetOpsRequest) {
    return { data: await this.mapService.getStops(req.membership!) };
  }

  @Get('vehicles')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async getVehicles(
    @Req() req: FleetOpsRequest,
    @Query('status') status?: string
  ) {
    const result = await this.mapService.getVehicles(req.membership!, status);
    return { data: result.data, meta: { serverNow: result.serverNow, staleThresholdSeconds: result.staleThresholdSeconds } };
  }
}

