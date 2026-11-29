import {
  Controller,
  Get,
  Post,
  Query,
  Body,
  Req,
  Headers,
  Res,
  HttpCode,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import crypto from 'crypto';
import { config } from '@fleetops/config';
import { DatabaseService } from '../../common/database.service.js';

@Controller('whatsapp/webhook')
export class WhatsAppWebhookController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  verifySubscription(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
    @Res() res: Response
  ) {
    if (mode === 'subscribe' && token === config.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
      return res.status(200).send(challenge);
    }
    throw new ForbiddenException('Invalid verify token');
  }

  @Post()
  @HttpCode(200)
  async handleWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-hub-signature-256') signature: string | undefined,
    @Body() body: any
  ) {
    // Verifikasi signature pada raw body, bukan pada JSON yang sudah di-parse.
    if (config.WHATSAPP_APP_SECRET) {
      if (!signature) {
        throw new UnauthorizedException({
          code: 'UNAUTHENTICATED',
          message: 'Missing webhook signature',
        });
      }

      const raw = req.rawBody || Buffer.from(JSON.stringify(body ?? {}));
      const expected =
        'sha256=' + crypto.createHmac('sha256', config.WHATSAPP_APP_SECRET).update(raw).digest('hex');

      const supplied = Buffer.from(signature);
      const expectedBuf = Buffer.from(expected);
      if (
        supplied.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(supplied, expectedBuf)
      ) {
        throw new UnauthorizedException({
          code: 'UNAUTHENTICATED',
          message: 'Invalid webhook signature',
        });
      }
    }

    // Process entry -> changes -> value -> statuses
    const affectedRuns = new Set<string>();
    try {
      const entry = body?.entry?.[0];
      const change = entry?.changes?.[0];
      const value = change?.value;
      const statuses = value?.statuses || [];

      for (const st of statuses) {
        const waMsgId = st.id;
        const statusStr = st.status; // 'sent', 'delivered', 'read', 'failed'
        const timestamp = st.timestamp ? new Date(parseInt(st.timestamp, 10) * 1000) : new Date();

        // Update delivery without regressing status. delivered/read dapat
        // memperbaiki status failed yang ternyata diterima provider.
        const precedence: Record<string, number> = {
          pending: 0,
          submitted: 1,
          sent: 2,
          failed: 3,
          delivered: 4,
          read: 5,
        };

        const existingDel = await this.db.query(
          'SELECT id, status, run_id FROM report_deliveries WHERE wa_message_id = $1',
          [waMsgId]
        );

        if (existingDel.rowCount && existingDel.rowCount > 0) {
          affectedRuns.add(existingDel.rows[0].run_id);
          const currentStatus = existingDel.rows[0].status;
          const currentPrec = precedence[currentStatus] || 0;
          const newPrec = precedence[statusStr] || 0;

          if (newPrec > currentPrec) {
            await this.db.query(
              `UPDATE report_deliveries 
               SET status = $1,
                   sent_at = CASE WHEN $1 IN ('sent','delivered','read') THEN COALESCE(sent_at, $2) ELSE sent_at END,
                   delivered_at = CASE WHEN $1 IN ('delivered','read') THEN COALESCE(delivered_at, $2) ELSE delivered_at END,
                   updated_at = now()
               WHERE id = $3`,
              [statusStr, timestamp, existingDel.rows[0].id]
            );
          }
        }
      }
    } catch (err) {
      console.error('Error handling WhatsApp webhook:', err);
    }

    // Finalisasi status run hanya bila tidak ada lagi delivery yang menunggu
    // webhook. Run tetap generated selama masih ada submitted/sent/uncertain.
    for (const runId of affectedRuns) {
      await this.db.query(
        `UPDATE report_runs rr
         SET status = CASE
           WHEN EXISTS (
             SELECT 1 FROM report_deliveries rd
             WHERE rd.run_id = rr.id
               AND rd.status IN ('pending','submitted','sent','uncertain')
           ) THEN rr.status
           WHEN EXISTS (
             SELECT 1 FROM report_deliveries rd
             WHERE rd.run_id = rr.id AND rd.status IN ('delivered','read')
           ) AND EXISTS (
             SELECT 1 FROM report_deliveries rd
             WHERE rd.run_id = rr.id AND rd.status = 'failed'
           ) THEN 'partial_failed'
           WHEN EXISTS (
             SELECT 1 FROM report_deliveries rd
             WHERE rd.run_id = rr.id AND rd.status IN ('delivered','read')
           ) THEN 'completed'
           ELSE 'failed'
         END,
         updated_at = now()
         WHERE rr.id = $1 AND rr.status IN ('generated','partial_failed','failed')`,
        [runId]
      );
    }

    return { status: 'ok' };
  }
}

