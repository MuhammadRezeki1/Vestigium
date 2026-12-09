import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { MembershipsController } from '../src/modules/memberships/memberships.controller.js';
import type { DatabaseService } from '../src/common/database.service.js';
import type { FleetOpsRequest } from '../src/common/types.js';

const request = { organizationId: '11111111-1111-4111-8111-111111111111' } as FleetOpsRequest;
const valid = { name: 'Pengguna Baru', email: 'Baru@Example.com', password: 'sandiKuat123', phone: '+628123456789', roleCode: 'driver' };

describe('pendaftaran anggota organisasi', () => {
  it('menolak input tidak valid sebelum menyentuh database', async () => {
    const db = { withTransaction: vi.fn() } as unknown as DatabaseService;
    const controller = new MembershipsController(db);
    await expect(controller.create(request, { ...valid, roleCode: 'superadmin' })).rejects.toMatchObject({ status: 400 });
    await expect(controller.create(request, { ...valid, phone: '08123456789' })).rejects.toMatchObject({ status: 400 });
    expect(db.withTransaction).not.toHaveBeenCalled();
  });

  it('membuat user dan membership dalam satu transaksi dengan organisasi sesi', async () => {
    const client = { query: vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'role-id' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'user-id' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'member-id' }] }) };
    const db = { withTransaction: vi.fn((callback) => callback(client)) } as unknown as DatabaseService;
    const result = await new MembershipsController(db).create(request, valid);
    expect(result.data.email).toBe('baru@example.com');
    expect(result.data.id).toBe('member-id');
    expect(client.query.mock.calls[1][0]).toContain('INSERT INTO users');
    expect(client.query.mock.calls[2][0]).toContain('INSERT INTO memberships');
    expect(client.query.mock.calls[2][1][0]).toBe(request.organizationId);
    expect(client.query.mock.calls.some(([sql]) => /UPDATE users/i.test(sql))).toBe(false);
  });

  it('menolak email terdaftar tanpa memperbarui akun lama', async () => {
    const client = { query: vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: 'role-id' }] })
      .mockRejectedValueOnce({ code: '23505' }) };
    const db = { withTransaction: vi.fn((callback) => callback(client)) } as unknown as DatabaseService;
    await expect(new MembershipsController(db).create(request, valid)).rejects.toMatchObject({ status: 409 });
    expect(client.query).toHaveBeenCalledTimes(2);
    expect(client.query.mock.calls.some(([sql]) => /UPDATE/i.test(sql))).toBe(false);
  });
});

describe('perubahan nomor penerima laporan', () => {
  it('memperbarui nomor dan membatalkan izin untuk nomor lama dalam satu transaksi', async () => {
    const client = { query: vi.fn()
      .mockResolvedValueOnce({ rows: [{ user_id: 'user-id', phone_e164: '+628111111111' }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 }) };
    const db = { withTransaction: vi.fn((callback) => callback(client)) } as unknown as DatabaseService;
    const result = await new MembershipsController(db).updatePhone(request, 'member-id', { phoneE164: '+628122222222' });
    expect(result.data.consentRequiresRenewal).toBe(true);
    expect(client.query.mock.calls[0][1]).toEqual(['member-id', request.organizationId]);
    expect(client.query.mock.calls[2][0]).toContain('UPDATE users SET phone_e164');
    expect(client.query.mock.calls[3][0]).toContain('UPDATE report_recipients SET opted_out_at');
    expect(client.query.mock.calls[3][1]).toEqual([request.organizationId, 'member-id', '+628122222222']);
  });

  it('menolak nomor invalid sebelum transaksi dan akun lintas organisasi', async () => {
    const db = { withTransaction: vi.fn() } as unknown as DatabaseService;
    await expect(new MembershipsController(db).updatePhone(request, 'member-id', { phoneE164: '08122222222' })).rejects.toMatchObject({ status: 400 });
    expect(db.withTransaction).not.toHaveBeenCalled();
    const client = { query: vi.fn()
      .mockResolvedValueOnce({ rows: [{ user_id: 'user-id', phone_e164: '+628111111111' }] })
      .mockResolvedValueOnce({ rows: [{ total: 2 }] }) };
    db.withTransaction = vi.fn((callback) => callback(client)) as any;
    await expect(new MembershipsController(db).updatePhone(request, 'member-id', { phoneE164: '+628122222222' })).rejects.toMatchObject({ status: 409 });
    expect(client.query).toHaveBeenCalledTimes(2);
  });
});
