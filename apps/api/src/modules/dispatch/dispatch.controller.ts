import {
  Controller,
  Post,
  Param,
  Body,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { DispatchService } from './dispatch.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { IdempotencyInterceptor } from '../../common/idempotency.interceptor.js';
import {
  RoleCode,
  CreateAssignmentSchema,
  RejectAssignmentSchema,
  CancelAssignmentSchema,
} from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class DispatchController {
  constructor(private readonly dispatchService: DispatchService) {}

  @Post('jobs/:id/assignments')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @UseInterceptors(IdempotencyInterceptor)
  async assign(
    @Req() req: FleetOpsRequest,
    @Param('id') jobId: string,
    @Body() body: any
  ) {
    const validated = CreateAssignmentSchema.parse(body);
    const result = await this.dispatchService.assign(req.membership!, jobId, validated);
    return { data: result };
  }

  @Post('assignments/:id/cancel')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async cancel(
    @Req() req: FleetOpsRequest,
    @Param('id') assignmentId: string,
    @Body() body: any
  ) {
    const validated = CancelAssignmentSchema.parse(body);
    const result = await this.dispatchService.cancel(req.membership!, assignmentId, validated);
    return { data: result };
  }

  @Post('assignments/:id/accept')
  @Roles(RoleCode.DRIVER)
  async accept(@Req() req: FleetOpsRequest, @Param('id') assignmentId: string) {
    const result = await this.dispatchService.accept(req.membership!, assignmentId);
    return { data: result };
  }

  @Post('assignments/:id/reject')
  @Roles(RoleCode.DRIVER)
  async reject(
    @Req() req: FleetOpsRequest,
    @Param('id') assignmentId: string,
    @Body() body: any
  ) {
    const validated = RejectAssignmentSchema.parse(body);
    const result = await this.dispatchService.reject(req.membership!, assignmentId, validated);
    return { data: result };
  }

  @Post('assignments/:id/start-trip')
  @Roles(RoleCode.DRIVER)
  async startTrip(@Req() req: FleetOpsRequest, @Param('id') assignmentId: string) {
    const result = await this.dispatchService.startTrip(req.membership!, assignmentId);
    return { data: result };
  }
}

