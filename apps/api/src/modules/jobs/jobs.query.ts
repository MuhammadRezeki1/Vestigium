import { BadRequestException } from '@nestjs/common';
import { DispatchAssignmentStatus, JobStatus } from '@fleetops/contracts';

/**
 * Status assignment yang dianggap "aktif" (lihat partial unique index
 * `one_active_assignment_per_job` di packages/db/migrations/0004_dispatch.sql).
 */
export const ACTIVE_ASSIGNMENT_STATUSES: string[] = [
  DispatchAssignmentStatus.ASSIGNED,
  DispatchAssignmentStatus.ACCEPTED,
  DispatchAssignmentStatus.IN_PROGRESS,
];

export const JOB_LIST_SORTS = [
  'planned_desc',
  'planned_asc',
  'created_desc',
  'created_asc',
] as const;
export type JobListSort = (typeof JOB_LIST_SORTS)[number];

export const JOB_LIST_PROGRESS = ['all', 'none', 'partial', 'complete'] as const;
export type JobListProgress = (typeof JOB_LIST_PROGRESS)[number];

export const UNASSIGNED_FILTER = 'unassigned';
export const JOB_LIST_DEFAULT_LIMIT = 20;
export const JOB_LIST_MAX_LIMIT = 100;
export const JOB_LIST_MAX_SEARCH_LENGTH = 120;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)?$/;

export interface JobListQueryInput {
  search?: string;
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  assignmentStatus?: string;
  vehicleId?: string;
  progress?: string;
  sort?: string;
  cursor?: string;
  limit?: number | string;
}

export interface JobCursorPayload {
  /** Urutan yang dipakai saat cursor dibuat; cursor tidak boleh dipakai lintas urutan. */
  sort: JobListSort;
  plannedDate: string;
  createdAt: string;
  id: string;
}

export interface JobListFilters {
  search: string | null;
  plannedDate: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  status: JobStatus | null;
  assignmentStatus: DispatchAssignmentStatus | typeof UNASSIGNED_FILTER | null;
  vehicleId: string | null;
  progress: JobListProgress;
  sort: JobListSort;
  limit: number;
  cursor: JobCursorPayload | null;
}

export interface JobListScope {
  organizationId: string;
  /** Diisi hanya untuk driver: batasi ke penugasan milik membership tersebut. */
  driverMembershipId?: string | null;
}


function invalidFilter(field: string, message: string): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_FILTER',
    message: `Filter "${field}" tidak valid: ${message}`,
    details: { field },
  });
}

function normalizeText(value?: string): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (trimmed.length > JOB_LIST_MAX_SEARCH_LENGTH) {
    throw invalidFilter('search', `maksimal ${JOB_LIST_MAX_SEARCH_LENGTH} karakter`);
  }
  return trimmed;
}

function normalizeDate(value: string | undefined, field: string): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (!DATE_PATTERN.test(trimmed)) {
    throw invalidFilter(field, 'format harus YYYY-MM-DD');
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw invalidFilter(field, 'tanggal tidak ada di kalender');
  }
  return trimmed;
}

function normalizeUuid(value: string | undefined, field: string): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (!UUID_PATTERN.test(trimmed)) {
    throw invalidFilter(field, 'format UUID tidak valid');
  }
  return trimmed.toLowerCase();
}

function normalizeStatus(value?: string): JobStatus | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim().toLowerCase();
  if (!trimmed || trimmed === 'all') return null;
  const allowed = Object.values(JobStatus) as string[];
  if (!allowed.includes(trimmed)) {
    throw invalidFilter('status', `pilihan: ${allowed.join(', ')}`);
  }
  return trimmed as JobStatus;
}

function normalizeAssignmentStatus(
  value?: string
): DispatchAssignmentStatus | typeof UNASSIGNED_FILTER | null {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim().toLowerCase();
  if (!trimmed || trimmed === 'all') return null;
  if (trimmed === UNASSIGNED_FILTER) return UNASSIGNED_FILTER;
  const allowed = Object.values(DispatchAssignmentStatus) as string[];
  if (!allowed.includes(trimmed)) {
    throw invalidFilter(
      'assignmentStatus',
      `pilihan: ${[...allowed, UNASSIGNED_FILTER].join(', ')}`
    );
  }
  return trimmed as DispatchAssignmentStatus;
}

function normalizeProgress(value?: string): JobListProgress {
  if (value === undefined || value === null) return 'all';
  const trimmed = String(value).trim().toLowerCase();
  if (!trimmed) return 'all';
  if (!(JOB_LIST_PROGRESS as readonly string[]).includes(trimmed)) {
    throw invalidFilter('progress', `pilihan: ${JOB_LIST_PROGRESS.join(', ')}`);
  }
  return trimmed as JobListProgress;
}

function normalizeSort(value?: string): JobListSort {
  if (value === undefined || value === null) return 'planned_desc';
  const trimmed = String(value).trim().toLowerCase();
  if (!trimmed) return 'planned_desc';
  if (!(JOB_LIST_SORTS as readonly string[]).includes(trimmed)) {
    throw invalidFilter('sort', `pilihan: ${JOB_LIST_SORTS.join(', ')}`);
  }
  return trimmed as JobListSort;
}

function normalizeLimit(value?: number | string): number {
  const parsed = typeof value === 'string' ? parseInt(value, 10) : value;
  if (parsed === undefined || parsed === null || !Number.isFinite(parsed) || parsed <= 0) {
    return JOB_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(parsed), JOB_LIST_MAX_LIMIT);
}

export function encodeJobCursor(cursor: JobCursorPayload): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeJobCursor(raw: string, sort: JobListSort): JobCursorPayload {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      parsed.sort !== sort ||
      typeof parsed.plannedDate !== 'string' ||
      typeof parsed.createdAt !== 'string' ||
      typeof parsed.id !== 'string'
    ) {
      throw new Error('shape');
    }
    if (!DATE_PATTERN.test(parsed.plannedDate) || !TIMESTAMP_PATTERN.test(parsed.createdAt)) {
      throw new Error('value');
    }
    if (!UUID_PATTERN.test(parsed.id)) {
      throw new Error('id');
    }
    return {
      sort,
      plannedDate: parsed.plannedDate,
      createdAt: parsed.createdAt,
      id: parsed.id.toLowerCase(),
    };
  } catch {
    throw new BadRequestException({
      code: 'INVALID_CURSOR',
      message: 'Cursor pagination tidak valid untuk urutan (sort) yang dipilih',
    });
  }
}

/**
 * Menormalkan seluruh query string `GET /jobs` menjadi filter yang aman.
 * Nilai enum/tanggal/UUID yang tidak dikenal ditolak 400 supaya kesalahan
 * pemanggil tidak berubah menjadi query kosong atau error 500 dari Postgres.
 */
export function normalizeJobListFilters(input: JobListQueryInput = {}): JobListFilters {
  const sort = normalizeSort(input.sort);

  return {
    search: normalizeText(input.search),
    plannedDate: normalizeDate(input.date, 'date'),
    dateFrom: normalizeDate(input.dateFrom, 'dateFrom'),
    dateTo: normalizeDate(input.dateTo, 'dateTo'),
    status: normalizeStatus(input.status),
    assignmentStatus: normalizeAssignmentStatus(input.assignmentStatus),
    vehicleId: normalizeUuid(input.vehicleId, 'vehicleId'),
    progress: normalizeProgress(input.progress),
    sort,
    limit: normalizeLimit(input.limit),
    cursor: input.cursor ? decodeJobCursor(String(input.cursor).trim(), sort) : null,
  };
}


function escapeLikeTerm(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * Membangun WHERE + parameter keyset pagination untuk `GET /jobs`.
 * Klausa WHERE hanya menyentuh tabel `jobs` dan `customers` (join assignment
 * dilakukan lewat EXISTS) supaya query `count(*)` identik dengan query data.
 */
export function buildJobListConditions(
  scope: JobListScope,
  filters: JobListFilters,
  options: { includeCursor?: boolean } = {}
): { conditions: string[]; params: any[] } {
  const conditions: string[] = ['j.organization_id = $1'];
  const params: any[] = [scope.organizationId];
  const activeList = ACTIVE_ASSIGNMENT_STATUSES.map((status) => `'${status}'`).join(',');

  if (scope.driverMembershipId) {
    params.push(scope.driverMembershipId);
    conditions.push(`EXISTS (
      SELECT 1 FROM dispatch_assignments scope_da
      WHERE scope_da.job_id = j.id
        AND scope_da.organization_id = j.organization_id
        AND scope_da.driver_membership_id = $${params.length}
    )`);
  }

  if (filters.search) {
    params.push(`%${escapeLikeTerm(filters.search)}%`);
    conditions.push(`(
      j.reference_no ILIKE $${params.length}
      OR j.title ILIKE $${params.length}
      OR c.name ILIKE $${params.length}
    )`);
  }

  if (filters.plannedDate) {
    params.push(filters.plannedDate);
    conditions.push(`j.planned_date = $${params.length}::date`);
  }

  if (filters.dateFrom) {
    params.push(filters.dateFrom);
    conditions.push(`j.planned_date >= $${params.length}::date`);
  }

  if (filters.dateTo) {
    params.push(filters.dateTo);
    conditions.push(`j.planned_date <= $${params.length}::date`);
  }

  if (filters.status) {
    params.push(filters.status);
    conditions.push(`j.status = $${params.length}`);
  }

  if (filters.assignmentStatus === UNASSIGNED_FILTER) {
    conditions.push(`NOT EXISTS (
      SELECT 1 FROM dispatch_assignments unassigned_da
      WHERE unassigned_da.job_id = j.id
        AND unassigned_da.organization_id = j.organization_id
        AND unassigned_da.status IN (${activeList})
    )`);
  } else if (filters.assignmentStatus) {
    params.push(filters.assignmentStatus);
    conditions.push(`EXISTS (
      SELECT 1 FROM dispatch_assignments status_da
      WHERE status_da.job_id = j.id
        AND status_da.organization_id = j.organization_id
        AND status_da.status = $${params.length}
    )`);
  }

  if (filters.vehicleId) {
    params.push(filters.vehicleId);
    conditions.push(`EXISTS (
      SELECT 1 FROM dispatch_assignments vehicle_da
      WHERE vehicle_da.job_id = j.id
        AND vehicle_da.organization_id = j.organization_id
        AND vehicle_da.status IN (${activeList})
        AND vehicle_da.vehicle_id = $${params.length}::uuid
    )`);
  }

  if (filters.progress !== 'all') {
    const totalExpr = `(SELECT count(*) FROM job_stops progress_js
      WHERE progress_js.job_id = j.id
        AND progress_js.organization_id = j.organization_id)`;
    const doneExpr = `(SELECT count(*) FROM job_stops progress_js
      WHERE progress_js.job_id = j.id
        AND progress_js.organization_id = j.organization_id
        AND progress_js.status = 'completed')`;

    if (filters.progress === 'none') {
      conditions.push(`${doneExpr} = 0`);
    } else if (filters.progress === 'partial') {
      conditions.push(`${doneExpr} > 0 AND ${doneExpr} < ${totalExpr}`);
    } else {
      conditions.push(`${totalExpr} > 0 AND ${doneExpr} = ${totalExpr}`);
    }
  }

  if (options.includeCursor !== false && filters.cursor) {
    const { cursor } = filters;
    // `created_at` berpresisi mikrodetik di Postgres, sedangkan cursor dibulatkan
    // ke milidetik. Kedua sisi memakai date_trunc('milliseconds', ...) agar
    // perbandingan konsisten dan tidak ada baris terlewat/terduplikasi.
    const createdExpr = `date_trunc('milliseconds', j.created_at)`;

    if (filters.sort === 'created_desc' || filters.sort === 'created_asc') {
      params.push(cursor.createdAt);
      const createdParam = `$${params.length}::timestamptz`;
      params.push(cursor.id);
      const idParam = `$${params.length}::uuid`;
      const operator = filters.sort === 'created_desc' ? '<' : '>';
      conditions.push(`(${createdExpr}, j.id) ${operator} (${createdParam}, ${idParam})`);
    } else {
      params.push(cursor.plannedDate);
      const plannedParam = `$${params.length}::date`;
      params.push(cursor.createdAt);
      const createdParam = `$${params.length}::timestamptz`;
      params.push(cursor.id);
      const idParam = `$${params.length}::uuid`;
      const operator = filters.sort === 'planned_desc' ? '<' : '>';
      conditions.push(
        `(j.planned_date, ${createdExpr}, j.id) ${operator} (${plannedParam}, ${createdParam}, ${idParam})`
      );
    }
  }

  return { conditions, params };
}

export function jobListOrderBy(sort: JobListSort): string {
  switch (sort) {
    case 'planned_asc':
      return `j.planned_date ASC, date_trunc('milliseconds', j.created_at) ASC, j.id ASC`;
    case 'created_desc':
      return `date_trunc('milliseconds', j.created_at) DESC, j.id DESC`;
    case 'created_asc':
      return `date_trunc('milliseconds', j.created_at) ASC, j.id ASC`;
    case 'planned_desc':
    default:
      return `j.planned_date DESC, date_trunc('milliseconds', j.created_at) DESC, j.id DESC`;
  }
}
