import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Req,
  UseGuards,
} from '@nestjs/common';
import { BadGatewayException, ConflictException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { config } from '@fleetops/config';
import { z } from 'zod';
import { SessionGuard } from '../../common/session.guard.js';
import { RolesGuard, Roles } from '../../common/roles.guard.js';
import { RoleCode, CreateCustomerSchema, UpdateCustomerSchema, GeocodeAddressSchema } from '@fleetops/contracts';
import { FleetOpsRequest } from '../../common/types.js';
import { DatabaseService } from '../../common/database.service.js';

@Controller('customers')
@UseGuards(SessionGuard, RolesGuard)
export class CustomersController {
  private readonly geocodeCache = new Map<string, { latitude: number; longitude: number; label: string; expires: number }>();
  private geocodeQueue: Promise<void> = Promise.resolve();
  private lastGeocodeAt = 0;
  constructor(private readonly db: DatabaseService) {}

  private customer(row: any) {
    return { id: row.id, name: row.name, contactName: row.contact_name,
      contactPhone: row.contact_phone, address: row.address,
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude), createdAt: row.created_at };
  }

  @Get('geocode')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async geocode(@Req() req: FleetOpsRequest, @Query('address') input: string) {
    const address = GeocodeAddressSchema.parse(input);
    const provider = config.GEOCODING_BASE_URL;
    if ((config.APP_ENV === 'staging' || config.APP_ENV === 'production') &&
        (!provider || new URL(provider).hostname === 'photon.komoot.io')) {
      throw new ServiceUnavailableException({ code: 'GEOCODING_NOT_CONFIGURED',
        message: 'Geocoder privat atau provider terkontrak belum dikonfigurasi.' });
    }
    const key = `${req.organizationId}:${address.toLocaleLowerCase('id-ID')}`;
    const cached = this.geocodeCache.get(key);
    if (cached && cached.expires > Date.now()) return { data: cached };

    // Single server-side request at a time. The public Photon endpoint is for small demo usage;
    // deployments can point this adapter at their own Photon-compatible service.
    let release!: () => void;
    const turn = new Promise<void>(resolve => { release = resolve; });
    const previous = this.geocodeQueue;
    this.geocodeQueue = previous.then(() => turn);
    await previous;
    try {
      const again = this.geocodeCache.get(key);
      if (again && again.expires > Date.now()) return { data: again };
      const waitMs = Math.max(0, 1100 - (Date.now() - this.lastGeocodeAt));
      if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
      this.lastGeocodeAt = Date.now();
      const url = new URL(provider || 'https://photon.komoot.io/api/');
      url.searchParams.set('q', /indonesia/i.test(address) ? address : `${address}, Indonesia`);
      url.searchParams.set('limit', '1');
      const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (!response.ok) throw new Error(`Geocoder returned ${response.status}`);
      const body = await response.json() as { features?: Array<{ geometry?: { coordinates?: unknown[] }; properties?: Record<string, unknown> }> };
      const feature = body.features?.[0];
      const longitude = Number(feature?.geometry?.coordinates?.[0]);
      const latitude = Number(feature?.geometry?.coordinates?.[1]);
      if (!feature || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
          latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        throw new NotFoundException({ code: 'ADDRESS_NOT_FOUND', message: 'Alamat tidak ditemukan. Pilih titik di peta.' });
      }
      const label = [feature.properties?.name, feature.properties?.street, feature.properties?.city, feature.properties?.state]
        .filter((part): part is string => typeof part === 'string' && part.length > 0).join(', ') || address;
      const result = { latitude, longitude, label, expires: Date.now() + 24 * 60 * 60 * 1000 };
      if (this.geocodeCache.size >= 200) this.geocodeCache.delete(this.geocodeCache.keys().next().value!);
      this.geocodeCache.set(key, result);
      return { data: result };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new BadGatewayException({ code: 'GEOCODING_UNAVAILABLE', message: 'Pencarian alamat gagal. Pilih titik di peta.' });
    } finally { release(); }
  }

  @Get()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async list(@Req() req: FleetOpsRequest) {
    const res = await this.db.query(
      `SELECT id, organization_id, name, contact_name, contact_phone, address,
              ST_Y(location::geometry) AS latitude, ST_X(location::geometry) AS longitude, created_at
       FROM customers
       WHERE organization_id = $1
       ORDER BY name ASC`,
      [req.organizationId]
    );

    return {
      data: res.rows.map((r: any) => ({
        id: r.id,
        organizationId: r.organization_id,
        name: r.name,
        contactName: r.contact_name,
        contactPhone: r.contact_phone,
        address: r.address,
        latitude: r.latitude === null ? null : Number(r.latitude),
        longitude: r.longitude === null ? null : Number(r.longitude),
        createdAt: r.created_at,
      })),
    };
  }

  @Post()
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async create(@Req() req: FleetOpsRequest, @Body() body: any) {
    const validated = CreateCustomerSchema.parse(body);

    const res = await this.db.query(
      `INSERT INTO customers (organization_id, name, contact_name, contact_phone, address, location)
       VALUES ($1, $2, $3, $4, $5,
         CASE WHEN $6::double precision IS NULL THEN NULL
              ELSE ST_SetSRID(ST_MakePoint($7::double precision, $6::double precision), 4326)::geography END)
       RETURNING id, name, contact_name, contact_phone, address,
                 ST_Y(location::geometry) AS latitude, ST_X(location::geometry) AS longitude, created_at`,
      [req.organizationId, validated.name, validated.contactName || null, validated.contactPhone || null,
        validated.address || null, validated.latitude ?? null, validated.longitude ?? null]
    );

    const row = res.rows[0];
    return { data: this.customer(row) };
  }

  @Get(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR, RoleCode.VIEWER)
  async getById(@Req() req: FleetOpsRequest, @Param('id') rawId: string) {
    const id = z.string().uuid().parse(rawId);
    const result = await this.db.query(
      `SELECT id, name, contact_name, contact_phone, address,
              ST_Y(location::geometry) AS latitude, ST_X(location::geometry) AS longitude, created_at
       FROM customers WHERE id = $1 AND organization_id = $2`, [id, req.organizationId]);
    if (!result.rows[0]) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Customer not found' });
    return { data: this.customer(result.rows[0]) };
  }

  @Patch(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async update(@Req() req: FleetOpsRequest, @Param('id') rawId: string, @Body() body: unknown) {
    const id = z.string().uuid().parse(rawId);
    const dto = UpdateCustomerSchema.parse(body);
    const result = await this.db.query(
      `UPDATE customers SET
         name = COALESCE($3, name),
         contact_name = CASE WHEN $4::boolean THEN $5 ELSE contact_name END,
         contact_phone = CASE WHEN $6::boolean THEN $7 ELSE contact_phone END,
         address = CASE WHEN $8::boolean THEN $9 ELSE address END,
         location = CASE WHEN $10::boolean THEN
           CASE WHEN $11::double precision IS NULL THEN NULL
                ELSE ST_SetSRID(ST_MakePoint($12::double precision, $11::double precision), 4326)::geography END
           WHEN $8::boolean THEN NULL ELSE location END
       WHERE id = $1 AND organization_id = $2
       RETURNING id, name, contact_name, contact_phone, address,
                 ST_Y(location::geometry) AS latitude, ST_X(location::geometry) AS longitude, created_at`,
      [id, req.organizationId, dto.name ?? null,
        dto.contactName !== undefined, dto.contactName ?? null,
        dto.contactPhone !== undefined, dto.contactPhone ?? null,
        dto.address !== undefined, dto.address ?? null,
        dto.latitude !== undefined, dto.latitude ?? null, dto.longitude ?? null]);
    if (!result.rows[0]) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Customer not found' });
    return { data: this.customer(result.rows[0]) };
  }

  @Delete(':id')
  @Roles(RoleCode.ADMIN, RoleCode.OPERATOR)
  async remove(@Req() req: FleetOpsRequest, @Param('id') rawId: string) {
    const id = z.string().uuid().parse(rawId);
    const linked = await this.db.query(
      'SELECT 1 FROM jobs WHERE customer_id = $1 AND organization_id = $2 LIMIT 1', [id, req.organizationId]);
    if (linked.rowCount) throw new ConflictException({ code: 'CUSTOMER_IN_USE', message: 'Pelanggan sudah dipakai pada penugasan' });
    let result;
    try {
      result = await this.db.query('DELETE FROM customers WHERE id = $1 AND organization_id = $2 RETURNING id', [id, req.organizationId]);
    } catch (error: any) {
      if (error?.code === '23503') throw new ConflictException({ code: 'CUSTOMER_IN_USE', message: 'Pelanggan sudah dipakai pada penugasan' });
      throw error;
    }
    if (!result.rows[0]) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Customer not found' });
    return { data: { id } };
  }
}
