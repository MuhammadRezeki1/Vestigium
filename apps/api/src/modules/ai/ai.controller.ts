import { Body, Controller, Delete, Get, Param, Post, Put, Req, UseGuards, BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { RoleCode } from '@fleetops/contracts';
import { SessionGuard } from '../../common/session.guard.js';
import { Roles, RolesGuard } from '../../common/roles.guard.js';
import { FleetOpsRequest } from '../../common/types.js';
import { AiService, AI_PROVIDERS, AiProvider } from './ai.service.js';

const SaveSchema = z.object({
  apiKey: z.string().trim().min(8).max(4096).optional(),
  model: z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._:/-]+$/),
  isActive: z.boolean(),
}).strict();
const AskSchema = z.object({ question: z.string().trim().min(3).max(1000) }).strict();

function parseProvider(value: string): AiProvider {
  if (!AI_PROVIDERS.includes(value as AiProvider)) throw new BadRequestException('Unsupported AI provider');
  return value as AiProvider;
}

@Controller('ai')
@UseGuards(SessionGuard, RolesGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('providers')
  @Roles(RoleCode.ADMIN)
  async list(@Req() req: FleetOpsRequest) { return { data: await this.ai.list(req.membership!) }; }

  @Put('providers/:provider')
  @Roles(RoleCode.ADMIN)
  async save(@Req() req: FleetOpsRequest, @Param('provider') provider: string, @Body() body: unknown) {
    return { data: await this.ai.save(req.membership!, parseProvider(provider), SaveSchema.parse(body)) };
  }

  @Delete('providers/:provider')
  @Roles(RoleCode.ADMIN)
  async remove(@Req() req: FleetOpsRequest, @Param('provider') provider: string) {
    return { data: await this.ai.remove(req.membership!, parseProvider(provider)) };
  }

  @Post('providers/:provider/test')
  @Roles(RoleCode.ADMIN)
  async test(@Req() req: FleetOpsRequest, @Param('provider') provider: string) {
    return { data: await this.ai.test(req.membership!, parseProvider(provider)) };
  }

  @Post('ask')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async ask(@Req() req: FleetOpsRequest, @Body() body: unknown) {
    return { data: await this.ai.ask(req.membership!, AskSchema.parse(body).question) };
  }

  @Post('reports/:runId/analyze')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async analyze(@Req() req: FleetOpsRequest, @Param('runId') runId: string) {
    if (!z.string().uuid().safeParse(runId).success) throw new BadRequestException('Invalid run id');
    return { data: await this.ai.analyzeReport(req.membership!, runId) };
  }
}
