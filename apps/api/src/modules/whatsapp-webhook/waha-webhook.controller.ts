import { Body, Controller, Headers, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Request } from 'express';
import { config } from '@fleetops/config';
import { DatabaseService } from '../../common/database.service.js';

const STATUS: Record<string, string> = { ERROR: 'failed', SERVER: 'sent', DEVICE: 'delivered', READ: 'read', PLAYED: 'read' };
const RANK: Record<string, number> = { pending: 0, submitted: 1, uncertain: 1, sent: 3, failed: 3.5, delivered: 4, read: 5 };

@Controller('whatsapp/waha/webhook')
export class WahaWebhookController {
  constructor(private readonly db: DatabaseService) {}

  @Post()
  @HttpCode(200)
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-webhook-hmac') signature: string | undefined,
    @Headers('x-webhook-hmac-algorithm') algorithm: string | undefined, @Body() body: any) {
    if (!config.WAHA_WEBHOOK_HMAC_KEY || !req.rawBody || algorithm !== 'sha512' || !signature || !/^[a-f0-9]{128}$/i.test(signature)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
    const expected = createHmac('sha512', config.WAHA_WEBHOOK_HMAC_KEY).update(req.rawBody).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new UnauthorizedException('Invalid webhook signature');
    if (body?.event !== 'message.ack' || body?.session !== config.WAHA_SESSION || body?.payload?.fromMe !== true) return { status: 'ignored' };
    const id = body.payload.id;
    const status = STATUS[body.payload.ackName];
    if (typeof id !== 'string' || !status) return { status: 'ignored' };

    await this.db.withTransaction(async (client) => {
      const result = await client.query('SELECT id, organization_id, status, run_id FROM report_deliveries WHERE wa_message_id = $1 FOR UPDATE', [id]);
      if (!result.rowCount) return;
      const row = result.rows[0];
      if ((RANK[status] ?? 0) > (RANK[row.status] ?? 0)) {
        await client.query(
          `UPDATE report_deliveries SET status = $2,
           sent_at = CASE WHEN $2 IN ('sent','delivered','read') THEN COALESCE(sent_at, now()) ELSE sent_at END,
           delivered_at = CASE WHEN $2 IN ('delivered','read') THEN COALESCE(delivered_at, now()) ELSE delivered_at END,
           updated_at = now() WHERE id = $1`, [row.id, status]);
        await client.query(
          `INSERT INTO report_delivery_events (organization_id, delivery_id, provider, wa_message_id, from_status, to_status)
           VALUES ($1,$2,'waha',$3,$4,$5)`, [row.organization_id, row.id, id, row.status, status]);
      }
      await client.query(
        `UPDATE report_runs rr SET status = CASE
           WHEN EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status IN ('pending','submitted','sent','uncertain')) THEN rr.status
           WHEN EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status = 'failed')
             AND EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status IN ('delivered','read')) THEN 'partial_failed'
           WHEN EXISTS (SELECT 1 FROM report_deliveries d WHERE d.run_id = rr.id AND d.status IN ('delivered','read')) THEN 'completed'
           ELSE 'failed' END, updated_at = now()
         WHERE rr.id = $1 AND rr.status IN ('generated','partial_failed','failed')`, [row.run_id]);
    });
    return { status: 'ok' };
  }
}
