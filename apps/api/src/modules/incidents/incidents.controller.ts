import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  ParseUUIDPipe,
  Body,
  Query,
  Req,
  UseGuards,
  Res,
  Headers,
  HttpCode,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { IncidentsService } from './incidents.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import {
  RoleCode,
  IncidentStatus,
  IncidentSeverity,
  CreateIncidentSchema,
  IncidentReportContextQuerySchema,
  CreateIncidentUploadIntentSchema,
  AcknowledgeIncidentSchema,
  ResolveIncidentSchema,
  ReopenIncidentSchema,
} from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller('incidents')
@UseGuards(SessionGuard, RolesGuard)
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Get()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER, RoleCode.VIEWER)
  async list(
    @Req() req: FleetOpsRequest,
    @Query('status') status?: string,
    @Query('severity') severity?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    const filters = z.object({
      status: z.nativeEnum(IncidentStatus).optional(),
      severity: z.nativeEnum(IncidentSeverity).optional(),
      page: z.coerce.number().int().min(1).max(100000).optional(),
      limit: z.coerce.number().int().min(1).max(50).optional(),
    }).parse({ status, severity, page, limit });
    const result = await this.incidentsService.list(req.membership!, filters);
    return result;
  }

  @Get('report-context')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER)
  async reportContext(@Req() req: FleetOpsRequest, @Query() query: Record<string, unknown>) {
    const subject = IncidentReportContextQuerySchema.parse(query);
    return { data: await this.incidentsService.getReportContext(req.membership!, subject) };
  }

  @Get(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER, RoleCode.VIEWER)
  async getById(@Req() req: FleetOpsRequest, @Param('id') id: string) {
    const result = await this.incidentsService.getById(req.membership!, z.string().uuid().parse(id));
    return { data: result };
  }

  @Post()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER)
  async create(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateIncidentSchema.parse(body);
    const result = await this.incidentsService.create(req.membership!, validated);
    return { data: result };
  }

  @Post('uploads')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER)
  async createUploadIntent(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateIncidentUploadIntentSchema.parse(body);
    return { data: await this.incidentsService.createUploadIntent(req.membership!, validated) };
  }

  @Put('uploads/:id/content')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER)
  @HttpCode(200)
  async uploadContent(
    @Req() req: FleetOpsRequest & Request,
    @Param('id', ParseUUIDPipe) uploadId: string,
    @Headers('content-type') contentType?: string
  ) {
    return { data: await this.incidentsService.uploadContent(req.membership!, uploadId, req.body as Buffer, contentType) };
  }

  @Post('uploads/:id/confirm')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER)
  @HttpCode(200)
  async confirmUpload(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) uploadId: string) {
    return { data: await this.incidentsService.confirmUpload(req.membership!, uploadId) };
  }

  @Get('attachments/:id/content')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.DRIVER)
  async downloadAttachment(
    @Req() req: FleetOpsRequest,
    @Param('id', ParseUUIDPipe) uploadId: string,
    @Res() res: Response
  ) {
    const file = await this.incidentsService.downloadAttachment(req.membership!, uploadId);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (typeof file.body?.pipe === 'function') file.body.pipe(res);
    else res.send(Buffer.from(file.body));
  }

  @Post(':id/acknowledge')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async acknowledge(
    @Req() req: FleetOpsRequest,
    @Param('id') id: string,
    @Body() body: any
  ) {
    const validated = AcknowledgeIncidentSchema.parse(body);
    const result = await this.incidentsService.acknowledge(req.membership!, z.string().uuid().parse(id), validated);
    return { data: result };
  }

  @Post(':id/resolve')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async resolve(
    @Req() req: FleetOpsRequest,
    @Param('id') id: string,
    @Body() body: any
  ) {
    const validated = ResolveIncidentSchema.parse(body);
    const result = await this.incidentsService.resolve(req.membership!, z.string().uuid().parse(id), validated);
    return { data: result };
  }

  @Post(':id/reopen')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async reopen(
    @Req() req: FleetOpsRequest,
    @Param('id') id: string,
    @Body() body: any
  ) {
    const validated = ReopenIncidentSchema.parse(body);
    const result = await this.incidentsService.reopen(req.membership!, z.string().uuid().parse(id), validated);
    return { data: result };
  }
}

