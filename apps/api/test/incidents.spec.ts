import { describe, it, expect } from 'vitest';
import {
  CreateIncidentSchema,
  IncidentSeverity,
  IncidentType,
  INCIDENT_DESCRIPTION_MIN_LENGTH,
  INCIDENT_TYPE_DETAIL_MAX_LENGTH,
  INCIDENT_TYPE_DETAIL_MIN_LENGTH,
  CreateIncidentUploadIntentSchema,
} from '@fleetops/contracts';

const JOB_ID = '11111111-1111-4111-8111-111111111111';
const VEHICLE_ID = '22222222-2222-4222-8222-222222222222';

function basePayload(overrides: Record<string, unknown> = {}) {
  return {
    type: IncidentType.VEHICLE_ISSUE,
    severity: IncidentSeverity.MEDIUM,
    description: 'Ban belakang kiri pecah di KM 42 tol arah timur',
    jobId: JOB_ID,
    vehicleId: null,
    ...overrides,
  };
}

function issuePaths(payload: Record<string, unknown>): string[] {
  const result = CreateIncidentSchema.safeParse(payload);
  if (result.success) return [];
  return result.error.issues.map((issue) => String(issue.path[0]));
}

describe('CreateIncidentSchema (API + FE contract bersama)', () => {
  it('menerima tipe preset tanpa type_detail dan menormalkan string kosong menjadi null', () => {
    const result = CreateIncidentSchema.safeParse(basePayload({ typeDetail: '   ' }));

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.type).toBe(IncidentType.VEHICLE_ISSUE);
      expect(result.data.typeDetail).toBeNull();
      expect(result.data.description).toBe('Ban belakang kiri pecah di KM 42 tol arah timur');
    }
  });

  it('mewajibkan typeDetail saat pengguna memilih tipe manual (input sendiri)', () => {
    const paths = issuePaths(basePayload({ type: IncidentType.MANUAL }));

    expect(paths).toContain('typeDetail');
  });

  it('menerima typeDetail manual dan memangkas spasi di kedua ujung', () => {
    const result = CreateIncidentSchema.safeParse(
      basePayload({ type: IncidentType.MANUAL, typeDetail: '  Ban dalam pecah  ' })
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.typeDetail).toBe('Ban dalam pecah');
    }
  });

  it('menolak typeDetail yang dipasangkan dengan tipe preset (bukan manual)', () => {
    const paths = issuePaths(basePayload({ typeDetail: 'Ban dalam pecah' }));

    expect(paths).toContain('typeDetail');
  });

  it('menolak typeDetail manual yang terlalu pendek', () => {
    const tooShort = 'x'.repeat(INCIDENT_TYPE_DETAIL_MIN_LENGTH - 1);
    const paths = issuePaths(basePayload({ type: IncidentType.MANUAL, typeDetail: tooShort }));

    expect(paths).toContain('typeDetail');
  });

  it('menolak typeDetail manual yang melebihi batas panjang', () => {
    const tooLong = 'x'.repeat(INCIDENT_TYPE_DETAIL_MAX_LENGTH + 1);
    const paths = issuePaths(basePayload({ type: IncidentType.MANUAL, typeDetail: tooLong }));

    expect(paths).toContain('typeDetail');
  });

  it('menolak deskripsi yang terlalu pendek atau hanya berisi spasi', () => {
    expect(issuePaths(basePayload({ description: 'pendek' }))).toContain('description');
    expect(
      issuePaths(basePayload({ description: ' '.repeat(INCIDENT_DESCRIPTION_MIN_LENGTH + 5) }))
    ).toContain('description');
  });

  it('menerima subjek kendaraan saja ketika jobId dikosongkan', () => {
    const result = CreateIncidentSchema.safeParse(
      basePayload({ jobId: null, vehicleId: VEHICLE_ID })
    );

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.vehicleId).toBe(VEHICLE_ID);
    }
  });

  it('menolak laporan tanpa subjek maupun dengan dua subjek sekaligus', () => {
    expect(issuePaths(basePayload({ jobId: null, vehicleId: null }))).toContain('jobId');
    expect(issuePaths(basePayload({ vehicleId: VEHICLE_ID }))).toContain('jobId');
  });

  it('menolak tipe dan severity di luar enum operasional', () => {
    expect(issuePaths(basePayload({ type: 'ban_pecah' }))).toContain('type');
    expect(issuePaths(basePayload({ severity: 'urgent' }))).toContain('severity');
  });

  it('menolak jobId yang bukan UUID valid', () => {
    expect(issuePaths(basePayload({ jobId: 'job-123' }))).toContain('jobId');
  });

  it('menerima ID lampiran unik maksimum lima buah dan menolak duplikasi/lebih dari lima', () => {
    const ids = [
      '33333333-3333-4333-8333-333333333333',
      '44444444-4444-4444-8444-444444444444',
      '55555555-5555-4555-8555-555555555555',
      '66666666-6666-4666-8666-666666666666',
      '77777777-7777-4777-8777-777777777777',
    ];
    expect(CreateIncidentSchema.safeParse(basePayload({ attachmentUploadIds: ids })).success).toBe(true);
    expect(CreateIncidentSchema.safeParse(basePayload({ attachmentUploadIds: [...ids, '88888888-8888-4888-8888-888888888888'] })).success).toBe(false);
    expect(CreateIncidentSchema.safeParse(basePayload({ attachmentUploadIds: [ids[0], ids[0]] })).success).toBe(false);
  });

  it('membatasi tipe, ukuran, digest dan subjek intent media', () => {
    const base = { jobId: JOB_ID, vehicleId: null, mimeType: 'image/jpeg', sizeBytes: 1024, checksumSha256: 'a'.repeat(64) };
    expect(CreateIncidentUploadIntentSchema.safeParse(base).success).toBe(true);
    expect(CreateIncidentUploadIntentSchema.safeParse({ ...base, mimeType: 'image/svg+xml' }).success).toBe(false);
    expect(CreateIncidentUploadIntentSchema.safeParse({ ...base, sizeBytes: 10 * 1024 * 1024 + 1 }).success).toBe(false);
    expect(CreateIncidentUploadIntentSchema.safeParse({ ...base, checksumSha256: 'not-a-digest' }).success).toBe(false);
    expect(CreateIncidentUploadIntentSchema.safeParse({ ...base, jobId: null, vehicleId: VEHICLE_ID }).success).toBe(true);
  });
});
