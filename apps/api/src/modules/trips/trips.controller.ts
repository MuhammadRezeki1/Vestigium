import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { TripsService } from './trips.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode, EndTripSchema } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller('trips')
@UseGuards(SessionGuard, RolesGuard)
export class TripsController {
  constructor(private readonly tripsService: TripsService) {}

  @Get('current')
  @Roles(RoleCode.DRIVER)
  async current(@Req() req: FleetOpsRequest) {
    return { data: await this.tripsService.getCurrentDriverTrip(req.membership!) };
  }

  @Post(':id/end')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER)
  async endTrip(
    @Req() req: FleetOpsRequest,
    @Param('id') tripId: string,
    @Body() body: any
  ) {
    const validated = EndTripSchema.parse(body);
    const result = await this.tripsService.endTrip(req.membership!, tripId, validated);
    return { data: result };
  }

  @Get(':id/track')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER, RoleCode.VIEWER)
  async getTrack(
    @Req() req: FleetOpsRequest,
    @Param('id') tripId: string,
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    const result = await this.tripsService.getTrack(req.membership!, tripId, { from, to });
    return { data: result };
  }
}

