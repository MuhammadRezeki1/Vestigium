import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import crypto from 'crypto';
import { DatabaseService } from '../../common/database.service.js';
import { StorageService } from '../../common/storage.service.js';
import {
  CreateIncidentDto,
  IncidentReportContextQueryDto,
  CreateIncidentUploadIntentDto,
  INCIDENT_IMAGE_MAX_BYTES,
  INCIDENT_VIDEO_MAX_BYTES,
  AcknowledgeIncidentDto,
  ResolveIncidentDto,
  ReopenIncidentDto,
  IncidentStatus,
  IncidentEventType,
  IncidentType,
  RoleCode,
} from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';
import type pg from 'pg';
import { incidentMediaExtension, incidentMediaMatchesMime, type IncidentMediaType } from './incident-media.js';

const INCIDENT_UPLOAD_TTL_MS = 30 * 60 * 1000;

@Injectable()
export class IncidentsService {
  constructor(private readonly db: DatabaseService, private readonly storage: StorageService) {}

  async getReportContext(membership: AuthenticatedMembership, subject: IncidentReportContextQueryDto) {
    return this.db.withTransaction(async (client) => {
      await this.assertIncidentSubjectAccess(client, membership, subject);
      if (subject.jobId) {
        const result = await client.query(
          `SELECT j.id, j.reference_no, j.title, j.status,
                  assignment.vehicle_id, assignment.vehicle_code
           FROM jobs j
           LEFT JOIN LATERAL (
             SELECT da.vehicle_id, v.code AS vehicle_code
             FROM dispatch_assignments da
             JOIN vehicles v ON v.id = da.vehicle_id AND v.organization_id = da.organization_id
             WHERE da.job_id = j.id AND da.organization_id = j.organization_id
               AND da.status IN ('assigned', 'accepted', 'in_progress', 'completed')
               AND ($3::uuid IS NULL OR da.driver_membership_id = $3)
             ORDER BY da.assigned_at DESC LIMIT 1
           ) assignment ON true
           WHERE j.id = $1 AND j.organization_id = $2`,
          [subject.jobId, membership.organizationId, membership.roleCode === RoleCode.DRIVER ? membership.id : null]
        );
        const row = result.rows[0];
        return {
          job: {
            id: row.id,
            referenceNo: row.reference_no,
            title: row.title,
            status: row.status,
            assignment: row.vehicle_id ? { vehicleId: row.vehicle_id, vehicleCode: row.vehicle_code } : null,
          },
          vehicle: null,
        };
      }
      const result = await client.query(
        'SELECT id, code FROM vehicles WHERE id = $1 AND organization_id = $2',
        [subject.vehicleId, membership.organizationId]
      );
      return { job: null, vehicle: { id: result.rows[0].id, code: result.rows[0].code } };
    });
  }

  async createUploadIntent(membership: AuthenticatedMembership, dto: CreateIncidentUploadIntentDto) {
    const maximum = dto.mimeType.startsWith('image/') ? INCIDENT_IMAGE_MAX_BYTES : INCIDENT_VIDEO_MAX_BYTES;
    if (dto.sizeBytes > maximum) {
      throw new BadRequestException({ code: 'BAD_REQUEST', message: 'Attachment exceeds the allowed size for its media type' });
    }

    const recent = await this.db.query(
      `SELECT count(*)::int AS count, COALESCE(sum(declared_size_bytes), 0)::bigint AS bytes
       FROM incident_uploads
       WHERE organization_id = $1 AND actor_membership_id = $2
         AND created_at > now() - interval '1 hour' AND status <> 'expired'`,
      [membership.organizationId, membership.id]
    );
    if (recent.rows[0]?.count >= 20 || Number(recent.rows[0]?.bytes) + dto.sizeBytes > 100 * 1024 * 1024) {
      throw new ConflictException({ code: 'RATE_LIMITED', message: 'Too many incident attachments; try again later' });
    }

    await this.db.withTransaction(async (client) => {
      await this.assertIncidentSubjectAccess(client, membership, dto);
    });

    const stale = await this.db.query(
      `WITH stale AS (
         SELECT id, storage_key FROM incident_uploads
         WHERE organization_id = $1 AND actor_membership_id = $2
           AND status IN ('pending','uploaded','verified') AND expires_at <= now()
         ORDER BY expires_at LIMIT 50
       )
       UPDATE incident_uploads iu SET status = 'expired', updated_at = now()
       FROM stale WHERE iu.id = stale.id
       RETURNING stale.storage_key`,
      [membership.organizationId, membership.id]
    );
    await Promise.all(stale.rows.map((row) => this.storage.deleteObject(row.storage_key)));

    const uploadId = crypto.randomUUID();
    const mimeType = dto.mimeType as IncidentMediaType;
    const storageKey = `incident-media/${membership.organizationId}/${uploadId}.${incidentMediaExtension(mimeType)}`;
    const expiresAt = new Date(Date.now() + INCIDENT_UPLOAD_TTL_MS);
    await this.db.query(
      `INSERT INTO incident_uploads (
         id, organization_id, job_id, vehicle_id, actor_membership_id, storage_key,
         mime_type, declared_size_bytes, declared_checksum_sha256, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [uploadId, membership.organizationId, dto.jobId || null, dto.vehicleId || null,
        membership.id, storageKey, mimeType, dto.sizeBytes, dto.checksumSha256.toLowerCase(), expiresAt.toISOString()]
    );

    return {
      uploadId,
      uploadUrl: `/api/v1/incidents/uploads/${uploadId}/content`,
      expiresAt: expiresAt.toISOString(),
      requiredHeaders: { 'Content-Type': mimeType },
      maxSizeBytes: maximum,
    };
  }

  async uploadContent(
    membership: AuthenticatedMembership,
    uploadId: string,
    body: Buffer,
    contentType: string | undefined
  ) {
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new BadRequestException({ code: 'BAD_REQUEST', message: 'Empty upload body' });
    }
    return this.db.withTransaction(async (client) => {
      const result = await client.query(
        `SELECT id, actor_membership_id, storage_key, mime_type, declared_size_bytes,
                declared_checksum_sha256, status, expires_at
         FROM incident_uploads WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [uploadId, membership.organizationId]
      );
      if (!result.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident upload not found' });
      const upload = result.rows[0];
      if (upload.actor_membership_id !== membership.id) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Incident upload belongs to another user' });
      }
      if (upload.status !== 'pending') {
        throw new ConflictException({ code: 'CONFLICT', message: 'Incident upload has already been received; confirm it or create a new upload intent' });
      }
      if (new Date(upload.expires_at).getTime() <= Date.now()) {
        throw new UnprocessableEntityException({ code: 'UPLOAD_EXPIRED', message: 'Incident upload intent has expired' });
      }
      if (body.length !== Number(upload.declared_size_bytes)) {
        throw new UnprocessableEntityException({ code: 'INVALID_FILE', message: 'Uploaded size does not match the declared size' });
      }
      if (!contentType || contentType.split(';')[0].trim().toLowerCase() !== upload.mime_type) {
        throw new UnprocessableEntityException({ code: 'INVALID_FILE', message: 'Content-Type does not match the upload intent' });
      }
      if (!incidentMediaMatchesMime(body, upload.mime_type)) {
        throw new UnprocessableEntityException({ code: 'INVALID_FILE', message: 'File signature does not match an allowed image or video format' });
      }
      const checksum = crypto.createHash('sha256').update(body).digest('hex');
      if (checksum !== upload.declared_checksum_sha256) {
        throw new UnprocessableEntityException({ code: 'INVALID_FILE', message: 'File checksum does not match the upload intent' });
      }

      // Lock upload state while persisting bytes, so parallel retries cannot race
      // and delete or replace the object belonging to a successful request.
      await this.storage.putObject(upload.storage_key, body, upload.mime_type, { sha256: checksum, 'upload-id': upload.id });
      const updated = await client.query(
        `UPDATE incident_uploads SET status = 'uploaded', actual_size_bytes = $1,
           actual_checksum_sha256 = $2, updated_at = now()
         WHERE id = $3 AND organization_id = $4 AND actor_membership_id = $5 AND status = 'pending'`,
        [body.length, checksum, uploadId, membership.organizationId, membership.id]
      );
      if (!updated.rowCount) {
        throw new ConflictException({ code: 'CONFLICT', message: 'Incident upload state changed; create a new upload intent' });
      }
      return { uploadId, status: 'uploaded', sizeBytes: body.length, checksumSha256: checksum };
    });
  }

  async confirmUpload(membership: AuthenticatedMembership, uploadId: string) {
    const result = await this.db.query(
      `SELECT id, actor_membership_id, storage_key, mime_type, declared_size_bytes,
              actual_size_bytes, actual_checksum_sha256, status, expires_at
       FROM incident_uploads WHERE id = $1 AND organization_id = $2`,
      [uploadId, membership.organizationId]
    );
    if (!result.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident upload not found' });
    const upload = result.rows[0];
    if (upload.actor_membership_id !== membership.id) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Incident upload belongs to another user' });
    }
    if (upload.status === 'verified' || upload.status === 'attached') return { uploadId, status: upload.status };
    if (upload.status !== 'uploaded' || new Date(upload.expires_at).getTime() <= Date.now()) {
      throw new UnprocessableEntityException({ code: 'UPLOAD_EXPIRED', message: 'Incident upload is not available for confirmation' });
    }
    const stored = await this.storage.headObject(upload.storage_key);
    if (!stored || Number(stored.ContentLength) !== Number(upload.actual_size_bytes) ||
        (stored.ContentType && stored.ContentType !== upload.mime_type) ||
        (stored.Metadata?.sha256 && stored.Metadata.sha256 !== upload.actual_checksum_sha256)) {
      throw new UnprocessableEntityException({ code: 'INVALID_FILE', message: 'Stored file metadata failed verification' });
    }
    await this.db.query(
      `UPDATE incident_uploads SET status = 'verified', updated_at = now()
       WHERE id = $1 AND organization_id = $2 AND actor_membership_id = $3 AND status = 'uploaded'`,
      [uploadId, membership.organizationId, membership.id]
    );
    return { uploadId, status: 'verified' };
  }

  async downloadAttachment(membership: AuthenticatedMembership, uploadId: string) {
    const result = await this.db.query(
      `SELECT iu.id, iu.storage_key, iu.mime_type, iu.actual_size_bytes, i.reported_by_membership_id
       FROM incident_uploads iu JOIN incidents i
         ON i.id = iu.incident_id AND i.organization_id = iu.organization_id
       WHERE iu.id = $1 AND iu.organization_id = $2 AND iu.status = 'attached'`,
      [uploadId, membership.organizationId]
    );
    if (!result.rowCount || (membership.roleCode === RoleCode.DRIVER && result.rows[0].reported_by_membership_id !== membership.id)) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident attachment not found' });
    }
    const row = result.rows[0];
    const object = await this.storage.getObject(row.storage_key);
    if (!object) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident attachment is unavailable' });
    const extension = incidentMediaExtension(row.mime_type as IncidentMediaType);
    return { id: row.id, body: object.Body, contentType: row.mime_type, sizeBytes: Number(row.actual_size_bytes), filename: `incident-${row.id}.${extension}` };
  }

  async list(
    membership: AuthenticatedMembership,
    query: { status?: string; severity?: string; page?: number; limit?: number }
  ) {
    const conditions = ['i.organization_id = $1'];
    const params: any[] = [membership.organizationId];

    if (membership.roleCode === RoleCode.DRIVER) {
      params.push(membership.id);
      conditions.push(`i.reported_by_membership_id = $${params.length}`);
    }

    if (query.status) {
      params.push(query.status);
      conditions.push(`i.status = $${params.length}`);
    }

    if (query.severity) {
      params.push(query.severity);
      conditions.push(`i.severity = $${params.length}`);
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const count = await this.db.query(
      `SELECT COUNT(*)::int AS total FROM incidents i WHERE ${conditions.join(' AND ')}`, params);
    const total = Number(count.rows[0]?.total || 0);
    const sql = `
      SELECT 
        i.id, i.organization_id, i.job_id, i.vehicle_id,
        i.type, i.type_detail, i.severity, i.status, i.description,
        i.reported_by_membership_id, i.assigned_to_membership_id,
        i.resolved_at, i.created_at, i.updated_at,
        j.reference_no AS job_reference,
        j.title AS job_title,
        COALESCE(i.vehicle_id, ia.vehicle_id) AS related_vehicle_id,
        v.code AS vehicle_code,
        v.plate_number AS vehicle_plate,
        u_rep.name AS reporter_name,
        u_asg.name AS assignee_name,
        COALESCE((SELECT json_agg(json_build_object(
          'id', iu.id, 'mimeType', iu.mime_type, 'sizeBytes', iu.actual_size_bytes, 'createdAt', iu.updated_at
        ) ORDER BY iu.created_at)
        FROM incident_uploads iu WHERE iu.incident_id = i.id AND iu.organization_id = i.organization_id AND iu.status = 'attached'), '[]'::json) AS attachments
      FROM incidents i
      LEFT JOIN jobs j ON i.job_id = j.id AND j.organization_id = i.organization_id
      LEFT JOIN LATERAL (
        SELECT da.vehicle_id FROM dispatch_assignments da
        WHERE da.job_id = i.job_id AND da.organization_id = i.organization_id
          AND da.assigned_at <= i.created_at
        ORDER BY da.assigned_at DESC, da.id DESC LIMIT 1
      ) ia ON true
      LEFT JOIN vehicles v ON v.id = COALESCE(i.vehicle_id, ia.vehicle_id) AND v.organization_id = i.organization_id
      LEFT JOIN memberships mr ON i.reported_by_membership_id = mr.id
      LEFT JOIN users u_rep ON mr.user_id = u_rep.id
      LEFT JOIN memberships ma ON i.assigned_to_membership_id = ma.id
      LEFT JOIN users u_asg ON ma.user_id = u_asg.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY i.created_at DESC, i.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const res = await this.db.query(sql, [...params, limit, (page - 1) * limit]);
    return { data: res.rows, meta: { page, limit, total } };
  }

  async getById(membership: AuthenticatedMembership, incidentId: string) {
    const sql = `
      SELECT 
        i.id, i.organization_id, i.job_id, i.vehicle_id,
        i.type, i.type_detail, i.severity, i.status, i.description,
        i.reported_by_membership_id, i.assigned_to_membership_id,
        i.resolved_at, i.created_at, i.updated_at,
        j.reference_no AS job_reference,
        j.title AS job_title,
        COALESCE(i.vehicle_id, ia.vehicle_id) AS related_vehicle_id,
        v.code AS vehicle_code,
        v.plate_number AS vehicle_plate,
        u_rep.name AS reporter_name,
        u_asg.name AS assignee_name
      FROM incidents i
      LEFT JOIN jobs j ON i.job_id = j.id AND j.organization_id = i.organization_id
      LEFT JOIN LATERAL (
        SELECT da.vehicle_id FROM dispatch_assignments da
        WHERE da.job_id = i.job_id AND da.organization_id = i.organization_id
          AND da.assigned_at <= i.created_at
        ORDER BY da.assigned_at DESC, da.id DESC LIMIT 1
      ) ia ON true
      LEFT JOIN vehicles v ON v.id = COALESCE(i.vehicle_id, ia.vehicle_id) AND v.organization_id = i.organization_id
      LEFT JOIN memberships mr ON i.reported_by_membership_id = mr.id
      LEFT JOIN users u_rep ON mr.user_id = u_rep.id
      LEFT JOIN memberships ma ON i.assigned_to_membership_id = ma.id
      LEFT JOIN users u_asg ON ma.user_id = u_asg.id
      WHERE i.id = $1 AND i.organization_id = $2
        AND ($3::uuid IS NULL OR i.reported_by_membership_id = $3)
    `;

    const res = await this.db.query(sql, [incidentId, membership.organizationId, membership.roleCode === RoleCode.DRIVER ? membership.id : null]);
    if (res.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident not found' });
    }

    // Load audit events
    const eventsRes = await this.db.query(
      `SELECT 
         ie.id, ie.event_type, ie.from_status, ie.to_status, ie.note, ie.created_at,
         u.name AS actor_name
       FROM incident_events ie
       LEFT JOIN memberships m ON ie.actor_membership_id = m.id
       LEFT JOIN users u ON m.user_id = u.id
       WHERE ie.incident_id = $1 AND ie.organization_id = $2
       ORDER BY ie.created_at ASC`,
      [incidentId, membership.organizationId]
    );

    const attachmentsRes = await this.db.query(
      `SELECT id, mime_type AS "mimeType", actual_size_bytes AS "sizeBytes", created_at AS "createdAt"
       FROM incident_uploads WHERE incident_id = $1 AND organization_id = $2 AND status = 'attached'
       ORDER BY created_at`,
      [incidentId, membership.organizationId]
    );

    return {
      ...res.rows[0],
      events: eventsRes.rows,
      attachments: attachmentsRes.rows,
    };
  }

  async create(membership: AuthenticatedMembership, dto: CreateIncidentDto) {
    return this.db.withTransaction(async (client) => {
      // Otorisasi subjek insiden divalidasi dari data server (bukan dari payload klien):
      // job/vehicle harus berada di organisasi membership, dan driver hanya boleh
      // melaporkan kendala untuk penugasan miliknya sendiri.
      await this.assertIncidentSubjectAccess(client, membership, dto);

      const uploadIds = dto.attachmentUploadIds || [];
      let uploads: any[] = [];
      if (uploadIds.length) {
        const uploadRes = await client.query(
          `SELECT id, job_id, vehicle_id, actor_membership_id, mime_type, actual_size_bytes, status, expires_at
           FROM incident_uploads
           WHERE organization_id = $1 AND id = ANY($2::uuid[])
           FOR UPDATE`,
          [membership.organizationId, uploadIds]
        );
        uploads = uploadRes.rows;
        if (uploads.length !== uploadIds.length || uploads.some((upload) =>
          upload.actor_membership_id !== membership.id || upload.status !== 'verified' ||
          new Date(upload.expires_at).getTime() <= Date.now() ||
          upload.job_id !== (dto.jobId || null) || upload.vehicle_id !== (dto.vehicleId || null)
        )) {
          throw new UnprocessableEntityException({
            code: 'INVALID_ATTACHMENT',
            message: 'Every attachment must be verified, unexpired, and belong to this report and reporter',
          });
        }
      }

      const res = await client.query(
        `INSERT INTO incidents (
           organization_id, job_id, vehicle_id, type, type_detail,
           severity, status, description, reported_by_membership_id
         ) VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8)
         RETURNING id, type, type_detail, severity, status, description, created_at`,
        [
          membership.organizationId,
          dto.jobId || null,
          dto.vehicleId || null,
          dto.type,
          dto.type === IncidentType.MANUAL ? dto.typeDetail : null,
          dto.severity,
          dto.description.trim(),
          membership.id,
        ]
      );

      const incident = res.rows[0];

      // Audit event
      await client.query(
        `INSERT INTO incident_events (
           organization_id, incident_id, actor_membership_id,
           event_type, from_status, to_status, note
         ) VALUES ($1, $2, $3, 'opened', NULL, 'open', $4)`,
        [membership.organizationId, incident.id, membership.id, dto.description.trim()]
      );

      if (uploadIds.length) {
        await client.query(
          `UPDATE incident_uploads SET status = 'attached', incident_id = $1, updated_at = now()
           WHERE organization_id = $2 AND id = ANY($3::uuid[]) AND actor_membership_id = $4 AND status = 'verified'`,
          [incident.id, membership.organizationId, uploadIds, membership.id]
        );
      }

      return { ...incident, attachments: uploads.map((upload) => ({ id: upload.id, mimeType: upload.mime_type, sizeBytes: upload.actual_size_bytes })) };
    });
  }

  /**
   * Memastikan subjek laporan insiden dapat diakses oleh pelapor pada organisasinya.
   * Dipanggil di dalam transaksi yang sama dengan insert insiden + event audit.
   */
  private async assertIncidentSubjectAccess(
    client: pg.PoolClient,
    membership: AuthenticatedMembership,
    dto: Pick<CreateIncidentDto, 'jobId' | 'vehicleId'>
  ) {
    if (!dto.jobId && !dto.vehicleId) {
      throw new BadRequestException({
        code: 'BAD_REQUEST',
        message: 'Either jobId or vehicleId is required to report an incident',
      });
    }

    if (dto.jobId) {
      const jobRes = await client.query(
        `SELECT id FROM jobs WHERE id = $1 AND organization_id = $2`,
        [dto.jobId, membership.organizationId]
      );

      if (jobRes.rowCount === 0) {
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: 'Job not found in your organization',
        });
      }

      if (membership.roleCode === RoleCode.DRIVER) {
        const assignmentRes = await client.query(
          `SELECT id FROM dispatch_assignments
           WHERE organization_id = $1
             AND job_id = $2
             AND driver_membership_id = $3
             AND status IN ('assigned', 'accepted', 'in_progress', 'completed')
           ORDER BY assigned_at DESC
           LIMIT 1`,
          [membership.organizationId, dto.jobId, membership.id]
        );

        if (assignmentRes.rowCount === 0) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'You can only report an incident for your own assignment',
          });
        }
      }

      return;
    }

    const vehicleRes = await client.query(
      `SELECT id FROM vehicles WHERE id = $1 AND organization_id = $2`,
      [dto.vehicleId, membership.organizationId]
    );

    if (vehicleRes.rowCount === 0) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Vehicle not found in your organization',
      });
    }

    if (membership.roleCode === RoleCode.DRIVER) {
      const assignmentRes = await client.query(
        `SELECT id FROM dispatch_assignments
         WHERE organization_id = $1
           AND vehicle_id = $2
           AND driver_membership_id = $3
           AND status IN ('assigned', 'accepted', 'in_progress', 'completed')
         ORDER BY assigned_at DESC
         LIMIT 1`,
        [membership.organizationId, dto.vehicleId, membership.id]
      );

      if (assignmentRes.rowCount === 0) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only report an incident for a vehicle assigned to you',
        });
      }
    }
  }

  async acknowledge(
    membership: AuthenticatedMembership,
    incidentId: string,
    dto: AcknowledgeIncidentDto
  ) {
    return this.db.withTransaction(async (client) => {
      const incRes = await client.query(
        `SELECT id, status FROM incidents 
         WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [incidentId, membership.organizationId]
      );

      if (incRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident not found' });
      }

      const incident = incRes.rows[0];
      if (incident.status !== IncidentStatus.OPEN) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: `Cannot acknowledge incident in status ${incident.status}`,
        });
      }

      await client.query(
        `UPDATE incidents
         SET status = 'acknowledged', assigned_to_membership_id = $1, updated_at = now()
         WHERE id = $2 AND organization_id = $3`,
        [membership.id, incidentId, membership.organizationId]
      );

      await client.query(
        `INSERT INTO incident_events (
           organization_id, incident_id, actor_membership_id,
           event_type, from_status, to_status, note
         ) VALUES ($1, $2, $3, 'acknowledged', 'open', 'acknowledged', $4)`,
        [membership.organizationId, incidentId, membership.id, dto.note || 'Acknowledged by operator']
      );

      return { id: incidentId, status: IncidentStatus.ACKNOWLEDGED };
    });
  }

  async resolve(
    membership: AuthenticatedMembership,
    incidentId: string,
    dto: ResolveIncidentDto
  ) {
    return this.db.withTransaction(async (client) => {
      const incRes = await client.query(
        `SELECT id, status FROM incidents 
         WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [incidentId, membership.organizationId]
      );

      if (incRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident not found' });
      }

      const incident = incRes.rows[0];
      if (incident.status === IncidentStatus.RESOLVED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Incident is already resolved',
        });
      }

      await client.query(
        `UPDATE incidents
         SET status = 'resolved', resolved_at = now(), updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [incidentId, membership.organizationId]
      );

      await client.query(
        `INSERT INTO incident_events (
           organization_id, incident_id, actor_membership_id,
           event_type, from_status, to_status, note
         ) VALUES ($1, $2, $3, 'resolved', $4, 'resolved', $5)`,
        [membership.organizationId, incidentId, membership.id, incident.status, dto.note.trim()]
      );

      return { id: incidentId, status: IncidentStatus.RESOLVED, resolvedAt: new Date().toISOString() };
    });
  }

  async reopen(
    membership: AuthenticatedMembership,
    incidentId: string,
    dto: ReopenIncidentDto
  ) {
    return this.db.withTransaction(async (client) => {
      const incRes = await client.query(
        `SELECT id, status FROM incidents 
         WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [incidentId, membership.organizationId]
      );

      if (incRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Incident not found' });
      }

      const incident = incRes.rows[0];
      if (incident.status !== IncidentStatus.RESOLVED) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Only resolved incidents can be reopened',
        });
      }

      await client.query(
        `UPDATE incidents
         SET status = 'open', resolved_at = NULL, updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [incidentId, membership.organizationId]
      );

      await client.query(
        `INSERT INTO incident_events (
           organization_id, incident_id, actor_membership_id,
           event_type, from_status, to_status, note
         ) VALUES ($1, $2, $3, 'reopened', 'resolved', 'open', $4)`,
        [membership.organizationId, incidentId, membership.id, dto.reason.trim()]
      );

      return { id: incidentId, status: IncidentStatus.OPEN };
    });
  }
}

