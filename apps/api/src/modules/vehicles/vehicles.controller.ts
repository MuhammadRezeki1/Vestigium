import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Req,
  Res,
  UseGuards,
  NotFoundException,
} from '@nestjs/common';
import { Response } from 'express';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode, CreateVehicleSchema } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';
import { DatabaseService } from '../../common/database.service.js';

@Controller('vehicles')
@UseGuards(SessionGuard, RolesGuard)
export class VehiclesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async list(@Req() req: FleetOpsRequest) {
    const res = await this.db.query(
      `SELECT id, organization_id, code, plate_number, status, created_at, updated_at
       FROM vehicles
       WHERE organization_id = $1
       ORDER BY code ASC`,
      [req.organizationId]
    );

    return {
      data: res.rows.map((r: any) => ({
        id: r.id,
        organizationId: r.organization_id,
        code: r.code,
        plateNumber: r.plate_number,
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    };
  }

  @Post()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async create(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateVehicleSchema.parse(body);

    const res = await this.db.query(
      `INSERT INTO vehicles (organization_id, code, plate_number, status)
       VALUES ($1, $2, $3, $4)
       RETURNING id, code, plate_number, status, created_at`,
      [req.organizationId, validated.code, validated.plateNumber || null, validated.status]
    );

    return { data: res.rows[0] };
  }

  @Get('export.csv')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async exportCsv(@Req() req: FleetOpsRequest, @Res() res: Response) {
    const result = await this.db.query(
      `SELECT code, plate_number, status,
              (SELECT count(*) FROM trips t
                WHERE t.vehicle_id = v.id AND t.organization_id = v.organization_id) AS trip_count,
              created_at
       FROM vehicles v
       WHERE organization_id = $1
       ORDER BY code ASC`,
      [req.organizationId]
    );

    const escape = (value: any) => {
      const text = value === null || value === undefined ? '' : String(value);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };

    const lines = [
      ['code', 'plate_number', 'status', 'trip_count', 'created_at'].join(','),
      ...result.rows.map((row: any) =>
        [
          escape(row.code),
          escape(row.plate_number),
          escape(row.status),
          escape(row.trip_count),
          escape(row.created_at),
        ].join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="vehicles.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(lines.join('\n'));
  }

  @Get(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async getOne(@Req() req: FleetOpsRequest, @Param('id') id: string) {
    const res = await this.db.query(
      `SELECT id, organization_id, code, plate_number, status, created_at, updated_at
       FROM vehicles
       WHERE id = $1 AND organization_id = $2`,
      [id, req.organizationId]
    );

    if (res.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Vehicle not found' });
    }

    return { data: res.rows[0] };
  }
}
