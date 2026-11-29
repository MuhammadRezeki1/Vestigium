import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database.service.js';
import { FleetGateway } from '../ws/fleet.gateway.js';
import {
  EndTripDto,
  TripEndReason,
  RoleCode,
} from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';

@Injectable()
export class TripsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: FleetGateway
  ) {}

  async getCurrentDriverTrip(membership: AuthenticatedMembership) {
    const result = await this.db.query(
      `SELECT t.id AS trip_id, t.ended_at, da.job_id, da.vehicle_id,
              j.reference_no, j.title, v.code AS vehicle_code
       FROM trips t
       JOIN dispatch_assignments da
         ON da.id = t.assignment_id AND da.organization_id = t.organization_id
       JOIN jobs j ON j.id = da.job_id AND j.organization_id = t.organization_id
       JOIN vehicles v ON v.id = t.vehicle_id AND v.organization_id = t.organization_id
       WHERE t.organization_id = $1 AND t.driver_membership_id = $2
         AND (
           (t.ended_at IS NULL AND da.status = 'in_progress')
           OR (t.ended_at >= now() - interval '15 minutes' AND da.status IN ('completed', 'canceled'))
         )
       ORDER BY (t.ended_at IS NULL) DESC, t.started_at DESC
       LIMIT 1`,
      [membership.organizationId, membership.id]
    );
    if (!result.rowCount) return { activeTrip: null, endedTrip: null };
    const row = result.rows[0];
    if (row.ended_at) {
      return {
        activeTrip: null,
        endedTrip: {
          tripId: row.trip_id,
          jobId: row.job_id,
          jobReference: row.reference_no,
          tripEndedAt: row.ended_at,
        },
      };
    }
    return {
      activeTrip: {
        tripId: row.trip_id,
        jobId: row.job_id,
        jobReference: row.reference_no,
        jobTitle: row.title,
        vehicleId: row.vehicle_id,
        vehicleCode: row.vehicle_code,
      },
      endedTrip: null,
    };
  }

  async endTrip(
    membership: AuthenticatedMembership,
    tripId: string,
    dto: EndTripDto
  ) {
    const result = await this.db.withTransaction(async (client) => {
      // 1. Lock trip
      const tripRes = await client.query(
        `SELECT 
           t.id, t.assignment_id, t.vehicle_id, t.driver_membership_id,
           t.started_at, t.ended_at,
           da.job_id
         FROM trips t
         JOIN dispatch_assignments da ON t.assignment_id = da.id
         WHERE t.id = $1 AND t.organization_id = $2
         FOR UPDATE`,
        [tripId, membership.organizationId]
      );

      if (tripRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Trip not found' });
      }

      const trip = tripRes.rows[0];

      if (trip.ended_at !== null) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: 'Trip has already ended',
        });
      }

      // Check driver authorization
      if (membership.roleCode === RoleCode.DRIVER && trip.driver_membership_id !== membership.id) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You can only end your own trips',
        });
      }

      // 2. Validate stops if ending normally
      const pendingStopsRes = await client.query(
        `SELECT count(*) 
         FROM job_stops 
         WHERE job_id = $1 AND organization_id = $2 AND status != 'completed'`,
        [trip.job_id, membership.organizationId]
      );

      const pendingCount = Number(pendingStopsRes.rows[0].count);

      if (dto.endReason === TripEndReason.COMPLETED && pendingCount > 0) {
        throw new UnprocessableEntityException({
          code: 'INVALID_STATE',
          message: `Cannot complete trip: ${pendingCount} stop(s) are not yet completed. Use aborted if terminating early.`,
        });
      }

      // 3. If aborted, record an incident with explicit manual type_detail.
      if (dto.endReason === TripEndReason.ABORTED) {
        const rawDesc = dto.incidentDescription?.trim();
        if (!rawDesc || rawDesc.length < 3) {
          throw new UnprocessableEntityException({
            code: 'INVALID_STATE',
            message: 'incidentDescription (min 3 characters) is required when aborting a trip',
          });
        }

        const typeDetail = `Trip dibatalkan: ${rawDesc}`.slice(0, 120);

        const incidentRes = await client.query(
          `INSERT INTO incidents (
             organization_id, job_id, type, type_detail, severity, status, description, reported_by_membership_id
           ) VALUES ($1, $2, 'manual', $3, 'medium', 'open', $4, $5)
           RETURNING id`,
          [membership.organizationId, trip.job_id, typeDetail, rawDesc, membership.id]
        );

        await client.query(
          `INSERT INTO incident_events (
             organization_id, incident_id, actor_membership_id,
             event_type, from_status, to_status, note
           ) VALUES ($1, $2, $3, 'opened', NULL, 'open', $4)`,
          [membership.organizationId, incidentRes.rows[0].id, membership.id, rawDesc]
        );
      }

      // 4. Update trip
      await client.query(
        `UPDATE trips
         SET ended_at = now(), end_reason = $1, updated_at = now()
         WHERE id = $2 AND organization_id = $3`,
        [dto.endReason, tripId, membership.organizationId]
      );

      // 5. Update assignment
      const newAssignStatus = dto.endReason === TripEndReason.COMPLETED ? 'completed' : 'canceled';
      const cancelReason =
        newAssignStatus === 'canceled'
          ? `Trip dihentikan: ${dto.incidentDescription?.trim() || 'tanpa keterangan'}`.slice(0, 500)
          : null;

      await client.query(
        `UPDATE dispatch_assignments
         SET status = $1, cancel_reason = COALESCE($2, cancel_reason), closed_at = now(), updated_at = now()
         WHERE id = $3 AND organization_id = $4`,
        [newAssignStatus, cancelReason, trip.assignment_id, membership.organizationId]
      );

      await client.query(
        `INSERT INTO assignment_events (
           organization_id, assignment_id, actor_membership_id,
           event_type, from_status, to_status, reason
         ) VALUES ($1, $2, $3, 'ended', 'in_progress', $4, $5)`,
        [
          membership.organizationId,
          trip.assignment_id,
          membership.id,
          newAssignStatus,
          cancelReason,
        ]
      );

      // 6. Update vehicle status -> available
      await client.query(
        `UPDATE vehicles
         SET status = 'available', updated_at = now()
         WHERE id = $1 AND organization_id = $2`,
        [trip.vehicle_id, membership.organizationId]
      );

      // 7. Update job status. Trip aborted mengembalikan job ke scheduled agar
      // operator dapat reassign setelah insiden ditangani.
      if (dto.endReason === TripEndReason.COMPLETED) {
        await client.query(
          `UPDATE jobs
           SET status = 'completed', completed_at = now(), version = version + 1, updated_at = now()
           WHERE id = $1 AND organization_id = $2`,
          [trip.job_id, membership.organizationId]
        );
      } else {
        await client.query(
          `UPDATE jobs
           SET status = 'scheduled', completed_at = NULL, version = version + 1, updated_at = now()
           WHERE id = $1 AND organization_id = $2
             AND status NOT IN ('completed','canceled')`,
          [trip.job_id, membership.organizationId]
        );
      }

      return {
        id: tripId,
        endedAt: new Date().toISOString(),
        endReason: dto.endReason,
        jobId: trip.job_id,
        jobStatus:
          dto.endReason === TripEndReason.COMPLETED ? 'completed' : 'scheduled',
      };
    });

    this.gateway.broadcastJobStatus(membership.organizationId, {
      jobId: result.jobId,
      organizationId: membership.organizationId,
      status: result.jobStatus,
      updatedAt: result.endedAt,
    });

    return result;
  }

  async getTrack(
    membership: AuthenticatedMembership,
    tripId: string,
    query: { from?: string; to?: string }
  ) {
    // Check trip existence and tenant
    const tripRes = await this.db.query(
      `SELECT t.id, t.driver_membership_id, t.started_at, t.ended_at, v.code AS vehicle_code
       FROM trips t
       JOIN vehicles v ON t.vehicle_id = v.id
       WHERE t.id = $1 AND t.organization_id = $2`,
      [tripId, membership.organizationId]
    );

    if (tripRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Trip not found' });
    }

    const trip = tripRes.rows[0];

    if (membership.roleCode === RoleCode.DRIVER && trip.driver_membership_id !== membership.id) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
    }

    const conditions = ['trip_id = $1', 'organization_id = $2'];
    const params: any[] = [tripId, membership.organizationId];

    if (query.from) {
      params.push(query.from);
      conditions.push(`captured_at >= $${params.length}`);
    }

    if (query.to) {
      params.push(query.to);
      conditions.push(`captured_at <= $${params.length}`);
    }

    const pointsRes = await this.db.query(
      `SELECT 
         id, sample_id, 
         ST_Y(position::geometry) AS latitude,
         ST_X(position::geometry) AS longitude,
         accuracy_m, captured_at, received_at, speed_mps
       FROM gps_points
       WHERE ${conditions.join(' AND ')}
       ORDER BY captured_at ASC
       LIMIT 5000`,
      params
    );

    const coordinates = pointsRes.rows.map((p: any) => [
      Number(p.longitude),
      Number(p.latitude),
    ]);

    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates,
          },
          properties: {
            tripId: trip.id,
            vehicleCode: trip.vehicle_code,
            pointCount: pointsRes.rowCount,
            startedAt: trip.started_at,
            endedAt: trip.ended_at,
          },
        },
      ],
      points: pointsRes.rows.map((p: any) => ({
        id: p.id,
        sampleId: p.sample_id,
        latitude: Number(p.latitude),
        longitude: Number(p.longitude),
        accuracyM: Number(p.accuracy_m),
        capturedAt: p.captured_at,
        receivedAt: p.received_at,
        speedMps: p.speed_mps !== null ? Number(p.speed_mps) : null,
      })),
    };
  }
}
