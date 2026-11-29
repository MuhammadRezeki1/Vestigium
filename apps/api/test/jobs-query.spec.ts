import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { DispatchAssignmentStatus, JobStatus } from '@fleetops/contracts';
import {
  buildJobListConditions,
  decodeJobCursor,
  encodeJobCursor,
  jobListOrderBy,
  JOB_LIST_DEFAULT_LIMIT,
  JOB_LIST_MAX_LIMIT,
  JobCursorPayload,
  normalizeJobListFilters,
  UNASSIGNED_FILTER,
} from '../src/modules/jobs/jobs.query.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DRIVER_ID = '22222222-2222-4222-8222-222222222222';
const JOB_ID = '33333333-3333-4333-8333-333333333333';

function expectBadRequest(fn: () => unknown, code: string) {
  try {
    fn();
    throw new Error('expected BadRequestException, but call succeeded');
  } catch (err) {
    expect(err).toBeInstanceOf(BadRequestException);
    const response = (err as BadRequestException).getResponse() as any;
    expect(response.code).toBe(code);
  }
}

describe('GET /jobs — normalisasi filter', () => {
  it('memakai default aman saat query kosong', () => {
    const filters = normalizeJobListFilters();

    expect(filters.search).toBeNull();
    expect(filters.plannedDate).toBeNull();
    expect(filters.status).toBeNull();
    expect(filters.assignmentStatus).toBeNull();
    expect(filters.progress).toBe('all');
    expect(filters.sort).toBe('planned_desc');
    expect(filters.limit).toBe(JOB_LIST_DEFAULT_LIMIT);
    expect(filters.cursor).toBeNull();
  });

  it('memangkas spasi pencarian dan memperlakukan "all" sebagai tanpa filter', () => {
    const filters = normalizeJobListFilters({
      search: '  JOB-2026  ',
      status: 'ALL',
      assignmentStatus: 'all',
    });

    expect(filters.search).toBe('JOB-2026');
    expect(filters.status).toBeNull();
    expect(filters.assignmentStatus).toBeNull();
  });

  it('menerima status tugas, status penugasan, dan filter unassigned', () => {
    const filters = normalizeJobListFilters({
      status: JobStatus.IN_PROGRESS,
      assignmentStatus: DispatchAssignmentStatus.ACCEPTED,
      progress: 'partial',
      sort: 'created_desc',
    });

    expect(filters.status).toBe(JobStatus.IN_PROGRESS);
    expect(filters.assignmentStatus).toBe(DispatchAssignmentStatus.ACCEPTED);
    expect(filters.progress).toBe('partial');
    expect(filters.sort).toBe('created_desc');

    const unassigned = normalizeJobListFilters({ assignmentStatus: UNASSIGNED_FILTER });
    expect(unassigned.assignmentStatus).toBe(UNASSIGNED_FILTER);
  });


describe('GET /jobs — cursor pagination', () => {
  const cursor: JobCursorPayload = {
    sort: 'planned_desc',
    plannedDate: '2026-11-18',
    createdAt: '2026-11-18 09:09:43.123+00',
    id: JOB_ID,
  };

  it('encode/decode cursor tetap konsisten (roundtrip)', () => {
    const encoded = encodeJobCursor(cursor);
    expect(encoded).not.toContain('{');

    const decoded = decodeJobCursor(encoded, 'planned_desc');
    expect(decoded).toEqual(cursor);
  });

  it('menolak cursor yang dipakai dengan urutan (sort) berbeda', () => {
    const encoded = encodeJobCursor(cursor);
    expectBadRequest(() => decodeJobCursor(encoded, 'created_asc'), 'INVALID_CURSOR');
  });

  it('menolak cursor rusak atau bukan base64url JSON valid', () => {
    expectBadRequest(() => decodeJobCursor('bukan-cursor', 'planned_desc'), 'INVALID_CURSOR');
    const wrongShape = Buffer.from(JSON.stringify({ sort: 'planned_desc' }), 'utf8').toString(
      'base64url'
    );
    expectBadRequest(() => decodeJobCursor(wrongShape, 'planned_desc'), 'INVALID_CURSOR');
  });

  it('cursor dipakai sebagai keyset dengan tie-breaker id', () => {
    const filters = normalizeJobListFilters({ limit: '2' });
    filters.cursor = cursor;

    const withCursor = buildJobListConditions({ organizationId: ORG_ID }, filters);
    const withoutCursor = buildJobListConditions({ organizationId: ORG_ID }, filters, {
      includeCursor: false,
    });

    expect(withCursor.conditions.some((c) => c.includes('< (') && c.includes('j.id'))).toBe(true);
    expect(withoutCursor.conditions.some((c) => c.includes('< ('))).toBe(false);
    // plannedDate + createdAt + id menjadi parameter tambahan setelah limit
    expect(withCursor.params.length).toBe(withoutCursor.params.length + 3);
  });
});

describe('GET /jobs — cakupan tenant dan ownership driver', () => {
  it('driver selalu mendapat EXISTS pada membership dirinya sendiri', () => {
    const filters = normalizeJobListFilters();
    const { conditions, params } = buildJobListConditions(
      { organizationId: ORG_ID, driverMembershipId: DRIVER_ID },
      filters
    );

    expect(conditions[0]).toBe('j.organization_id = $1');
    expect(params[0]).toBe(ORG_ID);
    expect(params[1]).toBe(DRIVER_ID);
    expect(conditions.some((c) => c.includes('driver_membership_id = $2'))).toBe(true);
  });

  it('operator/admin tidak mendapat batasan driver', () => {
    const filters = normalizeJobListFilters();
    const { conditions, params } = buildJobListConditions({ organizationId: ORG_ID }, filters);

    expect(params).toEqual([ORG_ID]);
    expect(conditions.some((c) => c.includes('driver_membership_id'))).toBe(false);
  });

  it('filter armada dan status penugasan memakai EXISTS ber-tenant', () => {
    const filters = normalizeJobListFilters({
      vehicleId: JOB_ID,
      assignmentStatus: DispatchAssignmentStatus.IN_PROGRESS,
      progress: 'partial',
    });
    const { conditions } = buildJobListConditions({ organizationId: ORG_ID }, filters);
    const sql = conditions.join(' AND ');

    expect(sql).toContain('vehicle_da.organization_id = j.organization_id');
    expect(sql).toContain('status_da.status = $2');
    expect(sql).toContain('progress_js.organization_id = j.organization_id');
  });

  it('setiap urutan memiliki tie-breaker id agar halaman stabil', () => {
    for (const sort of ['planned_desc', 'planned_asc', 'created_desc', 'created_asc'] as const) {
      expect(jobListOrderBy(sort)).toContain('j.id');
    }
  });
});

  it('membatasi limit ke nilai maksimum kontrak', () => {
    expect(normalizeJobListFilters({ limit: '1000' }).limit).toBe(JOB_LIST_MAX_LIMIT);
    expect(normalizeJobListFilters({ limit: '5' }).limit).toBe(5);
    expect(normalizeJobListFilters({ limit: '0' }).limit).toBe(JOB_LIST_DEFAULT_LIMIT);
    expect(normalizeJobListFilters({ limit: 'abc' }).limit).toBe(JOB_LIST_DEFAULT_LIMIT);
  });

  it('menolak status tugas yang tidak dikenal dengan 400 INVALID_FILTER', () => {
    expectBadRequest(() => normalizeJobListFilters({ status: 'menunggu' }), 'INVALID_FILTER');
  });

  it('menolak tanggal yang tidak valid dengan 400 INVALID_FILTER', () => {
    expectBadRequest(() => normalizeJobListFilters({ dateFrom: '18-11-2026' }), 'INVALID_FILTER');
    expectBadRequest(() => normalizeJobListFilters({ date: '2026-02-31' }), 'INVALID_FILTER');
  });

  it('menolak vehicleId yang bukan UUID dengan 400 INVALID_FILTER', () => {
    expectBadRequest(() => normalizeJobListFilters({ vehicleId: 'VAN-01' }), 'INVALID_FILTER');
  });
});
