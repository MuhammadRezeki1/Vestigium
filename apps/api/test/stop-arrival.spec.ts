import { describe, expect, it } from 'vitest';
import { RoleCode, StopEventType, CreateStopEventSchema } from '@fleetops/contracts';
import { StopsService } from '../src/modules/stops/stops.service.js';
import type { AuthenticatedMembership } from '../src/common/types.js';

const orgId = '11111111-1111-4111-8111-111111111111';
const memberId = '22222222-2222-4222-8222-222222222222';
const jobId = '33333333-3333-4333-8333-333333333333';
const stopId = '44444444-4444-4444-8444-444444444444';
const tripId = '55555555-5555-4555-8555-555555555555';
const gpsId = '66666666-6666-4666-8666-666666666666';
const eventId = '77777777-7777-4777-8777-777777777777';

const membership = {
  id: memberId,
  organizationId: orgId,
  roleCode: RoleCode.DRIVER,
} as AuthenticatedMembership;

function createHarness(fix?: Record<string, unknown>, existingEvent = false) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('FROM job_stops js') && sql.includes('FOR UPDATE')) {
        return { rowCount: 1, rows: [{ id: stopId, job_id: jobId, sequence_no: 1, stop_type: 'pickup', status: 'pending' }] };
      }
      if (sql.includes('FROM dispatch_assignments da')) {
        return { rowCount: 1, rows: [{ id: eventId, trip_id: tripId }] };
      }
      if (sql.includes('FROM stop_events') && sql.includes('client_event_id')) {
        return existingEvent
          ? { rowCount: 1, rows: [{ id: eventId, event_type: 'arrived', occurred_at: new Date().toISOString() }] }
          : { rowCount: 0, rows: [] };
      }
      if (sql.includes('AS pending')) return { rowCount: 1, rows: [{ pending: 0 }] };
      if (sql.includes('FROM gps_points gp')) {
        return fix ? { rowCount: 1, rows: [{ id: gpsId, ...fix }] } : { rowCount: 0, rows: [] };
      }
      if (sql.includes('INSERT INTO stop_events')) {
        return { rowCount: 1, rows: [{ id: eventId, event_type: 'arrived', occurred_at: new Date().toISOString() }] };
      }
      if (sql.includes('UPDATE job_stops')) return { rowCount: 1, rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const db = { withTransaction: async (callback: (client: typeof client) => Promise<unknown>) => callback(client) };
  const service = new StopsService(db as any, {} as any, {} as any);
  const dto = CreateStopEventSchema.parse({
    clientEventId: '88888888-8888-4888-8888-888888888888',
    eventType: StopEventType.ARRIVED,
    occurredAt: new Date().toISOString(),
    latitude: 0,
    longitude: 0,
  });
  return { service, calls, dto };
}

describe('GPS-04 server arrival validation', () => {
  const validFix = { captured_fresh: true, received_fresh: true, accuracy_m: '12', distance_m: '60' };

  it.each([
    ['missing sample', undefined, 'GPS_REQUIRED'],
    ['old device sample', { ...validFix, captured_fresh: false }, 'GPS_STALE'],
    ['old server receipt', { ...validFix, received_fresh: false }, 'GPS_STALE'],
    ['poor accuracy', { ...validFix, accuracy_m: '51' }, 'GPS_INACCURATE'],
    ['outside stop', { ...validFix, distance_m: '101' }, 'OUTSIDE_STOP_RADIUS'],
  ])('rejects %s without writing an event', async (_case, fix, code) => {
    const { service, calls, dto } = createHarness(fix);
    await expect(service.createEvent(membership, stopId, dto)).rejects.toMatchObject({
      response: { code },
    });
    expect(calls.some(({ sql }) => sql.includes('INSERT INTO stop_events'))).toBe(false);
    expect(calls.some(({ sql }) => sql.includes('UPDATE job_stops'))).toBe(false);
  });

  it('writes the accepted server GPS position, ignoring request coordinates', async () => {
    const { service, calls, dto } = createHarness(validFix);
    const result = await service.createEvent(membership, stopId, dto);
    expect(result.stopStatus).toBe('arrived');
    const gpsLookup = calls.find(({ sql }) => sql.includes('FROM gps_points gp'))!;
    expect(gpsLookup.params).toEqual([tripId, stopId, orgId]);
    const insert = calls.find(({ sql }) => sql.includes('INSERT INTO stop_events'))!;
    expect(insert.sql).toContain('SELECT position FROM gps_points');
    expect(insert.params[9]).toBe(gpsId);
    expect(insert.params).not.toContain(0);
  });

  it('keeps accepted clientEventId retries idempotent after the GPS fix ages', async () => {
    const { service, calls, dto } = createHarness(undefined, true);
    const result = await service.createEvent(membership, stopId, dto);
    expect(result.deduplicated).toBe(true);
    expect(calls.some(({ sql }) => sql.includes('FROM gps_points gp'))).toBe(false);
  });
});
