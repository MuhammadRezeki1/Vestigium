import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedMembership } from '../src/common/types.js';
import type { DatabaseService } from '../src/common/database.service.js';
import type { StorageService } from '../src/common/storage.service.js';

vi.mock('@fleetops/config', () => ({ config: {
  WA_PROVIDER: 'waha', WAHA_BASE_URL: 'http://waha.internal:3000',
  WAHA_API_KEY: 'test-key', WAHA_SESSION: 'default',
} }));
import { ReportsService } from '../src/modules/reports/reports.service.js';

const membership = { organizationId: '11111111-1111-4111-8111-111111111111' } as AuthenticatedMembership;
const runId = '22222222-2222-4222-8222-222222222222';
const messageId = 'true_628123456789@c.us_TEST';
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

describe('rekonsiliasi delivery WAHA', () => {
  it('membaca ACK dari provider dan menaikkan status dengan audit tanpa mengirim pesan', async () => {
    const client = { query: vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'delivery-id', status: 'submitted', wa_message_id: messageId }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 }) };
    const db = { query: vi.fn()
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: runId }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'delivery-id', wa_message_id: messageId }] }),
      withTransaction: vi.fn((callback) => callback(client)) } as unknown as DatabaseService;
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ id: messageId, fromMe: true, ackName: 'DEVICE' }));
    globalThis.fetch = fetchMock as any;
    const result = await new ReportsService(db, {} as StorageService).reconcileWahaRun(membership, runId);
    expect(result).toEqual({ checked: 1, updated: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/chats/all/messages/');
    expect(fetchMock.mock.calls[0][1].method).toBeUndefined();
    expect(client.query.mock.calls[1][1]).toEqual(['delivery-id', 'delivered', membership.organizationId]);
    expect(client.query.mock.calls[2][0]).toContain('report_delivery_events');
    expect(db.query.mock.calls[1][1]).toEqual([runId, membership.organizationId]);
  });

  it('mengabaikan pesan yang ID atau arah kirimnya tidak cocok', async () => {
    const db = { query: vi.fn()
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: runId }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'delivery-id', wa_message_id: messageId }] }),
      withTransaction: vi.fn() } as unknown as DatabaseService;
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ id: 'another-id', fromMe: true, ackName: 'DEVICE' })) as any;
    expect(await new ReportsService(db, {} as StorageService).reconcileWahaRun(membership, runId)).toEqual({ checked: 0, updated: 0 });
    expect(db.withTransaction).not.toHaveBeenCalled();
  });
});
