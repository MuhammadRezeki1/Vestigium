import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../../common/database.service.js';
import { StorageService } from '../../common/storage.service.js';
import {
  CreateReportScheduleDto,
  UpdateReportScheduleDto,
  RecordConsentDto,
  ReportPeriodPolicy,
  ReportDeliveryStatus,
} from '@fleetops/contracts';
import { AuthenticatedMembership } from '../../common/types.js';
import {
  renderReportHtml,
  renderReportPdf,
  ReportSummarySnapshot,
  formatReportWhatsAppCaption,
} from '@fleetops/report-templates';
import { sendReportDocument } from '@fleetops/whatsapp';
import { config } from '@fleetops/config';
import { randomUUID } from 'crypto';
import {
  addLocalDays,
  localDayBoundsUtc,
  nextRunAtUtc,
  todayInZone,
} from '../../common/timezone.js';

interface RunRecipient {
  recipient_membership_id: string;
  phone_e164_consented: string;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService
  ) {}

  private whatsappConfig() {
    return {
      provider: config.WA_PROVIDER,
      phoneNumberId: config.WHATSAPP_PHONE_NUMBER_ID,
      accessToken: config.WHATSAPP_ACCESS_TOKEN,
      templateName: config.WHATSAPP_TEMPLATE_NAME,
      templateLanguage: 'id',
      wahaBaseUrl: config.WAHA_BASE_URL,
      wahaApiKey: config.WAHA_API_KEY,
      wahaSession: config.WAHA_SESSION,
    };
  }

  async listSchedules(membership: AuthenticatedMembership) {
    const res = await this.db.query(
      `SELECT 
         rs.id, rs.name, rs.local_time, rs.timezone,
         rs.period_policy, rs.is_active, rs.created_at, rs.updated_at,
         ARRAY(
           SELECT rsd.iso_weekday 
           FROM report_schedule_days rsd 
           WHERE rsd.schedule_id = rs.id 
           ORDER BY rsd.iso_weekday
         ) AS weekdays,
         (
           SELECT json_agg(json_build_object(
             'membershipId', rr.recipient_membership_id,
             'name', u.name,
             'phone', rr.phone_e164_consented,
             'optedInAt', rr.opted_in_at,
             'optedOutAt', rr.opted_out_at
           ))
           FROM report_recipients rr
           JOIN memberships rm ON rr.recipient_membership_id = rm.id
           JOIN users u ON rm.user_id = u.id
           WHERE rr.schedule_id = rs.id
         ) AS recipients
       FROM report_schedules rs
       WHERE rs.organization_id = $1
       ORDER BY rs.created_at ASC`,
      [membership.organizationId]
    );

    return {
      data: res.rows.map((row: any) => ({
        ...row,
        nextRunAt: nextRunAtUtc(
          (row.weekdays || []).map(Number),
          String(row.local_time).slice(0, 5),
          row.timezone
        )?.toISOString() || null,
      })),
    };
  }

  async createSchedule(membership: AuthenticatedMembership, dto: CreateReportScheduleDto) {
    return this.db.withTransaction(async (client) => {
      for (const recipientId of dto.recipientMembershipIds) {
        const memRes = await client.query(
          `SELECT m.id, m.status, u.phone_e164
           FROM memberships m
           JOIN users u ON m.user_id = u.id
           WHERE m.id = $1 AND m.organization_id = $2`,
          [recipientId, membership.organizationId]
        );

        if (memRes.rowCount === 0) {
          throw new NotFoundException({
            code: 'NOT_FOUND',
            message: `Recipient membership ${recipientId} not found in this organization`,
          });
        }

        if (memRes.rows[0].status !== 'active') {
          throw new UnprocessableEntityException({
            code: 'INVALID_STATE',
            message: `Recipient membership ${recipientId} is not active`,
          });
        }

        if (!memRes.rows[0].phone_e164) {
          throw new UnprocessableEntityException({
            code: 'INVALID_STATE',
            message: 'Recipient user must have phone_e164 configured',
          });
        }
      }

      const schedRes = await client.query(
        `INSERT INTO report_schedules (
           organization_id, name, local_time, timezone,
           period_policy, is_active, created_by_membership_id
         ) VALUES ($1, $2, $3, $4, 'previous_calendar_day', $5, $6)
         RETURNING id, name, local_time, timezone, is_active, created_at`,
        [
          membership.organizationId,
          dto.name.trim(),
          dto.localTime,
          dto.timezone,
          dto.enabled,
          membership.id,
        ]
      );

      const schedule = schedRes.rows[0];

      const uniqueDays = Array.from(new Set(dto.weekdays)).sort();
      for (const day of uniqueDays) {
        await client.query(
          `INSERT INTO report_schedule_days (schedule_id, iso_weekday)
           VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [schedule.id, day]
        );
      }

      for (const recipientId of dto.recipientMembershipIds) {
        const userPhoneRes = await client.query(
          `SELECT u.phone_e164 FROM memberships m JOIN users u ON m.user_id = u.id WHERE m.id = $1`,
          [recipientId]
        );
        const phone = userPhoneRes.rows[0].phone_e164;

        await client.query(
          `INSERT INTO report_recipients (
             organization_id, schedule_id, recipient_membership_id,
             phone_e164_consented, consent_source
           ) VALUES ($1, $2, $3, $4, 'admin_recorded')
           ON CONFLICT (schedule_id, recipient_membership_id) DO UPDATE
             SET opted_out_at = NULL, phone_e164_consented = EXCLUDED.phone_e164_consented`,
          [membership.organizationId, schedule.id, recipientId, phone]
        );
      }

      return {
        id: schedule.id,
        name: schedule.name,
        localTime: schedule.local_time,
        timezone: schedule.timezone,
        periodPolicy: ReportPeriodPolicy.PREVIOUS_CALENDAR_DAY,
        weekdays: uniqueDays,
        nextRunAt:
          nextRunAtUtc(uniqueDays, dto.localTime, dto.timezone)?.toISOString() || null,
      };
    });
  }

  async updateSchedule(
    membership: AuthenticatedMembership,
    scheduleId: string,
    dto: UpdateReportScheduleDto
  ) {
    return this.db.withTransaction(async (client) => {
      const scheduleRes = await client.query(
        `SELECT id, name, local_time, timezone, is_active
         FROM report_schedules
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [scheduleId, membership.organizationId]
      );

      if (scheduleRes.rowCount === 0) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Schedule not found' });
      }

      await client.query(
        `UPDATE report_schedules
         SET name = COALESCE($1, name),
             local_time = COALESCE($2::time, local_time),
             timezone = COALESCE($3, timezone),
             is_active = COALESCE($4, is_active),
             updated_at = now()
         WHERE id = $5 AND organization_id = $6`,
        [
          dto.name?.trim() || null,
          dto.localTime || null,
          dto.timezone || null,
          dto.enabled === undefined ? null : dto.enabled,
          scheduleId,
          membership.organizationId,
        ]
      );

      if (dto.weekdays) {
        const uniqueDays = Array.from(new Set(dto.weekdays)).sort();
        await client.query('DELETE FROM report_schedule_days WHERE schedule_id = $1', [
          scheduleId,
        ]);
        for (const day of uniqueDays) {
          await client.query(
            `INSERT INTO report_schedule_days (schedule_id, iso_weekday)
             VALUES ($1, $2)`,
            [scheduleId, day]
          );
        }
      }

      if (dto.recipientMembershipIds) {
        for (const recipientId of dto.recipientMembershipIds) {
          const memRes = await client.query(
            `SELECT m.id, m.status, u.phone_e164
             FROM memberships m
             JOIN users u ON m.user_id = u.id
             WHERE m.id = $1 AND m.organization_id = $2`,
            [recipientId, membership.organizationId]
          );
          if (memRes.rowCount === 0) {
            throw new NotFoundException({
              code: 'NOT_FOUND',
              message: `Recipient membership ${recipientId} not found`,
            });
          }
          if (memRes.rows[0].status !== 'active' || !memRes.rows[0].phone_e164) {
            throw new UnprocessableEntityException({
              code: 'INVALID_STATE',
              message: 'Recipient must be active and have a phone number',
            });
          }
        }

        await client.query(
          `UPDATE report_recipients
           SET opted_out_at = now()
           WHERE schedule_id = $1 AND organization_id = $2
             AND NOT (recipient_membership_id = ANY($3::uuid[]))`,
          [scheduleId, membership.organizationId, dto.recipientMembershipIds]
        );

        for (const recipientId of dto.recipientMembershipIds) {
          const userPhoneRes = await client.query(
            `SELECT u.phone_e164 FROM memberships m JOIN users u ON m.user_id = u.id WHERE m.id = $1`,
            [recipientId]
          );
          await client.query(
            `INSERT INTO report_recipients (
               organization_id, schedule_id, recipient_membership_id,
               phone_e164_consented, consent_source
             ) VALUES ($1, $2, $3, $4, 'admin_recorded')
             ON CONFLICT (schedule_id, recipient_membership_id) DO UPDATE
               SET opted_out_at = NULL,
                   phone_e164_consented = EXCLUDED.phone_e164_consented`,
            [
              membership.organizationId,
              scheduleId,
              recipientId,
              userPhoneRes.rows[0].phone_e164,
            ]
          );
        }
      }

      const updated = await client.query(
        `SELECT rs.local_time, rs.timezone,
                ARRAY(SELECT rsd.iso_weekday FROM report_schedule_days rsd WHERE rsd.schedule_id = rs.id ORDER BY rsd.iso_weekday) AS weekdays
         FROM report_schedules rs
         WHERE rs.id = $1 AND rs.organization_id = $2`,
        [scheduleId, membership.organizationId]
      );

      const row = updated.rows[0];
      return {
        id: scheduleId,
        nextRunAt:
          nextRunAtUtc(
            (row.weekdays || []).map(Number),
            String(row.local_time).slice(0, 5),
            row.timezone
          )?.toISOString() || null,
      };
    });
  }

  async listRuns(
    membership: AuthenticatedMembership,
    query: { from?: string; to?: string }
  ) {
    const conditions = ['rr.organization_id = $1'];
    const params: any[] = [membership.organizationId];

    if (query.from) {
      params.push(query.from);
      conditions.push(`rr.period_start_at >= $${params.length}`);
    }

    if (query.to) {
      params.push(query.to);
      conditions.push(`rr.period_end_at <= $${params.length}`);
    }

    const sql = `
      SELECT 
        rr.id, rr.schedule_id, rs.name AS schedule_name,
        rr.scheduled_for, rr.period_start_at, rr.period_end_at,
        rr.status, rr.pdf_storage_key, rr.summary_snapshot,
        rr.generated_at, rr.created_at,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id) AS total_deliveries,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id AND rd.status IN ('submitted','sent','delivered','read')) AS successful_deliveries,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id AND rd.status = 'submitted') AS submitted_deliveries,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id AND rd.status = 'sent') AS sent_deliveries,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id AND rd.status = 'delivered') AS delivered_deliveries,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id AND rd.status = 'read') AS read_deliveries,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id AND rd.status = 'failed') AS failed_deliveries,
        (SELECT count(*) FROM report_deliveries rd WHERE rd.run_id = rr.id AND rd.status = 'uncertain') AS uncertain_deliveries
      FROM report_runs rr
      JOIN report_schedules rs ON rr.schedule_id = rs.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY rr.created_at DESC
      LIMIT 100
    `;

    const res = await this.db.query(sql, params);
    return { data: res.rows };
  }

  async reconcileWahaRun(membership: AuthenticatedMembership, runId: string) {
    if (config.WA_PROVIDER !== 'waha' || !config.WAHA_BASE_URL || !config.WAHA_API_KEY) {
      throw new ServiceUnavailableException({ code: 'WAHA_NOT_CONFIGURED', message: 'WAHA tidak dikonfigurasi' });
    }
    const run = await this.db.query('SELECT id FROM report_runs WHERE id = $1 AND organization_id = $2', [runId, membership.organizationId]);
    if (!run.rowCount) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Laporan tidak ditemukan' });
    const pending = await this.db.query(
      `SELECT id, wa_message_id FROM report_deliveries
       WHERE run_id = $1 AND organization_id = $2 AND wa_message_id IS NOT NULL
         AND status IN ('submitted','sent','uncertain')`,
      [runId, membership.organizationId]
    );
    const ranks: Record<string, number> = { pending: 0, uncertain: 1, submitted: 1, sent: 3, failed: 3.5, delivered: 4, read: 5 };
    const ackStatuses: Record<string, string> = { ERROR: 'failed', SERVER: 'sent', DEVICE: 'delivered', READ: 'read', PLAYED: 'read' };
    let checked = 0;
    let updated = 0;
    for (const delivery of pending.rows) {
      let message: { id?: unknown; fromMe?: unknown; ackName?: unknown };
      try {
        const response = await fetch(
          `${config.WAHA_BASE_URL.replace(/\/$/, '')}/api/${encodeURIComponent(config.WAHA_SESSION)}/chats/all/messages/${encodeURIComponent(delivery.wa_message_id)}?downloadMedia=false`,
          { headers: { 'X-Api-Key': config.WAHA_API_KEY }, signal: AbortSignal.timeout(8000), cache: 'no-store' }
        );
        if (!response.ok) continue;
        message = await response.json() as typeof message;
      } catch { continue; }
      if (message.id !== delivery.wa_message_id || message.fromMe !== true || typeof message.ackName !== 'string') continue;
      checked++;
      const nextStatus = ackStatuses[message.ackName];
      if (!nextStatus) continue;
      const changed = await this.db.withTransaction(async (client) => {
        const current = await client.query(
          `SELECT id, status, wa_message_id FROM report_deliveries
           WHERE id = $1 AND run_id = $2 AND organization_id = $3 FOR UPDATE`,
          [delivery.id, runId, membership.organizationId]
        );
        const row = current.rows[0];
        if (!row || row.wa_message_id !== delivery.wa_message_id || ranks[nextStatus] <= ranks[row.status]) return false;
        await client.query(
          `UPDATE report_deliveries SET status = $2,
           sent_at = CASE WHEN $2 IN ('sent','delivered','read') THEN COALESCE(sent_at, now()) ELSE sent_at END,
           delivered_at = CASE WHEN $2 IN ('delivered','read') THEN COALESCE(delivered_at, now()) ELSE delivered_at END,
           updated_at = now() WHERE id = $1 AND organization_id = $3`,
          [row.id, nextStatus, membership.organizationId]
        );
        await client.query(
          `INSERT INTO report_delivery_events (organization_id, delivery_id, provider, wa_message_id, from_status, to_status)
           VALUES ($1,$2,'waha',$3,$4,$5)`,
          [membership.organizationId, row.id, delivery.wa_message_id, row.status, nextStatus]
        );
        await client.query(
          `UPDATE report_runs rr SET status = CASE
             WHEN EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status IN ('pending','submitted','sent','uncertain')) THEN rr.status
             WHEN EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status = 'failed')
               AND EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status IN ('delivered','read')) THEN 'partial_failed'
             WHEN EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status IN ('delivered','read')) THEN 'completed'
             ELSE 'failed' END, updated_at = now()
           WHERE rr.id = $1 AND rr.organization_id = $2 AND rr.status IN ('generated','partial_failed','failed')`,
          [runId, membership.organizationId]
        );
        return true;
      });
      if (changed) updated++;
    }
    return { checked, updated };
  }

  private previousDayPeriod(timezone: string) {
    const today = todayInZone(timezone);
    const localDate = addLocalDays(today, -1);
    const { startUtc, endUtc } = localDayBoundsUtc(localDate, timezone);
    return { localDate, periodStart: startUtc, periodEnd: endUtc };
  }

  async runTest(membership: AuthenticatedMembership, scheduleId: string, recipientMembershipId: string, period: 'today' | 'previous_day' = 'today') {
    const schedRes = await this.db.query(
      `SELECT id, name, timezone, organization_id
       FROM report_schedules
       WHERE id = $1 AND organization_id = $2`,
      [scheduleId, membership.organizationId]
    );

    if (schedRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Schedule not found' });
    }

    const target = await this.db.query(
      `SELECT rr.recipient_membership_id FROM report_recipients rr
       JOIN memberships m ON m.id = rr.recipient_membership_id AND m.organization_id = rr.organization_id
       JOIN users u ON u.id = m.user_id
       WHERE rr.schedule_id = $1 AND rr.organization_id = $2
         AND rr.recipient_membership_id = $3 AND rr.opted_in_at IS NOT NULL
         AND rr.opted_out_at IS NULL AND m.status = 'active'
         AND u.phone_e164 = rr.phone_e164_consented`,
      [scheduleId, membership.organizationId, recipientMembershipId]
    );
    if (!target.rows[0]) throw new UnprocessableEntityException({ code: 'RECIPIENT_NOT_READY', message: 'Penerima harus aktif, bernomor cocok, dan memiliki izin WA' });

    const schedule = schedRes.rows[0];
    const localDate = period === 'today' ? todayInZone(schedule.timezone) : addLocalDays(todayInZone(schedule.timezone), -1);
    const { startUtc: periodStart, endUtc: periodEnd } = localDayBoundsUtc(localDate, schedule.timezone);

    const processingToken = randomUUID();
    const runRes = await this.db.query(
      `INSERT INTO report_runs (
         organization_id, schedule_id, scheduled_for,
         period_start_at, period_end_at, status,
         processing_token, processing_lease_until
       ) VALUES ($1, $2, now(), $3, $4, 'generating', $5,
                 now() + interval '10 minutes')
       RETURNING id`,
      [
        membership.organizationId,
        scheduleId,
        periodStart.toISOString(),
        periodEnd.toISOString(),
        processingToken,
      ]
    );

    const runId = runRes.rows[0].id;

    try {
      const snapshot = await this.db.withTransaction(async (client) =>
        this.generateSnapshot(
          client,
          membership.organizationId,
          runId,
          schedule.name,
          schedule.timezone,
          localDate,
          periodStart,
          periodEnd
        )
      );

      const pdfKey = `reports/${membership.organizationId}/${runId}.pdf`;
      await this.renderAndStorePdf(pdfKey, snapshot);

      await this.db.query(
        `UPDATE report_runs
         SET summary_snapshot = $1::jsonb,
             pdf_storage_key = $2, generated_at = now(), updated_at = now()
         WHERE id = $3 AND organization_id = $4 AND processing_token = $5`,
        [JSON.stringify(snapshot), pdfKey, runId, membership.organizationId, processingToken]
      );

      const recipientsRes = await this.db.query(
        `SELECT recipient_membership_id, phone_e164_consented
         FROM report_recipients
         WHERE schedule_id = $1 AND organization_id = $2 AND opted_out_at IS NULL
           AND opted_in_at IS NOT NULL AND recipient_membership_id = $3`,
        [scheduleId, membership.organizationId, recipientMembershipId]
      );

      await this.createDeliveries(
        membership.organizationId,
        runId,
        scheduleId,
        recipientsRes.rows,
        snapshot,
        processingToken
      );

      if (config.WA_PROVIDER === 'waha') {
        try { await this.reconcileWahaRun(membership, runId); }
        catch { /* Provider status can be checked later without resending the PDF. */ }
      }

      const delivery = await this.db.query(
        `SELECT status FROM report_deliveries
         WHERE run_id = $1 AND organization_id = $2 AND recipient_membership_id = $3`,
        [runId, membership.organizationId, recipientMembershipId]
      );

      return {
        runId,
        status: 'generated',
        localDate,
        periodStartAt: periodStart.toISOString(),
        periodEndAt: periodEnd.toISOString(),
        recipientsCount: recipientsRes.rowCount,
        deliveryStatus: delivery.rows[0]?.status || 'not_created',
        snapshot,
        whatsappProvider: config.WA_PROVIDER,
      };
    } catch (err) {
      await this.db.query(
        `UPDATE report_runs
         SET status = 'queued', processing_token = NULL,
             processing_lease_until = NULL, updated_at = now()
         WHERE id = $1 AND organization_id = $2 AND processing_token = $3`,
        [runId, membership.organizationId, processingToken]
      );
      throw err;
    }
  }

  async getPdfHtml(membership: AuthenticatedMembership, runId: string): Promise<string> {
    const runRes = await this.db.query(
      `SELECT summary_snapshot FROM report_runs 
       WHERE id = $1 AND organization_id = $2`,
      [runId, membership.organizationId]
    );

    if (runRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Report run not found' });
    }

    const snapshot = runRes.rows[0].summary_snapshot;
    if (!snapshot) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Snapshot has not been generated for this run yet',
      });
    }

    return renderReportHtml(snapshot as ReportSummarySnapshot);
  }

  async getPdfBuffer(membership: AuthenticatedMembership, runId: string) {
    const runRes = await this.db.query(
      `SELECT id, pdf_storage_key, summary_snapshot, period_start_at
       FROM report_runs
       WHERE id = $1 AND organization_id = $2`,
      [runId, membership.organizationId]
    );

    if (runRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Report run not found' });
    }

    const run = runRes.rows[0];
    if (!run.summary_snapshot) {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: 'Snapshot has not been generated for this run yet',
      });
    }

    let key = run.pdf_storage_key || `reports/${membership.organizationId}/${runId}.pdf`;
    let object = await this.storage.getObject(key);

    if (!object) {
      // Backfill PDF untuk run lama/snapshot tanpa file nyata.
      const pdf = await renderReportPdf(
        renderReportHtml(run.summary_snapshot as ReportSummarySnapshot)
      );
      await this.storage.putObject(key, pdf, 'application/pdf', { 'run-id': runId });
      return { buffer: pdf, filename: this.pdfFilename(run.period_start_at) };
    }

    const chunks: Buffer[] = [];
    for await (const chunk of object.Body as any) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    return { buffer: Buffer.concat(chunks), filename: this.pdfFilename(run.period_start_at) };
  }

  private pdfFilename(periodStart: Date | string): string {
    const date = new Date(periodStart).toISOString().slice(0, 10);
    return `Laporan_Armada_${date}.pdf`;
  }

  private async renderAndStorePdf(key: string, snapshot: ReportSummarySnapshot) {
    const pdf = await renderReportPdf(renderReportHtml(snapshot));
    await this.storage.putObject(key, pdf, 'application/pdf', {
      'run-id': snapshot.runId,
      'schema-version': String(snapshot.schemaVersion),
    });
  }

  private async createDeliveries(
    organizationId: string,
    runId: string,
    scheduleId: string,
    recipients: RunRecipient[],
    snapshot: ReportSummarySnapshot,
    processingToken: string
  ) {
    const pdf = await this.getPdfBufferForDelivery(organizationId, runId);

    for (const recipient of recipients) {
      // Cek consent dan nomor tepat sebelum submit, bukan hanya saat generate.
      const recipientRes = await this.db.query(
        `SELECT rr.opted_out_at, rr.phone_e164_consented,
                m.status AS membership_status, u.phone_e164 AS user_phone
         FROM report_recipients rr
         JOIN memberships m
           ON rr.recipient_membership_id = m.id AND m.organization_id = rr.organization_id
         JOIN users u ON m.user_id = u.id
         WHERE rr.organization_id = $1
           AND rr.schedule_id = $2
           AND rr.recipient_membership_id = $3`,
        [organizationId, scheduleId, recipient.recipient_membership_id]
      );

      if (recipientRes.rowCount === 0) continue;
      const current = recipientRes.rows[0];

      const deliveryRes = await this.db.query(
        `INSERT INTO report_deliveries (
           organization_id, run_id, recipient_membership_id,
           phone_e164_snapshot, status, attempt_count
         ) VALUES ($1, $2, $3, $4, 'pending', 0)
         ON CONFLICT (run_id, recipient_membership_id) DO UPDATE
           SET updated_at = now()
         RETURNING id`,
        [
          organizationId,
          runId,
          recipient.recipient_membership_id,
          recipient.phone_e164_consented,
        ]
      );

      const deliveryId = deliveryRes.rows[0].id;

      const consentInvalid =
        current.opted_out_at !== null ||
        current.membership_status !== 'active' ||
        current.user_phone !== current.phone_e164_consented;

      if (consentInvalid) {
        const reason =
          current.opted_out_at !== null
            ? 'RECIPIENT_OPTED_OUT'
            : current.membership_status !== 'active'
            ? 'RECIPIENT_INACTIVE'
            : 'RECIPIENT_PHONE_CHANGED';

        await this.db.query(
          `UPDATE report_deliveries
           SET status = 'failed', last_error = $1, updated_at = now()
           WHERE id = $2`,
          [reason, deliveryId]
        );
        continue;
      }

      await this.db.query(
        `UPDATE report_deliveries
         SET attempt_count = attempt_count + 1, status = 'pending', updated_at = now()
         WHERE id = $1`,
        [deliveryId]
      );

      const attemptRes = await this.db.query(
        `INSERT INTO report_delivery_attempts (
           organization_id, delivery_id, attempt_no, status
         ) VALUES (
           $1, $2,
           (SELECT attempt_count FROM report_deliveries WHERE id = $2),
           'started'
         )
         RETURNING id, attempt_no`,
        [organizationId, deliveryId]
      );

      const bodyParams = this.whatsappBodyParameters(snapshot);
      const result = await sendReportDocument(
        {
          to: current.phone_e164_consented,
          pdf,
          filename: `Laporan_Armada_${snapshot.localDate}.pdf`,
          bodyParameters: bodyParams,
          caption: formatReportWhatsAppCaption(snapshot),
        },
        this.whatsappConfig()
      );

      const status =
        result.status === 'submitted'
          ? ReportDeliveryStatus.SUBMITTED
          : result.status === 'uncertain'
          ? ReportDeliveryStatus.UNCERTAIN
          : ReportDeliveryStatus.FAILED;

      await this.db.query(
        `UPDATE report_deliveries
         SET status = $1, wa_message_id = $2, last_error = $3,
             sent_at = CASE WHEN $1 = 'submitted' THEN now() ELSE sent_at END,
             updated_at = now()
         WHERE id = $4`,
        [status, result.waMessageId || null, result.errorMessage || null, deliveryId]
      );

      await this.db.query(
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

    // Jangan langsung completed: tunggu webhook final. failed hanya jika
    // seluruh delivery pasti gagal.
    await this.db.query(
      `UPDATE report_runs rr
       SET status = CASE
         WHEN NOT EXISTS (
           SELECT 1 FROM report_deliveries rd
           WHERE rd.run_id = rr.id AND rd.status IN ('pending','submitted','sent','delivered','read','uncertain')
         ) THEN 'failed'
         ELSE 'generated'
       END,
       processing_token = NULL, processing_lease_until = NULL,
       updated_at = now()
       WHERE rr.id = $1 AND rr.organization_id = $2 AND rr.processing_token = $3`,
      [runId, organizationId, processingToken]
    );
  }

  private async getPdfBufferForDelivery(organizationId: string, runId: string): Promise<Buffer> {
    const runRes = await this.db.query(
      `SELECT pdf_storage_key, summary_snapshot FROM report_runs
       WHERE id = $1 AND organization_id = $2`,
      [runId, organizationId]
    );

    if (runRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Report run not found' });
    }

    const run = runRes.rows[0];
    const key = run.pdf_storage_key || `reports/${organizationId}/${runId}.pdf`;
    let object = await this.storage.getObject(key);

    if (!object) {
      const pdf = await renderReportPdf(
        renderReportHtml(run.summary_snapshot as ReportSummarySnapshot)
      );
      await this.storage.putObject(key, pdf, 'application/pdf', { 'run-id': runId });
      return pdf;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of object.Body as any) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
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

  async recordConsent(
    membership: AuthenticatedMembership,
    targetMembershipId: string,
    dto: RecordConsentDto
  ) {
    const memRes = await this.db.query(
      `SELECT m.id, m.status, u.phone_e164
       FROM memberships m 
       JOIN users u ON m.user_id = u.id 
       WHERE m.id = $1 AND m.organization_id = $2`,
      [targetMembershipId, membership.organizationId]
    );

    if (memRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Target membership not found' });
    }

    if (memRes.rows[0].status !== 'active' || memRes.rows[0].phone_e164 !== dto.phoneE164) {
      throw new UnprocessableEntityException({ code: 'INVALID_RECIPIENT_PHONE', message: 'Nomor izin harus sama dengan nomor pengguna aktif' });
    }

    const updated = await this.db.query(
      `UPDATE report_recipients
       SET phone_e164_consented = $1, consent_source = $2, opted_in_at = COALESCE($3, now()), opted_out_at = NULL
       WHERE recipient_membership_id = $4 AND organization_id = $5`,
      [dto.phoneE164, dto.consentSource, dto.consentedAt || null, targetMembershipId, membership.organizationId]
    );

    if (updated.rowCount === 0) throw new UnprocessableEntityException({ code: 'RECIPIENT_NOT_SCHEDULED', message: 'Tambahkan pengguna ke jadwal laporan sebelum mencatat izin' });

    return { success: true };
  }

  async optOut(membership: AuthenticatedMembership, targetMembershipId: string) {
    await this.db.query(
      `UPDATE report_recipients
       SET opted_out_at = now()
       WHERE recipient_membership_id = $1 AND organization_id = $2`,
      [targetMembershipId, membership.organizationId]
    );
    return { success: true };
  }

  private async generateSnapshot(
    client: any,
    organizationId: string,
    runId: string,
    scheduleName: string,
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
           AND js.window_end_at < LEAST($2::timestamptz, now())`,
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
         AND (j.planned_date = $2::date OR (j.completed_at >= $3 AND j.completed_at < $4))
       ORDER BY j.created_at DESC
       LIMIT 100`,
      [organizationId, localDate, startIso, endIso]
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
        jobsCreated,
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

  /**
   * Ambil detail delivery + retry hanya untuk kegagalan pasti (failed).
   * Status uncertain tidak boleh di-retry otomatis.
   */
  async retryDelivery(membership: AuthenticatedMembership, deliveryId: string) {
    const deliveryRes = await this.db.query(
      `SELECT rd.id, rd.run_id, rd.status, rd.phone_e164_snapshot,
              rd.recipient_membership_id,
              rr.summary_snapshot, rr.schedule_id, rr.organization_id
       FROM report_deliveries rd
       JOIN report_runs rr ON rd.run_id = rr.id AND rr.organization_id = rd.organization_id
       WHERE rd.id = $1 AND rd.organization_id = $2`,
      [deliveryId, membership.organizationId]
    );

    if (deliveryRes.rowCount === 0) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Delivery not found' });
    }

    const delivery = deliveryRes.rows[0];

    if (delivery.status === 'uncertain') {
      return {
        status: 'RECONCILIATION_REQUIRED',
        message: 'Provider response was uncertain; verify with provider before retrying.',
      };
    }

    if (delivery.status !== 'failed') {
      throw new UnprocessableEntityException({
        code: 'INVALID_STATE',
        message: `Only failed deliveries can be retried (current: ${delivery.status})`,
      });
    }

    const pdf = await this.getPdfBufferForDelivery(membership.organizationId, delivery.run_id);
    const snapshot = delivery.summary_snapshot as ReportSummarySnapshot;

    const attemptRes = await this.db.query(
      `UPDATE report_deliveries
       SET attempt_count = attempt_count + 1, status = 'pending', updated_at = now()
       WHERE id = $1
       RETURNING attempt_count`,
      [deliveryId]
    );

    const attempt = await this.db.query(
      `INSERT INTO report_delivery_attempts (
         organization_id, delivery_id, attempt_no, status
       ) VALUES ($1, $2, $3, 'started') RETURNING id`,
      [membership.organizationId, deliveryId, attemptRes.rows[0].attempt_count]
    );

    const result = await sendReportDocument(
      {
        to: delivery.phone_e164_snapshot,
        pdf,
        filename: `Laporan_Armada_${snapshot.localDate}.pdf`,
        bodyParameters: this.whatsappBodyParameters(snapshot),
        caption: formatReportWhatsAppCaption(snapshot),
      },
      this.whatsappConfig()
    );

    const status =
      result.status === 'submitted'
        ? ReportDeliveryStatus.SUBMITTED
        : result.status === 'uncertain'
        ? ReportDeliveryStatus.UNCERTAIN
        : ReportDeliveryStatus.FAILED;

    await this.db.query(
      `UPDATE report_deliveries
       SET status = $1, wa_message_id = $2, last_error = $3, updated_at = now()
       WHERE id = $4`,
      [status, result.waMessageId || null, result.errorMessage || null, deliveryId]
    );

    await this.db.query(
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
        attempt.rows[0].id,
      ]
    );

    return { id: deliveryId, status };
  }
}
