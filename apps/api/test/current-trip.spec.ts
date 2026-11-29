import { describe, expect, it } from 'vitest';
import { RoleCode } from '@fleetops/contracts';
import { TripsService } from '../src/modules/trips/trips.service.js';
import type { AuthenticatedMembership } from '../src/common/types.js';

const membership = {
  id: '11111111-1111-4111-8111-111111111111',
  organizationId: '22222222-2222-4222-8222-222222222222',
  roleCode: RoleCode.DRIVER,
} as AuthenticatedMembership;

function harness(row?: Record<string, unknown>) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const db = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
    },
  };
  return { service: new TripsService(db as any, {} as any), calls };
}

describe('current driver trip context', () => {
  const row = {
    trip_id: '33333333-3333-4333-8333-333333333333',
    job_id: '44444444-4444-4444-8444-444444444444',
    vehicle_id: '55555555-5555-4555-8555-555555555555',
    reference_no: 'DEMO-JOB',
    title: 'Demo',
    vehicle_code: 'DEMO-01',
    ended_at: null,
  };

  it('selects the open trip by session membership without a job-list limit', async () => {
    const { service, calls } = harness(row);
    const result = await service.getCurrentDriverTrip(membership);
    expect(result.activeTrip).toMatchObject({ tripId: row.trip_id, jobId: row.job_id, vehicleId: row.vehicle_id });
    expect(result.endedTrip).toBeNull();
    expect(calls[0].params).toEqual([membership.organizationId, membership.id]);
    expect(calls[0].sql).toContain('ORDER BY (t.ended_at IS NULL) DESC');
    expect(calls[0].sql).toContain('LIMIT 1');
  });

  it('returns a recent ended trip only when no open trip was selected', async () => {
    const { service } = harness({ ...row, ended_at: new Date().toISOString() });
    const result = await service.getCurrentDriverTrip(membership);
    expect(result.activeTrip).toBeNull();
    expect(result.endedTrip).toMatchObject({ tripId: row.trip_id, jobReference: 'DEMO-JOB' });
  });

  it('returns an empty context when this driver has no eligible trip', async () => {
    const { service } = harness();
    expect(await service.getCurrentDriverTrip(membership)).toEqual({ activeTrip: null, endedTrip: null });
  });
});
