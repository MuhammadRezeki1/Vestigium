import { Controller, Get, Header, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { RoleCode } from '@fleetops/contracts';
import { SessionGuard } from '../../common/session.guard.js';
import { Roles, RolesGuard } from '../../common/roles.guard.js';
import { FleetOpsRequest } from '../../common/types.js';
import { WahaConnectionService } from './waha-connection.service.js';

@Controller('whatsapp/connection')
@UseGuards(SessionGuard, RolesGuard)
@Roles(RoleCode.ADMIN)
export class WahaConnectionController {
  constructor(private readonly connection: WahaConnectionService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async status(@Req() req: FleetOpsRequest) {
    return { data: await this.connection.status(req.membership!) };
  }

  @Post('connect')
  @HttpCode(200)
  async connect(@Req() req: FleetOpsRequest) {
    return { data: await this.connection.connect(req.membership!) };
  }

  @Get('qr')
  @Header('Cache-Control', 'private, no-store')
  async qr(@Req() req: FleetOpsRequest) {
    return { data: await this.connection.qr(req.membership!) };
  }
}
