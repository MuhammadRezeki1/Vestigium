import {
  Controller,
  Post,
  Get,
  Put,
  Param,
  ParseUUIDPipe,
  Body,
  Req,
  Res,
  Headers,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { StopsService } from './stops.service.js';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import {
  RoleCode,
  CreateStopEventSchema,
  CreateProofIntentSchema,
} from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';

@Controller()
@UseGuards(SessionGuard, RolesGuard)
export class StopsController {
  constructor(private readonly stopsService: StopsService) {}

  @Post('stops/:id/events')
  @Roles(RoleCode.DRIVER)
  @HttpCode(200)
  async createEvent(
    @Req() req: FleetOpsRequest,
    @Param('id', ParseUUIDPipe) stopId: string,
    @Body() body: any
  ) {
    const validated = CreateStopEventSchema.parse(body);
    const result = await this.stopsService.createEvent(req.membership!, stopId, validated);
    return { data: result };
  }

  @Post('stops/:id/proof-uploads')
  @Roles(RoleCode.DRIVER, RoleCode.ADMIN, RoleCode.OPERATOR)
  async createStopProofIntent(
    @Req() req: FleetOpsRequest,
    @Param('id') stopId: string,
    @Body() body: any
  ) {
    const validated = CreateProofIntentSchema.parse(body);
    const result = await this.stopsService.createUploadIntentForStop(
      req.membership!,
      stopId,
      validated
    );
    return { data: result };
  }

  @Post('stop-events/:id/proof-files')
  @Roles(RoleCode.DRIVER, RoleCode.ADMIN, RoleCode.OPERATOR)
  async attachProof(
    @Req() req: FleetOpsRequest,
    @Param('id') stopEventId: string,
    @Body() body: any
  ) {
    const validated = CreateProofIntentSchema.parse(body);
    const result = await this.stopsService.createUploadIntent(
      req.membership!,
      stopEventId,
      validated
    );
    return { data: result };
  }

  @Put('proof-uploads/:id/content')
  @Roles(RoleCode.DRIVER, RoleCode.ADMIN, RoleCode.OPERATOR)
  @HttpCode(200)
  async uploadProofContent(
    @Req() req: FleetOpsRequest & Request,
    @Param('id') uploadId: string,
    @Headers('content-type') contentType?: string
  ) {
    const body = req.body as Buffer;
    const result = await this.stopsService.uploadContent(
      req.membership!,
      uploadId,
      body,
      contentType
    );
    return { data: result };
  }

  @Post('proof-uploads/:id/confirm')
  @Roles(RoleCode.DRIVER, RoleCode.ADMIN, RoleCode.OPERATOR)
  @HttpCode(200)
  async confirmProofUpload(@Req() req: FleetOpsRequest, @Param('id') uploadId: string) {
    const result = await this.stopsService.confirmUpload(req.membership!, uploadId);
    return { data: result };
  }

  @Get('proof-files/:id/download')
  @Roles(RoleCode.DRIVER, RoleCode.ADMIN, RoleCode.OPERATOR)
  async downloadProof(
    @Req() req: FleetOpsRequest,
    @Param('id') proofFileId: string,
    @Res() res: Response
  ) {
    const file = await this.stopsService.downloadProof(req.membership!, proofFileId);

    res.setHeader('Content-Type', file.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`);

    const body: any = file.body;
    if (typeof body.pipe === 'function') {
      body.pipe(res);
      return;
    }

    res.send(Buffer.from(body));
  }
}
