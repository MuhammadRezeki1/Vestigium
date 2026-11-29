import { pool, withTransaction } from '@fleetops/db';
import {
  renderReportHtml,
  renderReportPdf,
  ReportSummarySnapshot,
} from '@fleetops/report-templates';
import { sendReportDocument } from '@fleetops/whatsapp';
import { config } from '@fleetops/config';
import { WorkerStorage } from '../storage.js';
import {
  addLocalDays,
  getZonedParts,
  isoWeekday,
  localDayBoundsUtc,
  localTimeParts,
  todayInZone,
  zonedTimeToUtc,
} from '../timezone.js';

interface ScheduleRow {
  id: string;
  organization_id: string;
  name: string;
  local_time: string;
  timezone: string;
  period_policy: string;
  weekdays: number[];
}

interface SweepRunRow {
  id: string;
  organization_id: string;
  schedule_id: string;
  period_start_at: Date;
  period_end_at: Date;
  name: string;
  timezone: string;
}

const CATCH_UP_WINDOW_MS = 6 * 3600 * 1000;

export class SchedulerService {
  private isRunning = false;
  private readonly storage = new WorkerStorage();

  start(intervalMs = 60000) {
    console.log('[Worker Scheduler] Started running background ticks every', intervalMs, 'ms');
    this.tick().catch(console.error);
    setInterval(() => {
      this.tick().catch(console.error);
    }, intervalMs);
  }

  async tick() {
    if (this.isRunning) return;
    this.isRunning = true;

    try {
      await this.sweepStaleRuns();
      await this.checkSchedules();
    } catch (err) {
      console.error('[Worker Scheduler] Tick failed:', err);
    } finally {
      this.isRunning = false;
    }
  }

  private async checkSchedules() {
    const schedRes = await pool.query(
      `SELECT 
         rs.id, rs.organization_id, rs.name, rs.local_time, rs.timezone,
         rs.period_policy,
         ARRAY(
           SELECT rsd.iso_weekday 
           FROM report_schedule_days rsd 
           WHERE rsd.schedule_id = rs.id
         ) AS weekdays
       FROM report_schedules rs
       WHERE rs.is_active = true`
    );

    const now = new Date();

    for (const sched of schedRes.rows as ScheduleRow[]) {
      try {
        const localDate = todayInZone(sched.timezone, now);
        if (!sched.weekdays.includes(isoWeekday(localDate))) continue;

        const { hour, minute } = localTimeParts(sched.local_time);
        const [year, month, day] = localDate.split('-').map(Number);
        const scheduledFor = zonedTimeToUtc(year, month, day, hour, minute, 0, sched.timezone);

        const age = now.getTime() - scheduledFor.getTime();
        if (age < 0 || age > CATCH_UP_WINDOW_MS) continue;

        // Snapshot periode = hari lokal sebelumnya (00:00–24:00 lokal).
        const previousLocalDate = addLocalDays(localDate, -1);
        const { startUtc, endUtc } = localDayBoundsUtc(previousLocalDate, sched.timezone);

        const claimRes = await pool.query(
          `INSERT INTO report_runs (
             organization_id, schedule_id, scheduled_for,
             period_start_at, period_end_at, status
           ) VALUES ($1, $2, $3, $4, $5, 'queued')
           ON CONFLICT (schedule_id, scheduled_for) DO NOTHING
           RETURNING id`,
          [
            sched.organization_id,
            sched.id,
            scheduledFor.toISOString(),
            startUtc.toISOString(),
            endUtc.toISOString(),
          ]
        );

        if (claimRes.rowCount && claimRes.rowCount > 0) {
          const runId = claimRes.rows[0].id;
          console.log(`[Worker Scheduler] Claimed report run ${runId} for schedule ${sched.name}`);
          await this.processRun(sched, runId, startUtc, endUtc, previousLocalDate);
        }
      } catch (err) {
        console.error(`Error checking schedule ${sched.id}:`, err);
      }
    }
  }

  /**
   * Run yang tertinggal karena restart/deploy diproses ulang dengan periode
   * yang sudah tersimpan; tidak mengubah snapshot run lama.
   */
  private async sweepStaleRuns() {
    const staleRes = await pool.query(
      `SELECT rr.id, rr.organization_id, rr.schedule_id,
              rr.period_start_at, rr.period_end_at,
              rs.name, rs.timezone
       FROM report_runs rr
       JOIN report_schedules rs ON rr.schedule_id = rs.id
       WHERE rr.status IN ('queued','generating')
         AND rr.updated_at < now() - interval '5 minutes'
       ORDER BY rr.created_at ASC
       LIMIT 10`
    );

    for (const run of staleRes.rows as SweepRunRow[]) {
      const localDate = this.localDateOf(run.period_start_at, run.timezone);
      await this.processRun(
        {
          id: run.schedule_id,
          organization_id: run.organization_id,
          name: run.name,
          local_time: '00:00',
          timezone: run.timezone,
          period_policy: 'previous_calendar_day',
          weekdays: [],
        },
        run.id,
        new Date(run.period_start_at),
        new Date(run.period_end_at),
        localDate
      );
    }
  }

  private localDateOf(instant: Date | string, timeZone: string): string {
    const parts = getZonedParts(new Date(instant), timeZone);
    return `${parts.year.toString().padStart(4, '0')}-${parts.month
      .toString()
      .padStart(2, '0')}-${parts.day.toString().padStart(2, '0')}`;
  }

  private async processRun(
    sched: ScheduleRow,
    runId: string,
    periodStart: Date,
    periodEnd: Date,
    localDate: string
  ) {
    const claim = await pool.query(
      `UPDATE report_runs
       SET status = 'generating', updated_at = now()
       WHERE id = $1 AND organization_id = $2
         AND status IN ('queued','generating')
       RETURNING id`,
      [runId, sched.organization_id]
    );

    if (!claim.rowCount) return;

    try {
      const snapshot = await withTransaction(async (client) =>
        this.generateSnapshot(
          client,
          sched.organization_id,
          runId,
          sched.timezone,
          localDate,
          periodStart,
          periodEnd
        )
      );

      const pdfKey = `reports/${sched.organization_id}/${runId}.pdf`;
      const pdf = await renderReportPdf(renderReportHtml(snapshot));
      await this.storage.put(pdfKey, pdf, 'application/pdf', { 'run-id': runId });

      await pool.query(
        `UPDATE report_runs
         SET status = 'generated', summary_snapshot = $1::jsonb,
             pdf_storage_key = $2, generated_at = now(), updated_at = now()
         WHERE id = $3 AND organization_id = $4`,
        [JSON.stringify(snapshot), pdfKey, runId, sched.organization_id]
      );

      await this.createDeliveries(sched, runId, pdf, snapshot);

      console.log(`[Worker] Report run ${runId} generated (${pdf.length} bytes PDF)`);
    } catch (err) {
      console.error(`[Worker] Failed processing report run ${runId}:`, err);
      await pool.query(
        `UPDATE report_runs SET status = 'failed', updated_at = now() WHERE id = $1`,
        [runId]
      );
    }
  }

  private whatsappConfig() {
    return {
      provider: config.WA_PROVIDER,
      phoneNumberId: config.WHATSAPP_PHONE_NUMBER_ID,
      accessToken: config.WHATSAPP_ACCESS_TOKEN,
      templateName: config.WHATSAPP_TEMPLATE_NAME,
      templateLanguage: 'id',
    };
  }

  private whatsappBodyParameters(snapshot: ReportSummarySnapshot): string[] {
    const attention =
      snapshot.metrics.openIncidents +
      snapshot.metrics.jobsOverdue +
      snapshot.metrics.jobsFailed;

    return [
      snapshot.organizationName,
      snapshot.localDate,
      snapshot.timezone,
      String(snapshot.metrics.activeVehicles),
      String(snapshot.metrics.registeredVehicles),
      String(snapshot.metrics.jobsCompleted),
      String(snapshot.metrics.jobsOverdue),
      snapshot.metrics.recordedDistanceKm.toFixed(1),
      String(attention),
      new Date(snapshot.generatedAt).toLocaleTimeString('id-ID', {
        timeZone: snapshot.timezone,
      }),
    ];
  }

  private async createDeliveries(
    sched: ScheduleRow,
    runId: string,
    pdf: Buffer,
    snapshot: ReportSummarySnapshot
  ) {
    const recipientsRes = await pool.query(
      `SELECT rr.recipient_membership_id, rr.phone_e164_consented,
              rr.opted_out_at, m.status AS membership_status, u.phone_e164 AS user_phone
       FROM report_recipients rr
       JOIN memberships m
         ON rr.recipient_membership_id = m.id AND m.organization_id = rr.organization_id
       JOIN users u ON m.user_id = u.id
       WHERE rr.schedule_id = $1 AND rr.organization_id = $2`,
      [sched.id, sched.organization_id]
    );

    for (const recipient of recipientsRes.rows) {
      const insertRes = await pool.query(
        `INSERT INTO report_deliveries (
           organization_id, run_id, recipient_membership_id,
           phone_e164_snapshot, status, attempt_count
         ) VALUES ($1, $2, $3, $4, 'pending', 0)
         ON CONFLICT (run_id, recipient_membership_id) DO NOTHING
         RETURNING id`,
        [
          sched.organization_id,
          runId,
          recipient.recipient_membership_id,
          recipient.phone_e164_consented,
        ]
      );

      if (!insertRes.rowCount) continue;
      const deliveryId = insertRes.rows[0].id;

      const consentInvalid =
        recipient.opted_out_at !== null ||
        recipient.membership_status !== 'active' ||
        recipient.user_phone !== recipient.phone_e164_consented;

      if (consentInvalid) {
        const reason =
          recipient.opted_out_at !== null
            ? 'RECIPIENT_OPTED_OUT'
            : recipient.membership_status !== 'active'
            ? 'RECIPIENT_INACTIVE'
            : 'RECIPIENT_PHONE_CHANGED';
        await pool.query(
          `UPDATE report_deliveries
           SET status = 'failed', last_error = $1, updated_at = now()
           WHERE id = $2`,
          [reason, deliveryId]
        );
        continue;
      }

      await pool.query(
        `UPDATE report_deliveries
         SET attempt_count = attempt_count + 1, updated_at = now()
         WHERE id = $1`,
        [deliveryId]
      );

      const attemptRes = await pool.query(
        `INSERT INTO report_delivery_attempts (
           organization_id, delivery_id, attempt_no, status
         ) VALUES (
           $1, $2,
           (SELECT attempt_count FROM report_deliveries WHERE id = $2),
           'started'
         ) RETURNING id`,
        [sched.organization_id, deliveryId]
      );

      const result = await sendReportDocument(
        {
          to: recipient.phone_e164_consented,
          pdf,
          filename: `Laporan_Armada_${snapshot.localDate}.pdf`,
          bodyParameters: this.whatsappBodyParameters(snapshot),
        },
        this.whatsappConfig()
      );

      const status =
        result.status === 'submitted'
          ? 'submitted'
          : result.status === 'uncertain'
          ? 'uncertain'
          : 'failed';

      await pool.query(
        `UPDATE report_deliveries
         SET status = $1, wa_message_id = $2, last_error = $3,
             sent_at = CASE WHEN $1 = 'submitted' THEN now() ELSE sent_at END,
             updated_at = now()
         WHERE id = $4`,
        [status, result.waMessageId || null, result.errorMessage || null, deliveryId]
      );

      await pool.query(
        `UPDATE report_delivery_attempts
         SET status = $1, wa_message_id = $2, error_code = $3, finished_at = now()
         WHERE id = $4`,
        [
          result.status === 'submitted'
            ? 'submitted'
            : result.status === 'uncertain'
            ? 'uncertain'
            : 'failed',
          result.waMessageId || null,
          result.errorCode || result.errorMessage || null,
          attemptRes.rows[0].id,
        ]
      );
    }

    await pool.query(
      `UPDATE report_runs rr
       SET status = CASE
         WHEN NOT EXISTS (
           SELECT 1 FROM report_deliveries rd
           WHERE rd.run_id = rr.id
             AND rd.status IN ('pending','submitted','sent','delivered','read')
         ) THEN 'failed'
         ELSE 'generated'
       END,
       updated_at = now()
       WHERE rr.id = $1 AND rr.organization_id = $2`,
      [runId, sched.organization_id]
    );
  }

  private async generateSnapshot(
    client: any,
    organizationId: string,
    runId: string,
    timezone: string,
    localDate: string,
    periodStart: Date,
    periodEnd: Date
  ): Promise<ReportSummarySnapshot> {
    const orgRes = await client.query('SELECT name FROM organizations WHERE id = $1', [organizationId]);
    const organizationName = orgRes.rows[0].name;

    const startIso = periodStart.toISOString();
    const endIso = periodEnd.toISOString();

    const registeredVehicles = Number(
      (await client.query('SELECT count(*) FROM vehicles WHERE organization_id = $1', [organizationId])).rows[0].count
    );

    const activeVehicles = Number(
      (await client.query(
        `SELECT count(DISTINCT vehicle_id) FROM trips 
         WHERE organization_id = $1 
           AND started_at < $3 AND (ended_at IS NULL OR ended_at >= $2)`,
        [organizationId, startIso, endIso]
      )).rows[0].count
    );

    const tripsStarted = Number(
      (await client.query(
        'SELECT count(*) FROM trips WHERE organization_id = $1 AND started_at >= $2 AND started_at < $3',
        [organizationId, startIso, endIso]
      )).rows[0].count
    );

    const jobsCreated = Number(
      (await client.query(
        'SELECT count(*) FROM jobs WHERE organization_id = $1 AND created_at >= $2 AND created_at < $3',
        [organizationId, startIso, endIso]
      )).rows[0].count
    );

    const jobsCompleted = Number(
      (await client.query(
        "SELECT count(*) FROM jobs WHERE organization_id = $1 AND status = 'completed' AND completed_at >= $2 AND completed_at < $3",
        [organizationId, startIso, endIso]
      )).rows[0].count
    );

    const jobsOverdue = Number(
      (await client.query(
        `SELECT count(DISTINCT j.id) 
         FROM jobs j 
         JOIN job_stops js ON js.job_id = j.id
         WHERE j.organization_id = $1 
           AND j.status NOT IN ('completed','canceled')
           AND js.window_end_at < $2`,
        [organizationId, endIso]
      )).rows[0].count
    );

    const jobsFailed = Number(
      (await client.query(
        `SELECT count(DISTINCT j.id)
         FROM jobs j
         JOIN job_stops js ON js.job_id = j.id
         WHERE j.organization_id = $1
           AND js.status = 'failed'
           AND js.updated_at >= $2 AND js.updated_at < $3`,
        [organizationId, startIso, endIso]
      )).rows[0].count
    );

    const openIncidents = Number(
      (await client.query(
        "SELECT count(*) FROM incidents WHERE organization_id = $1 AND status != 'resolved'",
        [organizationId]
      )).rows[0].count
    );

    const distanceRes = await client.query(
      `WITH pts AS (
         SELECT trip_id, captured_at, position,
                lag(position) OVER (PARTITION BY trip_id ORDER BY captured_at, received_at) AS previous_position
         FROM gps_points
         WHERE organization_id = $1
           AND captured_at >= $2 AND captured_at < $3
       )
       SELECT COALESCE(sum(ST_Distance(previous_position, position)), 0) / 1000.0 AS km
       FROM pts
       WHERE previous_position IS NOT NULL`,
      [organizationId, startIso, endIso]
    );
    const recordedDistanceKm = Number(distanceRes.rows[0].km || 0);

    const staleRes = await client.query(
      `SELECT count(*)::int AS stale
       FROM vehicles v
       JOIN trips t
         ON t.vehicle_id = v.id AND t.organization_id = v.organization_id AND t.ended_at IS NULL
       LEFT JOIN LATERAL (
         SELECT gp.received_at FROM gps_points gp
         WHERE gp.trip_id = t.id
         ORDER BY gp.captured_at DESC, gp.received_at DESC LIMIT 1
       ) lp ON TRUE
       WHERE v.organization_id = $1
         AND (lp.received_at IS NULL
              OR lp.received_at < now() - ($2 || ' seconds')::interval)`,
      [organizationId, String(config.GPS_STALE_SECONDS)]
    );
    const staleVehicles = Number(staleRes.rows[0].stale);

    const jobsRes = await client.query(
      `SELECT j.reference_no, j.title, c.name AS customer_name,
              j.status,
              (SELECT count(*) FROM job_stops js WHERE js.job_id = j.id) AS total_stops,
              (SELECT count(*) FROM job_stops js WHERE js.job_id = j.id AND js.status = 'completed') AS completed_stops,
              (SELECT min(js.window_end_at) FROM job_stops js WHERE js.job_id = j.id) AS deadline,
              u.name AS driver_name, v.code AS vehicle_code
       FROM jobs j
       LEFT JOIN customers c ON j.customer_id = c.id AND c.organization_id = j.organization_id
       LEFT JOIN LATERAL (
         SELECT da.* FROM dispatch_assignments da
         WHERE da.job_id = j.id AND da.organization_id = j.organization_id
         ORDER BY (da.status IN ('assigned','accepted','in_progress')) DESC, da.assigned_at DESC
         LIMIT 1
       ) da ON TRUE
       LEFT JOIN memberships dm ON da.driver_membership_id = dm.id
       LEFT JOIN users u ON dm.user_id = u.id
       LEFT JOIN vehicles v ON da.vehicle_id = v.id
       WHERE j.organization_id = $1
         AND j.planned_date = $2::date
       ORDER BY j.created_at DESC
       LIMIT 100`,
      [organizationId, localDate]
    );

    const vehiclesRes = await client.query(
      `SELECT v.code, v.plate_number,
              (SELECT count(*) FROM trips t
                WHERE t.vehicle_id = v.id
                  AND t.started_at < $3
                  AND (t.ended_at IS NULL OR t.ended_at >= $2)) AS trip_count,
              (SELECT coalesce(sum(ST_Distance(p1.position, p2.position)), 0) / 1000.0
                 FROM gps_points p1
                 JOIN gps_points p2
                   ON p1.trip_id = p2.trip_id
                  AND p1.organization_id = p2.organization_id
                 WHERE p1.organization_id = v.organization_id
                   AND p1.trip_id IN (SELECT id FROM trips WHERE vehicle_id = v.id)
                   AND p2.captured_at > p1.captured_at
                   AND p1.captured_at >= $2 AND p1.captured_at < $3
              ) AS distance_km,
              (SELECT max(gp.received_at) FROM gps_points gp
                JOIN trips t2 ON gp.trip_id = t2.id
                WHERE t2.vehicle_id = v.id) AS last_gps_at
       FROM vehicles v
       WHERE v.organization_id = $1
       ORDER BY v.code ASC`,
      [organizationId, startIso, endIso]
    );

    const exceptionsRes = await client.query(
      `SELECT type, description, severity FROM incidents WHERE organization_id = $1 AND status != 'resolved'`,
      [organizationId]
    );

    return {
      schemaVersion: 1,
      organizationId,
      organizationName,
      runId,
      timezone,
      localDate,
      periodStartAt: startIso,
      periodEndAt: endIso,
      generatedAt: new Date().toISOString(),
      isDemo: config.APP_ENV === 'demo' || config.APP_ENV === 'local',
      metrics: {
        registeredVehicles,
        activeVehicles,
        jobsCreated: Math.max(jobsCreated, jobsCompleted),
        jobsCompleted,
        jobsOverdue,
        jobsFailed,
        tripsStarted,
        recordedDistanceKm,
        openIncidents,
        staleVehicles,
      },
      jobs: jobsRes.rows.map((j: any) => ({
        referenceNo: j.reference_no,
        title: j.title,
        customerName: j.customer_name,
        driverName: j.driver_name,
        vehicleCode: j.vehicle_code,
        completedStops: Number(j.completed_stops),
        totalStops: Number(j.total_stops),
        status: j.status,
        deadline: j.deadline,
      })),
      vehicles: vehiclesRes.rows.map((v: any) => ({
        code: v.code,
        plateNumber: v.plate_number,
        tripCount: Number(v.trip_count),
        recordedDistanceKm: Number(v.distance_km || 0),
        lastGpsAt: v.last_gps_at,
        freshnessStatus: v.last_gps_at ? 'unknown' : 'never_seen',
      })),
      exceptions: exceptionsRes.rows.map((e: any) => ({
        type: e.type,
        description: e.description,
        severity: e.severity,
      })),
      dataQuality: {
        gpsFreshnessRatio:
          activeVehicles === 0 ? 0 : Math.max(0, (activeVehicles - staleVehicles) / activeVehicles),
        coverageNotes:
          'Jarak dihitung dari segmen GPS valid yang diterima server, bukan odometer. PWA hanya merekam saat halaman aktif.',
      },
    };
  }
}
