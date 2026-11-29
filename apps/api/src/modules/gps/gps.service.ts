import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database.service.js';
import { FleetGateway } from '../ws/fleet.gateway.js';
import {
  GpsBatchDto,
  GpsSampleResultDto,
  FreshnessStatus,
  RoleCode,
} from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';

interface AcceptedPointEvent {
  organizationId: string;
  vehicleId: string;
  tripId: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  capturedAt: string;
  receivedAt: string;
}

interface GeofenceEvent {
  organizationId: string;
  geofenceId: string;
  geofenceName: string;
  tripId: string;
  eventType: 'entered' | 'exited';
  occurredAt: string;
}

@Injectable()
export class GpsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: FleetGateway
  ) {}

  async ingestBatch(
    membership: AuthenticatedMembership,
    tripId: string,
    dto: GpsBatchDto
  ): Promise<{ samples: GpsSampleResultDto[] }> {
    const events: AcceptedPointEvent[] = [];
    const geofenceEvents: GeofenceEvent[] = [];

    const samples = await this.db.withTransaction(async (client) => {
      // Lock trip supaya end-trip tidak berlomba dengan ingest batch ini.
      const tripRes = await client.query(
        `SELECT t.id, t.vehicle_id, t.driver_membership_id, t.started_at, t.ended_at
         FROM trips t
         WHERE t.id = $1 AND t.organization_id = $2
         FOR UPDATE`,
        [tripId, membership.organizationId]
      );

      if (tripRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Trip not found' });
      }

      const trip = tripRes.rows[0];

      if (membership.roleCode === RoleCode.DRIVER && trip.driver_membership_id !== membership.id) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: "You cannot submit GPS points for another driver's trip",
        });
      }

      const now = Date.now();
      const maxFuture = now + 5 * 60 * 1000; // 5 minutes in future
      const maxPast = now - 24 * 3600 * 1000; // 24 hours in past
      const startedAtMs = new Date(trip.started_at).getTime();
      // Toleransi titik tertunda setelah trip berakhir (kebijakan awal 5 menit).
      const endedAtMs = trip.ended_at ? new Date(trip.ended_at).getTime() + 5 * 60 * 1000 : null;

      const results: GpsSampleResultDto[] = [];

      for (const sample of dto.samples) {
        const capturedTime = new Date(sample.capturedAt).getTime();

        if (isNaN(capturedTime) || capturedTime > maxFuture || capturedTime < maxPast) {
          results.push({
            sampleId: sample.sampleId,
            status: 'rejected',
            reason: 'Timestamp exceeds future/past tolerance boundary',
          });
          continue;
        }

        if (capturedTime < startedAtMs - 5 * 60 * 1000) {
          results.push({
            sampleId: sample.sampleId,
            status: 'rejected',
            reason: 'Captured time precedes trip start tolerance',
          });
          continue;
        }

        if (endedAtMs !== null && capturedTime > endedAtMs) {
          results.push({
            sampleId: sample.sampleId,
            status: 'rejected',
            reason: 'Captured time is after trip end tolerance',
          });
          continue;
        }

        if (
          sample.latitude < -90 ||
          sample.latitude > 90 ||
          sample.longitude < -180 ||
          sample.longitude > 180
        ) {
          results.push({
            sampleId: sample.sampleId,
            status: 'rejected',
            reason: 'Latitude or longitude outside valid geographic range',
          });
          continue;
        }

        if (sample.accuracyM < 0 || sample.accuracyM > 1000) {
          results.push({
            sampleId: sample.sampleId,
            status: 'rejected',
            reason: 'Accuracy must be between 0 and 1000 meters',
          });
          continue;
        }

        const insertRes = await client.query(
          `INSERT INTO gps_points (
             organization_id, trip_id, sample_id,
             position, accuracy_m, captured_at, speed_mps
           ) VALUES (
             $1, $2, $3,
             ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography,
             $6, $7, $8
           )
           ON CONFLICT (trip_id, sample_id) DO NOTHING
           RETURNING id, captured_at, received_at`,
          [
            membership.organizationId,
            tripId,
            sample.sampleId,
            sample.longitude,
            sample.latitude,
            sample.accuracyM,
            sample.capturedAt,
            sample.speedMps !== undefined && sample.speedMps !== null ? sample.speedMps : null,
          ]
        );

        if (insertRes.rowCount === 0) {
          results.push({ sampleId: sample.sampleId, status: 'duplicate' });
          continue;
        }

        results.push({ sampleId: sample.sampleId, status: 'accepted' });

        const inserted = insertRes.rows[0];
        const receivedAtIso = new Date(inserted.received_at).toISOString();
        const capturedAtIso = new Date(inserted.captured_at).toISOString();

        events.push({
          organizationId: membership.organizationId,
          vehicleId: trip.vehicle_id,
          tripId,
          latitude: sample.latitude,
          longitude: sample.longitude,
          accuracyM: sample.accuracyM,
          capturedAt: capturedAtIso,
          receivedAt: receivedAtIso,
        });

        const fences = await this.evaluateGeofences(
          client,
          membership.organizationId,
          tripId,
          inserted.id,
          sample.latitude,
          sample.longitude,
          capturedAtIso
        );
        geofenceEvents.push(...fences);
      }

      return results;
    });

    // Event hanya diterbitkan setelah transaksi DB commit berhasil.
    for (const event of events) {
      this.gateway.broadcastVehiclePosition(event.organizationId, {
        vehicleId: event.vehicleId,
        tripId: event.tripId,
        latitude: event.latitude,
        longitude: event.longitude,
        accuracyM: event.accuracyM,
        capturedAt: event.capturedAt,
        receivedAt: event.receivedAt,
        freshnessStatus: FreshnessStatus.FRESH,
      });
    }

    for (const event of geofenceEvents) {
      this.gateway.broadcastGeofence(event.organizationId, {
        geofenceId: event.geofenceId,
        geofenceName: event.geofenceName,
        tripId: event.tripId,
        eventType: event.eventType,
        occurredAt: event.occurredAt,
      });
    }

    return { samples };
  }

  /**
   * Evaluasi geofence dengan mitigasi jitter: transisi hanya terjadi bila
   * status inside/outside berbeda dari titik GPS sebelumnya pada trip yang sama.
   */
  private async evaluateGeofences(
    client: any,
    organizationId: string,
    tripId: string,
    gpsPointId: string,
    latitude: number,
    longitude: number,
    capturedAt: string
  ): Promise<GeofenceEvent[]> {
    const res = await client.query(
      `WITH prev_point AS (
         SELECT position,
                captured_at,
                id
         FROM gps_points
         WHERE organization_id = $1
           AND trip_id = $2
           AND (captured_at < $3::timestamptz
                OR (captured_at = $3::timestamptz AND id <> $4::uuid))
         ORDER BY captured_at DESC, received_at DESC, id DESC
         LIMIT 1
       ),
       current_flags AS (
         SELECT g.id, g.name,
                ST_Contains(
                  g.area,
                  ST_SetSRID(ST_MakePoint($5, $6), 4326)
                ) AS inside,
                CASE WHEN pp.position IS NULL THEN NULL
                     ELSE ST_Contains(g.area, pp.position::geometry)
                END AS prev_inside
         FROM geofences g
         LEFT JOIN prev_point pp ON TRUE
         WHERE g.organization_id = $1 AND g.is_active = true
       )
       SELECT cf.id, cf.name, cf.inside, cf.prev_inside,
              (SELECT ge.event_type
                 FROM geofence_events ge
                WHERE ge.geofence_id = cf.id AND ge.organization_id = $1
                ORDER BY ge.occurred_at DESC, ge.created_at DESC
                LIMIT 1) AS last_event
       FROM current_flags cf`,
      [organizationId, tripId, capturedAt, gpsPointId, longitude, latitude]
    );

    const emitted: GeofenceEvent[] = [];

    for (const row of res.rows) {
      let nextEvent: 'entered' | 'exited' | null = null;

      if (row.prev_inside === null) {
        // Titik pertama: hanya catat entered bila belum ada histori.
        if (row.inside && !row.last_event) nextEvent = 'entered';
      } else if (Boolean(row.inside) !== Boolean(row.prev_inside)) {
        nextEvent = row.inside ? 'entered' : 'exited';
      }

      if (!nextEvent || nextEvent === row.last_event) continue;

      const insert = await client.query(
        `INSERT INTO geofence_events (
           organization_id, geofence_id, gps_point_id, event_type, occurred_at
         ) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (geofence_id, gps_point_id, event_type) DO NOTHING
         RETURNING id`,
        [organizationId, row.id, gpsPointId, nextEvent, capturedAt]
      );

      if (insert.rowCount) {
        emitted.push({
          organizationId,
          geofenceId: row.id,
          geofenceName: row.name,
          tripId,
          eventType: nextEvent,
          occurredAt: capturedAt,
        });
      }
    }

    return emitted;
  }
}
