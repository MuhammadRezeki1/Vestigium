import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller('dashboard')
@UseGuards(SessionGuard, RolesGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async summary(
    @Req() req: FleetOpsRequest,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string
  ) {
    const result = await this.dashboardService.summary(req.membership!, { dateFrom, dateTo });
    return { data: result };
  }

  @Get('trend')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async trend(@Req() req: FleetOpsRequest) {
    return { data: await this.dashboardService.trend(req.membership!) };
  }
}
