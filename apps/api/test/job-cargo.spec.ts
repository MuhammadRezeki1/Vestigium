import { describe, expect, it, vi } from 'vitest';
import { JobsService } from '../src/modules/jobs/jobs.service.js';

const membership = {
  id: '00000000-0000-4000-8000-000000000001',
  organizationId: '00000000-0000-4000-8000-000000000002',
  roleCode: 'operator',
} as any;
const jobId = '00000000-0000-4000-8000-000000000003';
const pickupId = '00000000-0000-4000-8000-000000000004';
const dropoffId = '00000000-0000-4000-8000-000000000005';

describe('dropoff cargo follows the preceding pickup', () => {
  it('synchronizes cargo inside the create transaction even if the client supplies a different dropoff value', async () => {
    const query = vi.fn(async (sql: string, _params?: unknown[]) => sql.includes('INSERT INTO jobs')
      ? { rows: [{ id: jobId }], rowCount: 1 }
      : { rows: [], rowCount: 0 });
    const service = new JobsService({ withTransaction: (callback: any) => callback({ query }) } as any);
    await service.create(membership, {
      referenceNo: 'CARGO-01', title: 'Pengiriman semen', plannedDate: '2026-12-09',
      stops: [
        { sequenceNo: 1, stopType: 'pickup', address: 'Gudang', latitude: -6.2, longitude: 106.8, itemsDescription: 'Semen' },
        { sequenceNo: 2, stopType: 'dropoff', address: 'Toko', latitude: -6.3, longitude: 106.9, itemsDescription: 'Barang lain' },
      ],
    } as any);

    const calls = query.mock.calls.map(([sql]) => sql);
    const syncIndex = calls.findIndex(sql => sql.includes('UPDATE job_stops target'));
    expect(syncIndex).toBeGreaterThan(calls.findLastIndex(sql => sql.includes('INSERT INTO job_stops')));
    expect(calls[syncIndex]).toContain("pickup.sequence_no < dropoff.sequence_no");
    expect(calls[syncIndex]).toContain('target.organization_id = $1');
    expect(query.mock.calls[syncIndex][1]).toEqual([membership.organizationId, jobId]);
  });

  it('synchronizes existing dropoffs after a pickup edit and returns the stored value', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ status: 'draft' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [
        { id: pickupId, sequence_no: 1, stop_type: 'pickup', status: 'pending' },
        { id: dropoffId, sequence_no: 2, stop_type: 'dropoff', status: 'pending' },
      ], rowCount: 2 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ id: pickupId, itemsDescription: 'Semen baru' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [{ itemsDescription: 'Semen baru' }], rowCount: 1 });
    const service = new JobsService({ withTransaction: (callback: any) => callback({ query }) } as any);
    const result = await service.updateStop(membership, jobId, pickupId, { itemsDescription: 'Semen baru' });

    expect(result.itemsDescription).toBe('Semen baru');
    const sql = query.mock.calls.map(([statement]) => String(statement));
    expect(sql.findIndex(statement => statement.includes('UPDATE job_stops target')))
      .toBeGreaterThan(sql.findIndex(statement => statement.includes('UPDATE job_stops SET')));
  });
});
