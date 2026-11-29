import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  ParseUUIDPipe,
  Query,
  Body,
  Headers,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { JobsService } from './jobs.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { IdempotencyInterceptor } from '../../common/idempotency.interceptor.js';
import { RoleCode, CreateJobSchema, UpdateJobSchema, JobStopInputSchema, UpdateJobStopSchema } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller('jobs')
@UseGuards(SessionGuard, RolesGuard)
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Get()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER, RoleCode.VIEWER)
  async list(
    @Req() req: FleetOpsRequest,
    @Query('search') search?: string,
    @Query('date') date?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('status') status?: string,
    @Query('assignmentStatus') assignmentStatus?: string,
    @Query('vehicleId') vehicleId?: string,
    @Query('progress') progress?: string,
    @Query('sort') sort?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string
  ) {
    return this.jobsService.list(req.membership!, {
      search,
      date,
      dateFrom,
      dateTo,
      status,
      assignmentStatus,
      vehicleId,
      progress,
      sort,
      cursor,
      limit,
    });
  }

  @Post()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @UseInterceptors(IdempotencyInterceptor)
  async create(@Req() req: FleetOpsRequest, @Body() body: any) {
    // Sanitize input
    const sanitized = {
      ...body,
      referenceNo: body.referenceNo?.trim() || `JOB-${Date.now().toString(36).toUpperCase()}`,
      customerId: body.customerId && body.customerId.trim() !== '' ? body.customerId : null,
      plannedDate: body.plannedDate || new Date().toISOString().slice(0, 10),
    };

    const validated = CreateJobSchema.parse(sanitized);
    const result = await this.jobsService.create(req.membership!, validated);
    return { data: result };
  }

  @Get(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER, RoleCode.VIEWER)
  async getById(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) id: string) {
    const result = await this.jobsService.getById(req.membership!, id);
    return { data: result };
  }

  @Patch(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async update(
    @Req() req: FleetOpsRequest,
    @Param('id') id: string,
    @Body() body: any,
    @Headers('if-match') ifMatchHeader?: string
  ) {
    const validated = UpdateJobSchema.parse(body);
    const ifMatchVersion = ifMatchHeader ? parseInt(ifMatchHeader, 10) : undefined;
    const result = await this.jobsService.update(
      req.membership!,
      id,
      validated,
      ifMatchVersion
    );
    return { data: result };
  }

  @Post(':id/stops')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async addStop(
    @Req() req: FleetOpsRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any
  ) {
    const validated = JobStopInputSchema.parse(body);
    const result = await this.jobsService.addStop(req.membership!, id, validated);
    return { data: result };
  }

  @Patch(':id/stops/:stopId')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async updateStop(@Req() req: FleetOpsRequest,
    @Param('id', ParseUUIDPipe) id: string, @Param('stopId', ParseUUIDPipe) stopId: string, @Body() body: unknown) {
    const result = await this.jobsService.updateStop(req.membership!, id, stopId, UpdateJobStopSchema.parse(body));
    return { data: result };
  }

  @Delete(':id/stops/:stopId')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async deleteStop(@Req() req: FleetOpsRequest,
    @Param('id', ParseUUIDPipe) id: string, @Param('stopId', ParseUUIDPipe) stopId: string) {
    return { data: await this.jobsService.deleteStop(req.membership!, id, stopId) };
  }

  @Post(':id/schedule')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async schedule(@Req() req: FleetOpsRequest, @Param('id') id: string) {
    const result = await this.jobsService.schedule(req.membership!, id);
    return { data: result };
  }
}

