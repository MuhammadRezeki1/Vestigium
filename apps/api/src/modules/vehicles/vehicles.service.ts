import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { CreateVehicleDto } from '@fleetops/contracts';
import { DatabaseService } from '../../common/database.service.js';
import { RedisService } from '../../common/redis.service.js';
import { StorageService } from '../../common/storage.service.js';
import { AuthenticatedMembership } from '../../common/types.js';

export const VEHICLE_PHOTO_LIMITS = { count: 6, bytes: 5 * 1024 * 1024, pixels: 20_000_000, dimension: 6000, organizationBytes: 500 * 1024 * 1024 } as const;
export const PHOTO_ANGLES = ['front', 'rear', 'side', 'interior', 'other'] as const;
type PhotoAngle = typeof PHOTO_ANGLES[number];
type PhotoInput = { buffer: Buffer; mimetype: string; size: number };
type PreparedPhoto = { bytes: Buffer; width: number; height: number; angle: PhotoAngle };

function photoUrl(vehicleId: string, photoId: string) {
  return `/api/v1/vehicles/${vehicleId}/photos/${photoId}/content`;
}

function normalizeVehicle(row: any, includeSensitive = false) {
  const result: any = {
    id: row.id, code: row.code, plateNumber: row.plate_number, status: row.status,
    vehicleType: row.vehicle_type, brand: row.brand, model: row.model,
    productionYear: row.production_year, capacityValue: row.capacity_value === null ? null : Number(row.capacity_value),
    capacityUnit: row.capacity_unit, poolLocation: row.pool_location,
    poolLatitude: row.pool_latitude === null ? null : Number(row.pool_latitude),
    poolLongitude: row.pool_longitude === null ? null : Number(row.pool_longitude),
    initialOdometer: row.initial_odometer === null ? null : Number(row.initial_odometer),
    odometerUnit: row.odometer_unit, operationalNotes: row.operational_notes,
    registrationExpiresOn: row.registration_expires_on, inspectionExpiresOn: row.inspection_expires_on,
    insuranceExpiresOn: row.insurance_expires_on, createdAt: row.created_at, updatedAt: row.updated_at,
    primaryPhotoUrl: row.primary_photo_id ? photoUrl(row.id, row.primary_photo_id) : null,
  };
  if (includeSensitive) {
    result.chassisNumber = row.chassis_number;
    result.engineNumber = row.engine_number;
  }
  return result;
}

@Injectable()
export class VehiclesService {
  constructor(private readonly db: DatabaseService, private readonly storage: StorageService, private readonly redis: RedisService) {}

  async list(orgId: string, search?: string) {
    const rows = await this.db.query(
      `SELECT v.*, ST_Y(v.pool_position::geometry) AS pool_latitude, ST_X(v.pool_position::geometry) AS pool_longitude, p.id AS primary_photo_id FROM vehicles v
       LEFT JOIN vehicle_photos p ON p.organization_id=v.organization_id AND p.vehicle_id=v.id AND p.is_primary
       WHERE v.organization_id=$1 AND ($2::text IS NULL OR v.code ILIKE '%' || $2 || '%' OR v.plate_number ILIKE '%' || $2 || '%')
       ORDER BY v.code ASC`, [orgId, search || null]);
    return rows.rows.map((row) => normalizeVehicle(row));
  }

  async getOne(orgId: string, id: string, includeSensitive: boolean) {
    const result = await this.db.query(
      `SELECT v.*, ST_Y(v.pool_position::geometry) AS pool_latitude, ST_X(v.pool_position::geometry) AS pool_longitude, p.id AS primary_photo_id FROM vehicles v
       LEFT JOIN vehicle_photos p ON p.organization_id=v.organization_id AND p.vehicle_id=v.id AND p.is_primary
       WHERE v.organization_id=$1 AND v.id=$2`, [orgId, id]);
    if (!result.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Armada tidak ditemukan' });
    const photos = await this.db.query(
      `SELECT id, angle, is_primary, width, height, created_at FROM vehicle_photos
       WHERE organization_id=$1 AND vehicle_id=$2 ORDER BY created_at,id`, [orgId, id]);
    return {
      ...normalizeVehicle(result.rows[0], includeSensitive),
      photos: photos.rows.map((p) => ({ id: p.id, angle: p.angle, isPrimary: p.is_primary, width: p.width, height: p.height, createdAt: p.created_at, url: photoUrl(id, p.id) })),
    };
  }

  private async prepare(files: PhotoInput[], angles: PhotoAngle[]): Promise<PreparedPhoto[]> {
    if (files.length > VEHICLE_PHOTO_LIMITS.count || files.length !== angles.length) {
      throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Maksimal 6 foto dan setiap foto perlu sudut pengambilan' });
    }
    const prepared: PreparedPhoto[] = [];
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      if (!PHOTO_ANGLES.includes(angles[index])) throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Sudut foto tidak valid' });
      if (!file?.buffer || file.size < 1 || file.size > VEHICLE_PHOTO_LIMITS.bytes) {
        throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Foto melebihi batas 5 MB atau kosong' });
      }
      const signature = file.mimetype === 'image/jpeg' ? file.buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
        : file.mimetype === 'image/png' ? file.buffer.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))
        : file.mimetype === 'image/webp' ? file.buffer.toString('ascii', 0, 4) === 'RIFF' && file.buffer.toString('ascii', 8, 12) === 'WEBP'
        : false;
      if (!signature) throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Foto harus JPEG, PNG, atau WebP asli' });
      try {
        const image = sharp(file.buffer, { limitInputPixels: VEHICLE_PHOTO_LIMITS.pixels, failOn: 'error' });
        const metadata = await image.metadata();
        const expected = file.mimetype.split('/')[1];
        if (metadata.format !== expected || (metadata.pages ?? 1) !== 1 || !metadata.width || !metadata.height ||
          metadata.width > VEHICLE_PHOTO_LIMITS.dimension || metadata.height > VEHICLE_PHOTO_LIMITS.dimension ||
          metadata.width * metadata.height > VEHICLE_PHOTO_LIMITS.pixels) {
          throw new Error('Invalid image metadata');
        }
        // Re-encoding removes EXIF, GPS and other source metadata.
        const output = await image.rotate().webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
        if (output.data.length > VEHICLE_PHOTO_LIMITS.bytes || output.info.width > VEHICLE_PHOTO_LIMITS.dimension || output.info.height > VEHICLE_PHOTO_LIMITS.dimension) {
          throw new Error('Processed image exceeds limits');
        }
        prepared.push({ bytes: output.data, width: output.info.width, height: output.info.height, angle: angles[index] });
      } catch {
        throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Foto rusak, animasi, atau dimensinya melebihi batas' });
      }
    }
    return prepared;
  }

  private async rateLimit(actorId: string) {
    const result = await this.redis.consumeRateLimit(`vehicle-photos:${actorId}`, 60, 86400);
    if (!result.allowed) throw new HttpException({ code: 'RATE_LIMITED', message: 'Batas unggahan harian tercapai', details: { retryAfterSeconds: result.retryAfterSeconds } }, HttpStatus.TOO_MANY_REQUESTS);
  }

  async create(actor: AuthenticatedMembership, input: CreateVehicleDto, files: PhotoInput[], angles: PhotoAngle[], primaryIndex: number | null) {
    await this.rateLimit(actor.id);
    const photos = await this.prepare(files, angles);
    if (primaryIndex !== null && (!Number.isInteger(primaryIndex) || primaryIndex < 0 || primaryIndex >= photos.length)) {
      throw new BadRequestException({ code: 'INVALID_PHOTO', message: 'Foto utama tidak valid' });
    }
    const storedKeys: string[] = [];
    try {
      const id = await this.db.withTransaction(async (client) => {
        await client.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [actor.organizationId]);
        const quota = await client.query('SELECT COALESCE(sum(size_bytes),0)::bigint AS bytes FROM vehicle_photos WHERE organization_id=$1', [actor.organizationId]);
        if (Number(quota.rows[0].bytes) + photos.reduce((n,p) => n + p.bytes.length, 0) > VEHICLE_PHOTO_LIMITS.organizationBytes) {
          throw new BadRequestException({ code: 'PHOTO_QUOTA', message: 'Kuota foto organisasi penuh' });
        }
        const inserted = await client.query(
          `INSERT INTO vehicles (organization_id,code,plate_number,status,vehicle_type,brand,model,production_year,chassis_number,engine_number,
             capacity_value,capacity_unit,pool_location,pool_position,initial_odometer,odometer_unit,operational_notes,registration_expires_on,inspection_expires_on,insurance_expires_on)
           VALUES ($1,$2,$3,'available',$4,$5,$6,$7,$8,$9,$10,$11,$12,
             CASE WHEN $13::double precision IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($14::double precision,$13::double precision),4326)::geography END,
             $15,$16,$17,$18,$19,$20) RETURNING id`,
          [actor.organizationId,input.code,input.plateNumber || null,input.vehicleType || null,input.brand || null,input.model || null,
            input.productionYear ?? null,input.chassisNumber || null,input.engineNumber || null,input.capacityValue ?? null,input.capacityUnit || null,
            input.poolLocation || null,input.poolLatitude ?? null,input.poolLongitude ?? null,
            input.initialOdometer ?? null,input.odometerUnit || null,input.operationalNotes || null,
            input.registrationExpiresOn || null,input.inspectionExpiresOn || null,input.insuranceExpiresOn || null]);
        const vehicleId = inserted.rows[0].id as string;
        await client.query(`INSERT INTO vehicle_events (organization_id,vehicle_id,actor_membership_id,event_type) VALUES ($1,$2,$3,'created')`, [actor.organizationId,vehicleId,actor.id]);
        for (let i = 0; i < photos.length; i++) {
          const photo = photos[i];
          const key = `vehicle-photos/${actor.organizationId}/${vehicleId}/${randomUUID()}.webp`;
          storedKeys.push(key);
          await this.storage.putObject(key, photo.bytes, 'image/webp');
          const insertedPhoto = await client.query(
            `INSERT INTO vehicle_photos (organization_id,vehicle_id,storage_key,mime_type,size_bytes,width,height,angle,is_primary,created_by_membership_id)
             VALUES ($1,$2,$3,'image/webp',$4,$5,$6,$7,$8,$9) RETURNING id`,
            [actor.organizationId,vehicleId,key,photo.bytes.length,photo.width,photo.height,photo.angle,i === (primaryIndex ?? 0),actor.id]);
          await client.query(`INSERT INTO vehicle_events (organization_id,vehicle_id,actor_membership_id,event_type,photo_id) VALUES ($1,$2,$3,'photo_added',$4)`, [actor.organizationId,vehicleId,actor.id,insertedPhoto.rows[0].id]);
        }
        return vehicleId;
      });
      return this.getOne(actor.organizationId, id, true);
    } catch (error: any) {
      await Promise.allSettled(storedKeys.map((key) => this.storage.deleteObject(key)));
      if (error?.code === '23505' && ['vehicles_org_code_uq', 'vehicles_org_code_canonical_uq'].includes(error.constraint)) {
        throw new ConflictException({ code: 'DUPLICATE_VEHICLE_CODE', message: 'Kode armada sudah digunakan' });
      }
      throw error;
    }
  }

  async addPhoto(actor: AuthenticatedMembership, vehicleId: string, file: PhotoInput, angle: PhotoAngle, makePrimary: boolean) {
    await this.rateLimit(actor.id);
    const [photo] = await this.prepare([file], [angle]);
    const key = `vehicle-photos/${actor.organizationId}/${vehicleId}/${randomUUID()}.webp`;
    let stored = false;
    try {
      const id = await this.db.withTransaction(async (client) => {
        await client.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE', [actor.organizationId]);
        const vehicle = await client.query('SELECT id FROM vehicles WHERE organization_id=$1 AND id=$2 FOR UPDATE', [actor.organizationId,vehicleId]);
        if (!vehicle.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Armada tidak ditemukan' });
        const count = await client.query('SELECT count(*)::int AS count FROM vehicle_photos WHERE organization_id=$1 AND vehicle_id=$2', [actor.organizationId,vehicleId]);
        if (count.rows[0].count >= VEHICLE_PHOTO_LIMITS.count) throw new BadRequestException({ code: 'PHOTO_LIMIT', message: 'Maksimal 6 foto per armada' });
        const quota = await client.query('SELECT COALESCE(sum(size_bytes),0)::bigint AS bytes FROM vehicle_photos WHERE organization_id=$1', [actor.organizationId]);
        if (Number(quota.rows[0].bytes) + photo.bytes.length > VEHICLE_PHOTO_LIMITS.organizationBytes) throw new BadRequestException({ code: 'PHOTO_QUOTA', message: 'Kuota foto organisasi penuh' });
        if (makePrimary) await client.query('UPDATE vehicle_photos SET is_primary=false WHERE organization_id=$1 AND vehicle_id=$2', [actor.organizationId,vehicleId]);
        stored = true; await this.storage.putObject(key, photo.bytes, 'image/webp');
        const row = await client.query(
          `INSERT INTO vehicle_photos (organization_id,vehicle_id,storage_key,mime_type,size_bytes,width,height,angle,is_primary,created_by_membership_id)
           VALUES ($1,$2,$3,'image/webp',$4,$5,$6,$7,$8,$9) RETURNING id`,
          [actor.organizationId,vehicleId,key,photo.bytes.length,photo.width,photo.height,angle,makePrimary || count.rows[0].count === 0,actor.id]);
        await client.query(`INSERT INTO vehicle_events (organization_id,vehicle_id,actor_membership_id,event_type,photo_id) VALUES ($1,$2,$3,'photo_added',$4)`, [actor.organizationId,vehicleId,actor.id,row.rows[0].id]);
        return row.rows[0].id as string;
      });
      return { id, url: photoUrl(vehicleId,id) };
    } catch (error) {
      if (stored) await this.storage.deleteObject(key).catch(() => undefined);
      throw error;
    }
  }

  async setPrimary(actor: AuthenticatedMembership, vehicleId: string, photoId: string) {
    await this.db.withTransaction(async (client) => {
      const vehicle = await client.query('SELECT id FROM vehicles WHERE organization_id=$1 AND id=$2 FOR UPDATE', [actor.organizationId,vehicleId]);
      const photo = await client.query('SELECT id FROM vehicle_photos WHERE organization_id=$1 AND vehicle_id=$2 AND id=$3', [actor.organizationId,vehicleId,photoId]);
      if (!vehicle.rowCount || !photo.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Foto tidak ditemukan' });
      await client.query('UPDATE vehicle_photos SET is_primary=false WHERE organization_id=$1 AND vehicle_id=$2', [actor.organizationId,vehicleId]);
      await client.query('UPDATE vehicle_photos SET is_primary=true WHERE organization_id=$1 AND vehicle_id=$2 AND id=$3', [actor.organizationId,vehicleId,photoId]);
      await client.query(`INSERT INTO vehicle_events (organization_id,vehicle_id,actor_membership_id,event_type,photo_id) VALUES ($1,$2,$3,'photo_primary_changed',$4)`, [actor.organizationId,vehicleId,actor.id,photoId]);
    });
    return this.getOne(actor.organizationId,vehicleId,true);
  }

  async deletePhoto(actor: AuthenticatedMembership, vehicleId: string, photoId: string) {
    const key = await this.db.withTransaction(async (client) => {
      const vehicle = await client.query('SELECT id FROM vehicles WHERE organization_id=$1 AND id=$2 FOR UPDATE', [actor.organizationId,vehicleId]);
      const photo = await client.query('SELECT storage_key,is_primary FROM vehicle_photos WHERE organization_id=$1 AND vehicle_id=$2 AND id=$3', [actor.organizationId,vehicleId,photoId]);
      if (!vehicle.rowCount || !photo.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Foto tidak ditemukan' });
      await client.query('DELETE FROM vehicle_photos WHERE organization_id=$1 AND vehicle_id=$2 AND id=$3', [actor.organizationId,vehicleId,photoId]);
      if (photo.rows[0].is_primary) {
        await client.query(`UPDATE vehicle_photos SET is_primary=true WHERE id=(SELECT id FROM vehicle_photos WHERE organization_id=$1 AND vehicle_id=$2 ORDER BY created_at,id LIMIT 1)`, [actor.organizationId,vehicleId]);
      }
      await client.query(`INSERT INTO vehicle_events (organization_id,vehicle_id,actor_membership_id,event_type,photo_id) VALUES ($1,$2,$3,'photo_deleted',$4)`, [actor.organizationId,vehicleId,actor.id,photoId]);
      return photo.rows[0].storage_key as string;
    });
    await this.storage.deleteObject(key).catch(() => console.warn('[Vehicle photo] Object deletion needs reconciliation'));
    return { success: true };
  }

  async readPhoto(orgId: string, vehicleId: string, photoId: string) {
    const result = await this.db.query(
      `SELECT p.storage_key,p.size_bytes FROM vehicle_photos p JOIN vehicles v ON v.organization_id=p.organization_id AND v.id=p.vehicle_id
       WHERE p.organization_id=$1 AND p.vehicle_id=$2 AND p.id=$3`, [orgId,vehicleId,photoId]);
    if (!result.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Foto tidak ditemukan' });
    const file = await this.storage.getObject(result.rows[0].storage_key);
    if (!file) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Foto tidak ditemukan' });
    return { body: file.Body, size: result.rows[0].size_bytes as number };
  }
}
