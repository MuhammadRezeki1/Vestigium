import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  ConflictException,
} from '@nestjs/common';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import crypto from 'crypto';
import { DatabaseService } from './database.service.js';
import { FleetOpsRequest } from './types.js';

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly db: DatabaseService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    const req = context.switchToHttp().getRequest<FleetOpsRequest>();
    const idempotencyKey = req.headers['idempotency-key'] as string;

    if (!idempotencyKey || req.method !== 'POST') {
      return next.handle();
    }

    const orgId = req.organizationId;
    const memberId = req.membership?.id;

    if (!orgId || !memberId) {
      return next.handle();
    }

    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(req.body || {}))
      .digest('hex');

    // Check existing idempotency record
    const existing = await this.db.query(
      `SELECT id, request_hash, response_status, response_body, expires_at
       FROM idempotency_records
       WHERE organization_id = $1 AND membership_id = $2 AND method = $3 AND path = $4 AND idempotency_key = $5`,
      [orgId, memberId, req.method, req.path, idempotencyKey]
    );

    if (existing.rowCount && existing.rowCount > 0) {
      const record = existing.rows[0];

      if (record.request_hash !== requestHash) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Idempotency key re-used with different request payload',
        });
      }

      if (record.response_status !== null) {
        // Return cached response!
        return of(record.response_body);
      }
    } else {
      // Reserve idempotency record
      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000); // 24 hours
      await this.db.query(
        `INSERT INTO idempotency_records 
          (organization_id, membership_id, method, path, idempotency_key, request_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (organization_id, membership_id, method, path, idempotency_key) DO NOTHING`,
        [orgId, memberId, req.method, req.path, idempotencyKey, requestHash, expiresAt]
      );
    }

    return next.handle().pipe(
      tap(async (responseBody) => {
        try {
          await this.db.query(
            `UPDATE idempotency_records
             SET response_status = 200, response_body = $1
             WHERE organization_id = $2 AND membership_id = $3 AND method = $4 AND path = $5 AND idempotency_key = $6`,
            [JSON.stringify(responseBody), orgId, memberId, req.method, req.path, idempotencyKey]
          );
        } catch (err) {
          console.error('Failed to update idempotency response:', err);
        }
      })
    );
  }
}

