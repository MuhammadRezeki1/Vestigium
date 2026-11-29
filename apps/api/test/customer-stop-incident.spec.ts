import { describe, expect, it, vi } from 'vitest';
import { CreateCustomerSchema, GeocodeAddressSchema, UpdateCustomerSchema, UpdateJobStopSchema } from '@fleetops/contracts';
import { CustomersController } from '../src/modules/customers/customers.controller.js';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import { IncidentsService } from '../src/modules/incidents/incidents.service.js';

const membership = { id: '00000000-0000-4000-8000-000000000001', organizationId: '00000000-0000-4000-8000-000000000002', roleCode: 'operator' } as any;
const otherId = '00000000-0000-4000-8000-000000000003';

describe('customer and stop validation at API boundary', () => {
  it('rejects invalid address, incomplete coordinates, and empty stop changes', () => {
    expect(GeocodeAddressSchema.safeParse('PT').success).toBe(false);
    expect(CreateCustomerSchema.safeParse({ name: 'PT DEMO', address: 'Alamat DEMO', latitude: -6.2, longitude: 106.8 }).success).toBe(true);
    expect(UpdateCustomerSchema.safeParse({ latitude: -6.2 }).success).toBe(false);
    expect(UpdateCustomerSchema.safeParse({ address: 'Alamat DEMO', latitude: -6.2, longitude: 106.8 }).success).toBe(true);
    expect(UpdateJobStopSchema.safeParse({}).success).toBe(false);
    expect(UpdateJobStopSchema.safeParse({ latitude: -6.2 }).success).toBe(false);
    expect(UpdateJobStopSchema.safeParse({ address: 'Alamat baru', latitude: -6.2, longitude: 106.8 }).success).toBe(true);
  });

  it('updates customers only in the session organization and clears a stale point on address-only change', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ id: otherId, name: 'PT DEMO', address: 'Alamat baru', latitude: null, longitude: null }] });
    const result = await new CustomersController({ query } as any).update({ organizationId: membership.organizationId } as any, otherId, { address: 'Alamat baru' });
    expect(result.data.latitude).toBeNull();
    expect(query.mock.calls[0][0]).toContain('WHEN $8::boolean THEN NULL ELSE location');
    expect(query.mock.calls[0][0]).toContain('organization_id = $2');
    expect(query.mock.calls[0][1][1]).toBe(membership.organizationId);
  });

  it('does not delete customers referenced by a job', async () => {
    const query = vi.fn().mockResolvedValue({ rowCount: 1, rows: [{ '?column?': 1 }] });
    await expect(new CustomersController({ query } as any).remove({ organizationId: membership.organizationId } as any, otherId))
      .rejects.toMatchObject({ response: { code: 'CUSTOMER_IN_USE' } });
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('stop changes preserve historical routes', () => {
  it('rejects edit after any trip exists before updating the stop', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ status: 'scheduled' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ '?column?': 1 }], rowCount: 1 });
    const service = new JobsService({ withTransaction: (callback: any) => callback({ query }) } as any);
    await expect(service.updateStop(membership, otherId, otherId, { address: 'Alamat baru' }))
      .rejects.toMatchObject({ response: { code: 'TRIP_EXISTS' } });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls.every(call => !String(call[0]).includes('UPDATE job_stops'))).toBe(true);
  });

  it('rejects deletion that would leave only one stop', async () => {
    const pickupId = otherId;
    const dropoffId = '00000000-0000-4000-8000-000000000004';
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ status: 'draft' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [
        { id: pickupId, sequence_no: 1, stop_type: 'pickup', status: 'pending' },
        { id: dropoffId, sequence_no: 2, stop_type: 'dropoff', status: 'pending' },
      ], rowCount: 2 });
    const service = new JobsService({ withTransaction: (callback: any) => callback({ query }) } as any);
    await expect(service.deleteStop(membership, otherId, dropoffId))
      .rejects.toMatchObject({ response: { code: 'INVALID_ROUTE' } });
    expect(query.mock.calls.every(call => !String(call[0]).includes('DELETE FROM job_stops'))).toBe(true);
  });
});

describe('incident detail vehicle and tenant scope', () => {
  it('loads the vehicle from the assignment at report time and restricts a driver to their own report', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: otherId, vehicle_code: 'VAN-DEMO', vehicle_plate: 'DEMO' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const service = new IncidentsService({ query } as any, {} as any);
    const detail = await service.getById({ ...membership, roleCode: 'driver' }, otherId);
    expect(detail.vehicle_code).toBe('VAN-DEMO');
    expect(query.mock.calls[0][0]).toContain('da.assigned_at <= i.created_at');
    expect(query.mock.calls[0][0]).toContain('v.id = COALESCE(i.vehicle_id, ia.vehicle_id)');
    expect(query.mock.calls[0][1]).toEqual([otherId, membership.organizationId, membership.id]);
  });
});
