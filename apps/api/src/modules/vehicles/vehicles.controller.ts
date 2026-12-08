import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { z } from 'zod';
import { CreateVehicleSchema, RoleCode } from '@fleetops/contracts';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { FleetOpsRequest } from '../../common/types.js';
import { DatabaseService } from '../../common/database.service.js';
import { PHOTO_ANGLES, VEHICLE_PHOTO_LIMITS, VehiclesService } from './vehicles.service.js';

function createInput(body: Record<string, unknown> = {}) {
  const { photoAngles: _angles, primaryPhotoIndex: _primary, ...fields } = body;
  for (const key of ['productionYear', 'capacityValue', 'initialOdometer', 'poolLatitude', 'poolLongitude']) {
    if (typeof fields[key] === 'string' && fields[key] !== '') fields[key] = Number(fields[key]);
  }
  return CreateVehicleSchema.parse(fields);
}

function photoOptions(body: Record<string, unknown>, count: number) {
  let angles: unknown = [];
  if (body.photoAngles !== undefined) {
    try { angles = JSON.parse(String(body.photoAngles)); } catch { /* reported below */ }
  }
  if (!Array.isArray(angles) || angles.length !== count || angles.some((angle) => !PHOTO_ANGLES.includes(angle))) {
    throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Sudut foto tidak valid' });
  }
  const raw = body.primaryPhotoIndex;
  if (raw !== undefined && !/^\d+$/.test(String(raw))) throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Foto utama tidak valid' });
  return { angles: angles as (typeof PHOTO_ANGLES)[number][], primaryIndex: raw === undefined ? null : Number(raw) };
}

@Controller('vehicles')
@UseGuards(SessionGuard, RolesGuard)
export class VehiclesController {
  constructor(private readonly db: DatabaseService, private readonly vehicles: VehiclesService) {}

  @Get()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async list(@Req() req: FleetOpsRequest, @Query('search') search?: string) {
    const term = z.string().max(80).optional().parse(search)?.trim();
    return { data: await this.vehicles.list(req.organizationId!, term) };
  }

  @Post()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @UseInterceptors(FilesInterceptor('photos', VEHICLE_PHOTO_LIMITS.count, { limits: { fileSize: VEHICLE_PHOTO_LIMITS.bytes, fieldSize: 4096, files: VEHICLE_PHOTO_LIMITS.count, fields: 30 } }))
  async create(@Req() req: FleetOpsRequest, @Body() body: Record<string, unknown>, @UploadedFiles() files?: any[]) {
    const input = createInput(body);
    const options = photoOptions(body, files?.length ?? 0);
    return { data: await this.vehicles.create(req.membership!, input, files || [], options.angles, options.primaryIndex) };
  }

  @Get('export.csv')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async exportCsv(@Req() req: FleetOpsRequest, @Res() res: Response) {
    const result = await this.db.query(
      `SELECT code, plate_number, status,
              (SELECT count(*) FROM trips t WHERE t.vehicle_id = v.id AND t.organization_id = v.organization_id) AS trip_count,
              created_at FROM vehicles v WHERE organization_id = $1 ORDER BY code ASC`, [req.organizationId]);
    const escape = (value: any) => {
      const valueText = value === null || value === undefined ? '' : String(value);
      return /[",\n]/.test(valueText) ? `"${valueText.replace(/"/g, '""')}"` : valueText;
    };
    const lines = [
      ['code', 'plate_number', 'status', 'trip_count', 'created_at'].join(','),
      ...result.rows.map((row: any) => [escape(row.code),escape(row.plate_number),escape(row.status),escape(row.trip_count),escape(row.created_at)].join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vehicles.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(lines.join('\n'));
  }

  @Get(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async getOne(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.vehicles.getOne(req.organizationId!, id, req.membership!.roleCode !== RoleCode.VIEWER) };
  }

  @Post(':id/photos')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: VEHICLE_PHOTO_LIMITS.bytes, fieldSize: 4096, files: 1, fields: 3 } }))
  async addPhoto(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>, @UploadedFile() file?: any) {
    if (!file) throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Foto wajib diisi' });
    const fields = z.object({ angle: z.enum(PHOTO_ANGLES), makePrimary: z.enum(['true','false']).optional() }).strict().parse(body);
    return { data: await this.vehicles.addPhoto(req.membership!, id, file, fields.angle, fields.makePrimary === 'true') };
  }

  @Patch(':id/photos/:photoId/primary')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async setPrimary(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) id: string, @Param('photoId', ParseUUIDPipe) photoId: string, @Body() body: Record<string, unknown>) {
    z.object({}).strict().parse(body || {});
    return { data: await this.vehicles.setPrimary(req.membership!, id, photoId) };
  }

  @Delete(':id/photos/:photoId')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  @HttpCode(200)
  async deletePhoto(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) id: string, @Param('photoId', ParseUUIDPipe) photoId: string) {
    return { data: await this.vehicles.deletePhoto(req.membership!, id, photoId) };
  }

  @Get(':id/photos/:photoId/content')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async readPhoto(@Req() req: FleetOpsRequest, @Param('id', ParseUUIDPipe) id: string, @Param('photoId', ParseUUIDPipe) photoId: string, @Res() res: Response) {
    const file = await this.vehicles.readPhoto(req.organizationId!, id, photoId);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Content-Length', String(file.size));
    res.setHeader('Content-Disposition', 'inline; filename="armada.webp"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (typeof file.body?.pipe === 'function') file.body.pipe(res);
    else res.send(Buffer.from(file.body));
  }
}
