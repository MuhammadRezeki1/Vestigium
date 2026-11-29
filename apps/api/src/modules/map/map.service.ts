import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../common/database.service.js';
import { FreshnessStatus } from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';
import { config } from '@fleetops/config';

@Injectable()
export class MapService {
  constructor(private readonly db: DatabaseService) {}

  async getStops(membership: AuthenticatedMembership) {
    const res = await this.db.query(
      `SELECT js.id, js.sequence_no, js.stop_type, js.status, js.address_snapshot,
              js.items_description, ST_Y(js.location::geometry) AS latitude,
              ST_X(js.location::geometry) AS longitude,
              j.id AS job_id, j.reference_no, j.title AS job_title,
              j.status AS job_status, c.name AS customer_name,
              da.id AS assignment_id, u.name AS driver_name,
              v.code AS vehicle_code, v.plate_number
       FROM job_stops js
       JOIN jobs j ON j.id = js.job_id AND j.organization_id = js.organization_id
       LEFT JOIN customers c ON c.id = j.customer_id AND c.organization_id = j.organization_id
       LEFT JOIN LATERAL (
         SELECT id, driver_membership_id, vehicle_id
         FROM dispatch_assignments
         WHERE job_id = j.id AND organization_id = j.organization_id
           AND status IN ('assigned', 'accepted', 'in_progress')
         ORDER BY assigned_at DESC LIMIT 1
       ) da ON true
       LEFT JOIN memberships dm ON dm.id = da.driver_membership_id AND dm.organization_id = j.organization_id
       LEFT JOIN users u ON u.id = dm.user_id
       LEFT JOIN vehicles v ON v.id = da.vehicle_id AND v.organization_id = j.organization_id
       WHERE j.organization_id = $1 AND j.status IN ('draft', 'scheduled', 'in_progress')
         AND js.stop_type IN ('pickup', 'dropoff')
       ORDER BY j.planned_date, j.reference_no, js.sequence_no`,
      [membership.organizationId]
    );
    return res.rows.map((r: any) => ({
      id: r.id, sequenceNo: r.sequence_no, stopType: r.stop_type,
      status: r.status, address: r.address_snapshot, itemsDescription: r.items_description,
      latitude: Number(r.latitude), longitude: Number(r.longitude),
      jobId: r.job_id, jobReference: r.reference_no, jobTitle: r.job_title,
      jobStatus: r.job_status, customerName: r.customer_name,
      assignmentId: r.assignment_id, driverName: r.driver_name,
      vehicleCode: r.vehicle_code, plateNumber: r.plate_number,
    }));
  }

  async getVehicles(membership: AuthenticatedMembership, filterStatus?: string) {
    const serverNow = new Date().toISOString();
    const staleThresholdSeconds = config.GPS_STALE_SECONDS;

    const conditions = ['v.organization_id = $1'];
    const params: any[] = [membership.organizationId];

    if (filterStatus) {
      params.push(filterStatus);
      conditions.push(`v.status = $${params.length}`);
    }

    const sql = `
      SELECT 
        v.id AS vehicle_id,
        v.code AS vehicle_code,
        v.plate_number,
        v.status AS vehicle_status,
        t.id AS trip_id,
        t.started_at AS trip_started_at,
        u.name AS driver_name,
        j.id AS job_id,
        j.reference_no AS job_reference,
        j.title AS job_title,
        latest_pt.latitude,
        latest_pt.longitude,
        latest_pt.accuracy_m,
        latest_pt.speed_mps,
        latest_pt.captured_at,
        latest_pt.received_at
      FROM vehicles v
      LEFT JOIN trips t ON t.vehicle_id = v.id AND t.ended_at IS NULL
      LEFT JOIN dispatch_assignments da ON t.assignment_id = da.id
      LEFT JOIN jobs j ON da.job_id = j.id
      LEFT JOIN memberships dm ON t.driver_membership_id = dm.id
      LEFT JOIN users u ON dm.user_id = u.id
      LEFT JOIN LATERAL (
        SELECT 
          ST_Y(gp.position::geometry) AS latitude,
          ST_X(gp.position::geometry) AS longitude,
          gp.accuracy_m,
          gp.speed_mps,
          gp.captured_at,
          gp.received_at
        FROM gps_points gp
        WHERE gp.trip_id = t.id
        ORDER BY gp.captured_at DESC, gp.received_at DESC
        LIMIT 1
      ) latest_pt ON true
      WHERE ${conditions.join(' AND ')}
      ORDER BY v.code ASC
    `;

    const res = await this.db.query(sql, params);
    const nowMs = Date.now();

    const data = res.rows.map((r: any) => {
      let freshnessStatus = FreshnessStatus.NEVER_SEEN;
      let isStale = true;

      if (r.trip_id && r.received_at) {
        const receivedMs = new Date(r.received_at).getTime();
        const ageSeconds = Math.floor((nowMs - receivedMs) / 1000);

        if (ageSeconds <= staleThresholdSeconds) {
          freshnessStatus = FreshnessStatus.FRESH;
          isStale = false;
        } else {
          freshnessStatus = FreshnessStatus.STALE;
          isStale = true;
        }
      }

      return {
        vehicleId: r.vehicle_id,
        vehicleCode: r.vehicle_code,
        plateNumber: r.plate_number,
        vehicleStatus: r.vehicle_status,
        activeTrip: r.trip_id
          ? {
              id: r.trip_id,
              driverName: r.driver_name,
              jobId: r.job_id,
              jobReference: r.job_reference,
              jobTitle: r.job_title,
              startedAt: r.trip_started_at,
            }
          : null,
        position: r.latitude !== null
          ? {
              latitude: Number(r.latitude),
              longitude: Number(r.longitude),
              accuracyM: Number(r.accuracy_m),
              speedMps: r.speed_mps !== null ? Number(r.speed_mps) : null,
              capturedAt: r.captured_at,
              receivedAt: r.received_at,
            }
          : null,
        freshnessStatus,
        isStale,
      };
    });

    return {
      serverNow,
      staleThresholdSeconds,
      data,
    };
  }
}
