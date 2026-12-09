import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Body,
  Query,
  Req,
  Res,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { Response } from 'express';
import { ReportsService } from './reports.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import {
  RoleCode,
  CreateReportScheduleSchema,
  UpdateReportScheduleSchema,
  RecordConsentSchema,
  RunReportTestSchema,
} from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('report-schedules')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async listSchedules(@Req() req: FleetOpsRequest) {
    const result = await this.reportsService.listSchedules(req.membership!);
    return result;
  }

  @Post('report-schedules')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async createSchedule(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateReportScheduleSchema.parse(body);
    const result = await this.reportsService.createSchedule(req.membership!, validated);
    return { data: result };
  }

  @Patch('report-schedules/:id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async updateSchedule(
    @Req() req: FleetOpsRequest,
    @Param('id') scheduleId: string,
    @Body() body: any
  ) {
    const validated = UpdateReportScheduleSchema.parse(body);
    const result = await this.reportsService.updateSchedule(
      req.membership!,
      scheduleId,
      validated
    );
    return { data: result };
  }

  @Post('report-schedules/:id/test')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @HttpCode(200)
  async runTest(@Req() req: FleetOpsRequest, @Param('id') scheduleId: string, @Body() body: unknown) {
    const validated = RunReportTestSchema.parse(body);
    const result = await this.reportsService.runTest(req.membership!, scheduleId, validated.recipientMembershipId, validated.period);
    return { data: result };
  }

  @Get('report-runs')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async listRuns(
    @Req() req: FleetOpsRequest,
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    const result = await this.reportsService.listRuns(req.membership!, { from, to });
    return result;
  }

  @Post('report-runs/:id/reconcile')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @HttpCode(200)
  async reconcileRun(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) runId: string) {
    return { data: await this.reportsService.reconcileWahaRun(req.membership!, runId) };
  }

  @Get('report-runs/:id/pdf')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async getPdf(
    @Req() req: FleetOpsRequest,
    @Param('id') runId: string,
    @Query('format') format: string | undefined,
    @Res() res: Response
  ) {
    // Preview HTML eksplisit; default mengunduh PDF nyata dari storage privat.
    if (format === 'html') {
      const html = await this.reportsService.getPdfHtml(req.membership!, runId);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(html);
      return;
    }

    const file = await this.reportsService.getPdfBuffer(req.membership!, runId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(file.buffer.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`
    );
    res.send(file.buffer);
  }

  @Post('report-deliveries/:id/retry')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @HttpCode(200)
  async retryDelivery(@Req() req: FleetOpsRequest, @Param('id') deliveryId: string) {
    const result = await this.reportsService.retryDelivery(req.membership!, deliveryId);
    return { data: result };
  }

  @Post('report-recipients/:membershipId/consent')
  @Roles(RoleCode.ADMIN)
  async recordConsent(
    @Req() req: FleetOpsRequest,
    @Param('membershipId') targetMembershipId: string,
    @Body() body: any
  ) {
    const validated = RecordConsentSchema.parse(body);
    const result = await this.reportsService.recordConsent(
      req.membership!,
      targetMembershipId,
      validated
    );
    return { data: result };
  }

  @Post('report-recipients/:membershipId/opt-out')
  @Roles(RoleCode.ADMIN)
  async optOut(
    @Req() req: FleetOpsRequest,
    @Param('membershipId') targetMembershipId: string
  ) {
    const result = await this.reportsService.optOut(req.membership!, targetMembershipId);
    return { data: result };
  }
}

