import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  UnprocessableEntityException,
  BadRequestException,
} from '@nestjs/common';
import crypto from 'crypto';
import { DatabaseService } from '../../common/database.service.js';
import { StorageService } from '../../common/storage.service.js';
import { FleetGateway } from '../ws/fleet.gateway.js';
import {
  CreateStopEventDto,
  CreateProofIntentDto,
  StopEventType,
  StopStatus,
  RoleCode,
} from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';
import { incidentMediaMatchesMime } from '../incidents/incident-media.js';

const PROOF_UPLOAD_TTL_MS = 30 * 60 * 1000;
const PROOF_MAX_BYTES = 10 * 1024 * 1024;

@Injectable()
export class StopsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly gateway: FleetGateway
  ) {}

  async createEvent(
    membership: AuthenticatedMembership,
    stopId: string,
    dto: CreateStopEventDto
  ) {
    let jobCompleted = false;
    let jobId = '';

    const result = await this.db.withTransaction(async (client) => {
      let activeTripId: string | null = null;
      let arrivalGpsPointId: string | null = null;
      // 1. Lock stop dan job. Assignment aktif dimuat terpisah agar driver
      // hanya dapat menulis pada assignment yang benar-benar berjalan.
      const stopRes = await client.query(
        `SELECT
           js.id, js.job_id, js.sequence_no, js.stop_type, js.status,
           j.status AS job_status
         FROM job_stops js
         JOIN jobs j ON js.job_id = j.id
         WHERE js.id = $1 AND js.organization_id = $2
         FOR UPDATE OF js, j`,
        [stopId, membership.organizationId]
      );

      if (stopRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Stop not found' });
      }

      const stop = stopRes.rows[0];
      jobId = stop.job_id;

      if (membership.roleCode === RoleCode.DRIVER) {
        const assignmentRes = await client.query(
          `SELECT da.id, da.status, da.driver_membership_id, t.id AS trip_id
           FROM dispatch_assignments da
           LEFT JOIN trips t
             ON t.assignment_id = da.id
            AND t.organization_id = da.organization_id
            AND t.ended_at IS NULL
           WHERE da.organization_id = $1
             AND da.job_id = $2
             AND da.driver_membership_id = $3
             AND da.status = 'in_progress'
           FOR UPDATE OF da`,
          [membership.organizationId, stop.job_id, membership.id]
        );

        if (assignmentRes.rowCount === 0) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'You can only record events on your own in-progress assignment',
          });
        }

        if (!assignmentRes.rows[0].trip_id) {
          throw new UnprocessableEntityException({
            code: 'INVALID_STATE',
            message: 'Trip must be started before recording stop events',
          });
        }
        activeTripId = assignmentRes.rows[0].trip_id;
      }

      // Deduplikasi permanen berdasarkan UUID klien.
      const existingEvent = await client.query(
        `SELECT id, event_type, occurred_at
         FROM stop_events
         WHERE stop_id = $1 AND client_event_id = $2 AND organization_id = $3`,
        [stopId, dto.clientEventId, membership.organizationId]
      );

      if (existingEvent.rowCount && existingEvent.rowCount > 0) {
        return {
          id: existingEvent.rows[0].id,
          stopId,
          eventType: existingEvent.rows[0].event_type,
          occurredAt: existingEvent.rows[0].occurred_at,
          deduplicated: true,
        };
      }

      // Urutan stop: stop sebelumnya harus sudah final sebelum lanjut.
      const previousPending = await client.query(
        `SELECT count(*)::int AS pending
         FROM job_stops
         WHERE job_id = $1 AND organization_id = $2
           AND sequence_no < $3
           AND status NOT IN ('completed','failed')`,
        [stop.job_id, membership.organizationId, stop.sequence_no]
      );

      if (Number(previousPending.rows[0].pending) > 0) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Previous stops must be completed or failed before updating this stop',
        });
      }

      if (stop.status === StopStatus.COMPLETED || stop.status === StopStatus.FAILED) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: `Stop is already ${stop.status}`,
        });
      }

      if (
        (dto.eventType === StopEventType.COMPLETED || dto.eventType === StopEventType.FAILED) &&
        stop.status !== StopStatus.ARRIVED
      ) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Stop must be marked arrived before it can be completed or failed',
        });
      }

      if (dto.eventType === StopEventType.FAILED && (!dto.failureReason || !dto.failureReason.trim())) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'failureReason is required when marking stop as failed',
        });
      }

      // Arrival is authorized from the newest GPS sample accepted by this
      // trip, never from coordinates supplied with the event request.
      if (dto.eventType === StopEventType.ARRIVED) {
        const gpsRes = await client.query(
          `SELECT gp.id, gp.accuracy_m,
                  gp.captured_at BETWEEN now() - interval '60 seconds' AND now() + interval '5 seconds' AS captured_fresh,
                  gp.received_at >= now() - interval '60 seconds' AS received_fresh,
                  ST_Distance(gp.position, js.location) AS distance_m
           FROM gps_points gp
           JOIN job_stops js ON js.id = $2 AND js.organization_id = gp.organization_id
           WHERE gp.trip_id = $1 AND gp.organization_id = $3
           ORDER BY gp.captured_at DESC, gp.received_at DESC
           LIMIT 1`,
          [activeTripId, stopId, membership.organizationId]
        );
        if (!gpsRes.rowCount) {
          throw new UnprocessableEntityException({ code: 'GPS_REQUIRED', message: 'Wait for a GPS point accepted by the server before arriving' });
        }
        const fix = gpsRes.rows[0];
        if (!fix.captured_fresh || !fix.received_fresh) {
          throw new UnprocessableEntityException({ code: 'GPS_STALE', message: 'The latest accepted GPS point is older than 60 seconds' });
        }
        if (!Number.isFinite(Number(fix.accuracy_m)) || Number(fix.accuracy_m) > 50) {
          throw new UnprocessableEntityException({ code: 'GPS_INACCURATE', message: 'GPS accuracy must be within 50 metres' });
        }
        if (!Number.isFinite(Number(fix.distance_m)) || Number(fix.distance_m) > 100) {
          throw new UnprocessableEntityException({ code: 'OUTSIDE_STOP_RADIUS', message: 'The accepted GPS point is more than 100 metres from this stop' });
        }
        arrivalGpsPointId = fix.id;
      }

      let verifiedUpload: any = null;

      if (dto.eventType === StopEventType.COMPLETED && dto.uploadId) {
        const uploadRes = await client.query(
          `SELECT id, storage_key, mime_type, actual_size_bytes, actual_checksum_sha256,
                  status, stop_id, actor_membership_id, expires_at
           FROM proof_uploads
           WHERE id = $1 AND organization_id = $2
           FOR UPDATE`,
          [dto.uploadId, membership.organizationId]
        );

        if (uploadRes.rowCount === 0) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Proof upload not found' });
        }

        verifiedUpload = uploadRes.rows[0];

        if (verifiedUpload.stop_id !== stopId) {
          throw new UnprocessableEntityException({
            code: 'INVALID_STATE',
            message: 'Proof upload belongs to a different stop',
          });
        }

        if (
          membership.roleCode === RoleCode.DRIVER &&
          verifiedUpload.actor_membership_id !== membership.id
        ) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: 'Proof upload belongs to another driver',
          });
        }

        if (verifiedUpload.status !== 'verified') {
          throw new UnprocessableEntityException({
            code: 'INVALID_STATE',
            message: 'Proof upload must be verified before completing the stop',
          });
        }
      }

      // Dropoff wajib memiliki bukti terverifikasi.
      if (
        dto.eventType === StopEventType.COMPLETED &&
        stop.stop_type === 'dropoff' &&
        !dto.uploadId
      ) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'A verified photo proof (uploadId) is required to complete a dropoff stop',
        });
      }

      if (dto.uploadId && dto.eventType !== StopEventType.COMPLETED) {
        throw new BadRequestException({
          code: 'BAD_REQUEST',
          message: 'uploadId is only accepted for completed events',
        });
      }

      // Insert stop event
      const insertParams: any[] = [
        membership.organizationId,
        stopId,
        membership.id,
        dto.eventType,
        dto.occurredAt,
        dto.note || null,
        dto.recipientName || null,
        dto.failureReason || null,
        dto.clientEventId,
      ];

      let positionSql = 'NULL';
      if (arrivalGpsPointId) {
        positionSql = '(SELECT position FROM gps_points WHERE id = $10 AND organization_id = $1)';
        insertParams.push(arrivalGpsPointId);
      } else if (
        dto.latitude !== undefined &&
        dto.latitude !== null &&
        dto.longitude !== undefined &&
        dto.longitude !== null
      ) {
        positionSql = 'ST_SetSRID(ST_MakePoint($10, $11), 4326)::geography';
        insertParams.push(dto.longitude, dto.latitude);
      }

      const eventRes = await client.query(
        `INSERT INTO stop_events (
           organization_id, stop_id, actor_membership_id, event_type,
           occurred_at, note, recipient_name, failure_reason,
           client_event_id, position
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, ${positionSql}
         )
         RETURNING id, event_type, occurred_at`,
        insertParams
      );

      const event = eventRes.rows[0];

      let proofFileId: string | null = null;

      if (verifiedUpload) {
        const proofRes = await client.query(
          `INSERT INTO proof_files (
             organization_id, stop_event_id, storage_key,
             mime_type, size_bytes, checksum_sha256, proof_upload_id
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            membership.organizationId,
            event.id,
            verifiedUpload.storage_key,
            verifiedUpload.mime_type,
            Number(verifiedUpload.actual_size_bytes),
            verifiedUpload.actual_checksum_sha256,
            verifiedUpload.id,
          ]
        );

        proofFileId = proofRes.rows[0].id;

        await client.query(
          `UPDATE proof_uploads
           SET status = 'attached', updated_at = now()
           WHERE id = $1 AND organization_id = $2`,
          [verifiedUpload.id, membership.organizationId]
        );
      }

      const newStatus =
        dto.eventType === StopEventType.COMPLETED
          ? StopStatus.COMPLETED
          : dto.eventType === StopEventType.FAILED
          ? StopStatus.FAILED
          : StopStatus.ARRIVED;

      await client.query(
        `UPDATE job_stops
         SET status = $1, updated_at = now()
         WHERE id = $2 AND organization_id = $3`,
        [newStatus, stopId, membership.organizationId]
      );

      if (dto.eventType === StopEventType.COMPLETED) {
        const remainingRes = await client.query(
          `SELECT count(*)::int AS remaining
           FROM job_stops
           WHERE job_id = $1 AND organization_id = $2 AND status != 'completed'`,
          [stop.job_id, membership.organizationId]
        );

        if (Number(remainingRes.rows[0].remaining) === 0) {
          await client.query(
            `UPDATE jobs
             SET status = 'completed', completed_at = now(), version = version + 1, updated_at = now()
             WHERE id = $1 AND organization_id = $2`,
            [stop.job_id, membership.organizationId]
          );
          jobCompleted = true;
        }
      }

      return {
        id: event.id,
        stopId,
        eventType: event.event_type,
        occurredAt: event.occurred_at,
        stopStatus: newStatus,
        proofFileId,
      };
    });

    if (jobCompleted) {
      this.gateway.broadcastJobStatus(membership.organizationId, {
        jobId,
        organizationId: membership.organizationId,
        status: 'completed',
        updatedAt: new Date().toISOString(),
      });
    }

    return result;
  }

  /**
   * Langkah 1: buat upload intent. Endpoint lama `/stop-events/:id/proof-files`
   * tetap dipertahankan agar sesuai kontrak, dan sekarang mengembalikan uploadId.
   */
  async createUploadIntent(
    membership: AuthenticatedMembership,
    stopEventId: string,
    dto: CreateProofIntentDto
  ) {
    const eventRes = await this.db.query(
      `SELECT se.id, se.stop_id, se.organization_id, se.actor_membership_id
       FROM stop_events se
       WHERE se.id = $1 AND se.organization_id = $2`,
      [stopEventId, membership.organizationId]
    );

    if (eventRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Stop event not found' });
    }

    const event = eventRes.rows[0];

    if (
      membership.roleCode === RoleCode.DRIVER &&
      event.actor_membership_id !== membership.id
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You can only upload proof for your own stop events',
      });
    }

    return this.insertUploadIntent(membership, event.stop_id, stopEventId, dto);
  }

  /**
   * Varian yang mengikat intent langsung ke stop (berguna bila event arrived
   * sudah ada tetapi klien belum menyimpan ID-nya).
   */
  async createUploadIntentForStop(
    membership: AuthenticatedMembership,
    stopId: string,
    dto: CreateProofIntentDto
  ) {
    const stopRes = await this.db.query(
      `SELECT js.id, js.job_id
       FROM job_stops js
       WHERE js.id = $1 AND js.organization_id = $2`,
      [stopId, membership.organizationId]
    );

    if (stopRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Stop not found' });
    }

    const arrived = await this.db.query(
      `SELECT id FROM stop_events
       WHERE stop_id = $1 AND organization_id = $2 AND event_type = 'arrived'
       ORDER BY occurred_at DESC LIMIT 1`,
      [stopId, membership.organizationId]
    );

    return this.insertUploadIntent(
      membership,
      stopId,
      arrived.rowCount ? arrived.rows[0].id : null,
      dto
    );
  }

  private async insertUploadIntent(
    membership: AuthenticatedMembership,
    stopId: string,
    stopEventId: string | null,
    dto: CreateProofIntentDto
  ) {
    if (dto.sizeBytes > PROOF_MAX_BYTES) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Proof file exceeds maximum size',
      });
    }

    const extension =
      dto.mimeType === 'image/png' ? 'png' : dto.mimeType === 'image/webp' ? 'webp' : 'jpg';

    const uploadId = crypto.randomUUID();
    const storageKey = `proofs/${membership.organizationId}/${stopId}/${uploadId}.${extension}`;
    const expiresAt = new Date(Date.now() + PROOF_UPLOAD_TTL_MS);

    await this.db.query(
      `INSERT INTO proof_uploads (
         id, organization_id, stop_id, stop_event_id, actor_membership_id,
         storage_key, mime_type, declared_size_bytes, declared_checksum_sha256, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        uploadId,
        membership.organizationId,
        stopId,
        stopEventId,
        membership.id,
        storageKey,
        dto.mimeType,
        dto.sizeBytes,
        dto.checksumSha256,
        expiresAt.toISOString(),
      ]
    );

    return {
      uploadId,
      storageKey,
      uploadUrl: `/api/v1/proof-uploads/${uploadId}/content`,
      expiresAt: expiresAt.toISOString(),
      requiredHeaders: { 'Content-Type': dto.mimeType },
      maxSizeBytes: PROOF_MAX_BYTES,
    };
  }

  /**
   * Langkah 2: terima byte objek melalui API terautentikasi lalu simpan privat
   * ke object storage. Klien tidak pernah memperoleh kredensial storage.
   */
  async uploadContent(
    membership: AuthenticatedMembership,
    uploadId: string,
    body: Buffer,
    contentType: string | undefined
  ) {
    const uploadRes = await this.db.query(
      `SELECT id, organization_id, actor_membership_id, storage_key, mime_type,
              declared_size_bytes, declared_checksum_sha256, status, expires_at
       FROM proof_uploads
       WHERE id = $1 AND organization_id = $2`,
      [uploadId, membership.organizationId]
    );

    if (uploadRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Proof upload not found' });
    }

    const upload = uploadRes.rows[0];

    if (membership.roleCode === RoleCode.DRIVER && upload.actor_membership_id !== membership.id) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Proof upload belongs to another driver',
      });
    }

    if (upload.status === 'attached' || upload.status === 'verified') {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'Proof upload has already been finalized',
      });
    }

    if (new Date(upload.expires_at).getTime() < Date.now()) {
      await this.db.query(
        `UPDATE proof_uploads SET status = 'expired', updated_at = now() WHERE id = $1`,
        [uploadId]
      );
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Proof upload intent has expired',
      });
    }

    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new BadRequestException({ code: 'BAD_REQUEST', message: 'Empty upload body' });
    }

    if (body.length > Number(upload.declared_size_bytes)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Uploaded file is larger than declared size',
      });
    }

    if (contentType && contentType.split(';')[0] !== upload.mime_type) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: `Content-Type must be ${upload.mime_type}`,
      });
    }

    if (!incidentMediaMatchesMime(body, upload.mime_type)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_FILE',
        message: 'File signature does not match an allowed image format',
      });
    }

    const checksum = crypto.createHash('sha256').update(body).digest('hex');
    if (checksum !== upload.declared_checksum_sha256) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Checksum does not match declared SHA-256',
      });
    }

    await this.storage.putObject(upload.storage_key, body, upload.mime_type, {
      'sha256': checksum,
      'upload-id': upload.id,
    });

    await this.db.query(
      `UPDATE proof_uploads
       SET status = 'uploaded', actual_size_bytes = $1, actual_checksum_sha256 = $2, updated_at = now()
       WHERE id = $3 AND organization_id = $4`,
      [body.length, checksum, uploadId, membership.organizationId]
    );

    return {
      uploadId,
      status: 'uploaded',
      sizeBytes: body.length,
      checksumSha256: checksum,
    };
  }

  /**
   * Langkah 3: konfirmasi metadata objek di storage sebelum boleh dipakai
   * untuk menyelesaikan stop.
   */
  async confirmUpload(membership: AuthenticatedMembership, uploadId: string) {
    const uploadRes = await this.db.query(
      `SELECT id, organization_id, actor_membership_id, storage_key, mime_type,
              declared_size_bytes, actual_size_bytes, actual_checksum_sha256, status
       FROM proof_uploads
       WHERE id = $1 AND organization_id = $2`,
      [uploadId, membership.organizationId]
    );

    if (uploadRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Proof upload not found' });
    }

    const upload = uploadRes.rows[0];

    if (membership.roleCode === RoleCode.DRIVER && upload.actor_membership_id !== membership.id) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Proof upload belongs to another driver',
      });
    }

    if (upload.status === 'verified' || upload.status === 'attached') {
      return { uploadId, status: upload.status };
    }

    if (upload.status !== 'uploaded') {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Proof content has not been uploaded yet',
      });
    }

    const head = await this.storage.headObject(upload.storage_key);
    if (!head) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Uploaded object was not found in private storage',
      });
    }

    if (Number(head.ContentLength || 0) !== Number(upload.actual_size_bytes)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Stored object size does not match uploaded metadata',
      });
    }

    const storedChecksum = head.Metadata?.['sha256'];
    if (storedChecksum && storedChecksum !== upload.actual_checksum_sha256) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Stored object checksum does not match metadata',
      });
    }

    if (head.ContentType && head.ContentType !== upload.mime_type) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Stored object content type does not match declared type',
      });
    }

    await this.db.query(
      `UPDATE proof_uploads
       SET status = 'verified', verified_at = now(), updated_at = now()
       WHERE id = $1 AND organization_id = $2`,
      [uploadId, membership.organizationId]
    );

    return { uploadId, status: 'verified' };
  }

  async downloadProof(membership: AuthenticatedMembership, proofFileId: string) {
    const proofRes = await this.db.query(
      `SELECT pf.id, pf.storage_key, pf.mime_type, pf.size_bytes, pf.checksum_sha256,
              se.id AS event_id, se.actor_membership_id,
              js.job_id, da.driver_membership_id
       FROM proof_files pf
       JOIN stop_events se
         ON pf.stop_event_id = se.id AND se.organization_id = pf.organization_id
       JOIN job_stops js
         ON se.stop_id = js.id AND js.organization_id = se.organization_id
       LEFT JOIN LATERAL (
         SELECT da.driver_membership_id
         FROM dispatch_assignments da
         WHERE da.job_id = js.job_id
           AND da.organization_id = pf.organization_id
         ORDER BY (da.status IN ('assigned','accepted','in_progress')) DESC, da.assigned_at DESC
         LIMIT 1
       ) da ON TRUE
       WHERE pf.id = $1 AND pf.organization_id = $2`,
      [proofFileId, membership.organizationId]
    );

    if (proofRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Proof file not found' });
    }

    const proof = proofRes.rows[0];

    if (membership.roleCode === RoleCode.DRIVER) {
      if (
        proof.driver_membership_id !== membership.id &&
        proof.actor_membership_id !== membership.id
      ) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Proof file not found' });
      }
    } else if (membership.roleCode === RoleCode.VIEWER) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Viewer tidak memiliki izin mengunduh bukti foto',
      });
    }

    const object = await this.storage.getObject(proof.storage_key);
    if (!object || !object.Body) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Proof object not found in storage' });
    }

    return {
      body: object.Body as any,
      contentType: proof.mime_type,
      sizeBytes: Number(proof.size_bytes),
      filename: `proof-${proof.id}`,
    };
  }
}
