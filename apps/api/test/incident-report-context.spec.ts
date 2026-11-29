import { describe, expect, it } from 'vitest';
import { IncidentReportContextQuerySchema, RoleCode } from '@fleetops/contracts';
import { IncidentsService } from '../src/modules/incidents/incidents.service.js';
import type { AuthenticatedMembership } from '../src/common/types.js';

const orgId = '11111111-1111-4111-8111-111111111111';
const memberId = '22222222-2222-4222-8222-222222222222';
const jobId = '33333333-3333-4333-8333-333333333333';
const vehicleId = '44444444-4444-4444-8444-444444444444';
const membership = { id: memberId, organizationId: orgId, roleCode: RoleCode.DRIVER } as AuthenticatedMembership;

function harness({ jobExists = true, assigned = true } = {}) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT id FROM jobs')) return { rowCount: jobExists ? 1 : 0, rows: jobExists ? [{ id: jobId }] : [] };
      if (sql.startsWith('SELECT id FROM vehicles')) return { rowCount: jobExists ? 1 : 0, rows: jobExists ? [{ id: vehicleId, code: 'DEMO-01' }] : [] };
      if (sql.startsWith('SELECT id, code FROM vehicles')) return { rowCount: 1, rows: [{ id: vehicleId, code: 'DEMO-01' }] };
      if (sql.includes('SELECT id FROM dispatch_assignments')) return { rowCount: assigned ? 1 : 0, rows: assigned ? [{ id: 'assignment' }] : [] };
      if (sql.includes('FROM jobs j')) return { rowCount: 1, rows: [{ id: jobId, reference_no: 'DEMO-JOB', title: 'Demo', status: 'in_progress', vehicle_id: vehicleId, vehicle_code: 'DEMO-01' }] };
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const db = { withTransaction: async (callback: (client: typeof client) => Promise<unknown>) => callback(client) };
  return { service: new IncidentsService(db as any, {} as any), calls };
}

describe('incident report context', () => {
  it('requires one valid subject UUID before looking up data', () => {
    expect(IncidentReportContextQuerySchema.safeParse({ jobId }).success).toBe(true);
    expect(IncidentReportContextQuerySchema.safeParse({ jobId, vehicleId }).success).toBe(false);
    expect(IncidentReportContextQuerySchema.safeParse({ jobId: 'bad-id' }).success).toBe(false);
  });

  it('returns only the assigned job summary scoped to organization and driver', async () => {
    const { service, calls } = harness();
    const context = await service.getReportContext(membership, { jobId });
    expect(context.job).toMatchObject({ id: jobId, referenceNo: 'DEMO-JOB', assignment: { vehicleId } });
    expect(calls[0].params).toEqual([jobId, orgId]);
    expect(calls[1].params).toEqual([orgId, jobId, memberId]);
    expect(calls[2].params).toEqual([jobId, orgId, memberId]);
    expect(calls[2].sql).not.toContain('job_stops');
  });

  it('rejects a job outside the organization before returning a summary', async () => {
    const { service, calls } = harness({ jobExists: false });
    await expect(service.getReportContext(membership, { jobId })).rejects.toMatchObject({ response: { code: 'NOT_FOUND' } });
    expect(calls).toHaveLength(1);
  });

  it('rejects a job assigned to another driver', async () => {
    const { service, calls } = harness({ assigned: false });
    await expect(service.getReportContext(membership, { jobId })).rejects.toMatchObject({ response: { code: 'FORBIDDEN' } });
    expect(calls.some(({ sql }) => sql.includes('FROM jobs j'))).toBe(false);
  });

  it('validates ownership of a vehicle-only report', async () => {
    const { service, calls } = harness();
    const context = await service.getReportContext(membership, { vehicleId });
    expect(context.vehicle).toEqual({ id: vehicleId, code: 'DEMO-01' });
    expect(calls[0].params).toEqual([vehicleId, orgId]);
    expect(calls[1].params).toEqual([orgId, vehicleId, memberId]);
  });
});
