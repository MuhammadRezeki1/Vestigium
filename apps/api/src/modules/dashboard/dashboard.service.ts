import { Injectable, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../../common/database.service.js';
import { AuthenticatedMembership } from '../../common/types.js';
import { config } from '@fleetops/config';
import { todayInZone } from '../../common/timezone.js';

function parseDate(value?: string): string | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value;
}

@Injectable()
export class DashboardService {
  constructor(private readonly db: DatabaseService) {}

  async trend(membership: AuthenticatedMembership) {
    const timezone = membership.timezone || 'Asia/Jakarta';
    const today = todayInZone(timezone);
    const first = new Date(`${today}T00:00:00.000Z`);
    first.setUTCDate(first.getUTCDate() - 6);
    const firstDay = first.toISOString().slice(0, 10);
    const result = await this.db.query(
      `WITH events AS (
         SELECT (created_at AT TIME ZONE $2)::date AS day, 'created' AS kind
         FROM jobs WHERE organization_id = $1 AND (created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
         UNION ALL
         SELECT (completed_at AT TIME ZONE $2)::date AS day, 'completed' AS kind
         FROM jobs WHERE organization_id = $1 AND completed_at IS NOT NULL
           AND (completed_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
         UNION ALL
         SELECT (created_at AT TIME ZONE $2)::date AS day, 'incident' AS kind
         FROM incidents WHERE organization_id = $1 AND (created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
       )
       SELECT to_char(day, 'YYYY-MM-DD') AS day,
         count(*) FILTER (WHERE kind = 'created')::int AS created,
         count(*) FILTER (WHERE kind = 'completed')::int AS completed,
         count(*) FILTER (WHERE kind = 'incident')::int AS incidents
       FROM events GROUP BY day ORDER BY day`,
      [membership.organizationId, timezone, firstDay, today]
    );
    const byDay = new Map(result.rows.map((row) => [row.day, row]));
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(`${firstDay}T00:00:00.000Z`);
      date.setUTCDate(date.getUTCDate() + index);
      const day = date.toISOString().slice(0, 10);
      const row = byDay.get(day);
      return { day, created: Number(row?.created || 0), completed: Number(row?.completed || 0), incidents: Number(row?.incidents || 0) };
    });
    return { timezone, days, generatedAt: new Date().toISOString() };
  }

  async summary(
    membership: AuthenticatedMembership,
    query: { dateFrom?: string; dateTo?: string }
  ) {
    const timezone = membership.timezone || 'Asia/Jakarta';
    const today = todayInZone(timezone);
    const dateFrom = parseDate(query.dateFrom) || today;
    const dateTo = parseDate(query.dateTo) || dateFrom;

    if (query.dateFrom && !parseDate(query.dateFrom)) {
      throw new BadRequestException({
        code: 'BAD_REQUEST',
        message: 'dateFrom must be YYYY-MM-DD',
      });
    }
    if (query.dateTo && !parseDate(query.dateTo)) {
      throw new BadRequestException({
        code: 'BAD_REQUEST',
        message: 'dateTo must be YYYY-MM-DD',
      });
    }
    if (dateTo < dateFrom) {
      throw new BadRequestException({
        code: 'BAD_REQUEST',
        message: 'dateTo must be on or after dateFrom',
      });
    }

    const jobStats = await this.db.query(
      `SELECT
         count(*)::int AS total,
         count(*) FILTER (WHERE status = 'completed')::int AS completed,
         count(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
         count(*) FILTER (WHERE status = 'scheduled')::int AS scheduled,
         count(*) FILTER (WHERE status = 'draft')::int AS draft,
         count(*) FILTER (WHERE status = 'canceled')::int AS canceled
       FROM jobs
       WHERE organization_id = $1
         AND planned_date BETWEEN $2::date AND $3::date`,
      [membership.organizationId, dateFrom, dateTo]
    );

    const incidentRes = await this.db.query(
      `SELECT count(*)::int AS open
       FROM incidents
       WHERE organization_id = $1 AND status != 'resolved'`,
      [membership.organizationId]
    );

    const vehicleRes = await this.db.query(
      `SELECT
         count(*)::int AS active,
         count(*) FILTER (
           WHERE lp.received_at IS NULL
              OR lp.received_at < now() - ($2 || ' seconds')::interval
         )::int AS stale
       FROM vehicles v
       JOIN trips t
         ON t.vehicle_id = v.id
        AND t.organization_id = v.organization_id
        AND t.ended_at IS NULL
       LEFT JOIN LATERAL (
         SELECT gp.received_at
         FROM gps_points gp
         WHERE gp.trip_id = t.id
         ORDER BY gp.captured_at DESC, gp.received_at DESC
         LIMIT 1
       ) lp ON TRUE
       WHERE v.organization_id = $1`,
      [membership.organizationId, String(config.GPS_STALE_SECONDS)]
    );

    const row = jobStats.rows[0];

    return {
      period: { dateFrom, dateTo, timezone },
      kpis: {
        totalJobs: Number(row.total),
        completedJobs: Number(row.completed),
        inProgressJobs: Number(row.in_progress),
        scheduledJobs: Number(row.scheduled),
        draftJobs: Number(row.draft),
        canceledJobs: Number(row.canceled),
        openIncidents: Number(incidentRes.rows[0].open),
        activeVehicles: Number(vehicleRes.rows[0].active),
        staleVehicles: Number(vehicleRes.rows[0].stale),
      },
      staleThresholdSeconds: config.GPS_STALE_SECONDS,
      generatedAt: new Date().toISOString(),
    };
  }
}
