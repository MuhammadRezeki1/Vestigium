import { describe, expect, it, vi } from 'vitest';
import { DashboardService } from '../src/modules/dashboard/dashboard.service.js';

vi.mock('@fleetops/config', () => ({ config: { GPS_STALE_SECONDS: 120 } }));

describe('dashboard trend', () => {
  it('fills empty local days and scopes event aggregation to the session organization', async () => {
    const db = { query: vi.fn(async () => ({ rows: [] })) };
    const service = new DashboardService(db as any);
    const result = await service.trend({ organizationId: 'org-a', timezone: 'Asia/Jakarta' } as any);
    expect(result.days).toHaveLength(7);
    expect(result.days.every((day) => day.created === 0 && day.completed === 0 && day.incidents === 0)).toBe(true);
    expect(result.days.map((day) => day.day)).toEqual([...result.days.map((day) => day.day)].sort());
    expect(db.query.mock.calls[0][1][0]).toBe('org-a');
    expect(db.query.mock.calls[0][1][1]).toBe('Asia/Jakarta');
    expect(db.query.mock.calls[0][0]).toContain('organization_id = $1');
  });
});
