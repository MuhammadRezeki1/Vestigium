import { describe, expect, it, vi } from 'vitest';
import { CreateCustomerSchema, CreateJobSchema, UpdateJobSchema } from '@fleetops/contracts';
import { DispatchService } from '../src/modules/dispatch/dispatch.service.js';
import { MapService } from '../src/modules/map/map.service.js';

const pickup = { sequenceNo: 1, stopType: 'pickup', address: 'Gudang DEMO', latitude: -6.2, longitude: 106.8 };
const dropoff = { sequenceNo: 2, stopType: 'dropoff', address: 'Toko DEMO', latitude: -6.3, longitude: 106.9 };
const baseJob = { referenceNo: 'DEMO-ROUTE', title: 'Rute DEMO', plannedDate: '2026-11-22' };

describe('route and customer API validation', () => {
  it('requires pickup #1, dropoff, and consecutive numbers on create and update', () => {
    expect(CreateJobSchema.safeParse({ ...baseJob, stops: [pickup, dropoff] }).success).toBe(true);
    expect(CreateJobSchema.safeParse({ ...baseJob, stops: [dropoff, pickup] }).success).toBe(false);
    expect(CreateJobSchema.safeParse({ ...baseJob, stops: [pickup] }).success).toBe(false);
    expect(UpdateJobSchema.safeParse({ stops: [pickup, { ...dropoff, sequenceNo: 3 }] }).success).toBe(false);
  });

  it('requires paired finite customer coordinates and an address', () => {
    expect(CreateCustomerSchema.safeParse({ name: 'Klien DEMO', address: 'Alamat DEMO', latitude: -6.2, longitude: 106.8 }).success).toBe(true);
    expect(CreateCustomerSchema.safeParse({ name: 'Klien DEMO', latitude: -6.2 }).success).toBe(false);
    expect(CreateCustomerSchema.safeParse({ name: 'Klien DEMO', latitude: -6.2, longitude: 106.8 }).success).toBe(false);
  });
});

describe('operator map and assignment backend scope', () => {
  const membership = { id: 'member-a', organizationId: 'org-a', roleCode: 'operator' } as any;

  it.each(['in_service', 'out_of_service'])('rejects %s vehicle before assignment insert', async status => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'job-a', status: 'scheduled', version: 1 }] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'driver-a', role_code: 'driver', status: 'active' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'vehicle-a', status }] });
    const db = { withTransaction: (fn: any) => fn({ query }) } as any;
    await expect(new DispatchService(db).assign(membership, 'job-a', {
      driverMembershipId: 'driver-a', vehicleId: 'vehicle-a',
    })).rejects.toMatchObject({ response: { code: 'INVALID_STATE' } });
    expect(query).toHaveBeenCalledTimes(4);
    expect(query.mock.calls[3][1]).toEqual(['vehicle-a', 'org-a']);
  });

  it('scopes stop map query to session organization', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const result = await new MapService({ query } as any).getStops(membership);
    expect(result).toEqual([]);
    expect(query.mock.calls[0][1]).toEqual(['org-a']);
    expect(query.mock.calls[0][0]).toContain('j.organization_id = $1');
  });
});
