import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode, CreateGeofenceSchema } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';
import { DatabaseService } from '../../common/database.service.js';

@Controller('geofences')
@UseGuards(SessionGuard, RolesGuard)
export class GeofencesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async list(@Req() req: FleetOpsRequest) {
    const res = await this.db.query(
      `SELECT id, name, ST_AsGeoJSON(area)::json AS geojson, is_active, created_at
       FROM geofences
       WHERE organization_id = $1
       ORDER BY created_at DESC`,
      [req.organizationId]
    );

    return { data: res.rows };
  }

  @Get('events')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async events(@Req() req: FleetOpsRequest) {
    const res = await this.db.query(
      `SELECT ge.id, ge.geofence_id, g.name AS geofence_name,
              ge.gps_point_id, ge.event_type, ge.occurred_at,
              gp.trip_id
       FROM geofence_events ge
       JOIN geofences g
         ON ge.geofence_id = g.id AND g.organization_id = ge.organization_id
       JOIN gps_points gp
         ON ge.gps_point_id = gp.id AND gp.organization_id = ge.organization_id
       WHERE ge.organization_id = $1
       ORDER BY ge.occurred_at DESC
       LIMIT 200`,
      [req.organizationId]
    );

    return { data: res.rows };
  }

  @Post()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async create(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateGeofenceSchema.parse(body);

    // Build GeoJSON Polygon from coordinates
    const geojson = {
      type: 'Polygon',
      coordinates: validated.coordinates,
    };

    const res = await this.db.query(
      `INSERT INTO geofences (organization_id, name, area, is_active)
       VALUES ($1, $2, ST_SetSRID(ST_GeomFromGeoJSON($3), 4326), true)
       RETURNING id, name, is_active, created_at`,
      [req.organizationId, validated.name, JSON.stringify(geojson)]
    );

    return { data: res.rows[0] };
  }
}

