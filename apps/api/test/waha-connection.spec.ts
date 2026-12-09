import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@fleetops/contracts';
import type { AuthenticatedMembership } from '../src/common/types.js';

const orgA = '11111111-1111-4111-8111-111111111111';
const orgB = '22222222-2222-4222-8222-222222222222';
vi.mock('@fleetops/config', () => ({ config: {
  WA_PROVIDER: 'waha', WAHA_MANAGER_ORG_ID: '11111111-1111-4111-8111-111111111111',
  WAHA_BASE_URL: 'http://waha.internal:3000', WAHA_API_KEY: 'server-secret', WAHA_SESSION: 'default',
} }));
import { WahaConnectionService } from '../src/modules/whatsapp-connection/waha-connection.service.js';
import { WahaConnectionController } from '../src/modules/whatsapp-connection/waha-connection.controller.js';

const admin = { organizationId: orgA, roleCode: RoleCode.ADMIN } as AuthenticatedMembership;
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

describe('WAHA connection admin boundary', () => {
  it('requires the owning organization before any WAHA request', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as any;
    const service = new WahaConnectionService();
    await expect(service.status({ ...admin, organizationId: orgB })).rejects.toMatchObject({ status: 403 });
    await expect(service.connect({ ...admin, organizationId: orgB })).rejects.toMatchObject({ status: 403 });
    await expect(service.qr({ ...admin, organizationId: orgB })).rejects.toMatchObject({ status: 403 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(Reflect.getMetadata('roles', WahaConnectionController)).toEqual([RoleCode.ADMIN]);
  });

  it('restarts a failed session and returns only a status', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ status: 'FAILED', me: { id: 'private-number' } }))
      .mockResolvedValueOnce(Response.json({ status: 'STARTING' }))
      .mockResolvedValueOnce(Response.json({ status: 'STARTING', me: { id: 'private-number' } }));
    globalThis.fetch = fetchMock as any;
    const result = await new WahaConnectionService().connect(admin);
    expect(result).toEqual({ status: 'STARTING', phoneE164: null });
    expect(fetchMock.mock.calls[1][0]).toBe('http://waha.internal:3000/api/sessions/default/restart');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(JSON.stringify(result)).not.toContain('private-number');
    expect(JSON.stringify(result)).not.toContain('server-secret');
  });

  it('returns a QR only while awaiting a scan', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ status: 'SCAN_QR_CODE' }))
      .mockResolvedValueOnce(Response.json({ mimetype: 'image/png', data: 'YWJj' }))
      .mockResolvedValueOnce(Response.json({ status: 'WORKING' }));
    globalThis.fetch = fetchMock as any;
    const service = new WahaConnectionService();
    expect(await service.qr(admin)).toEqual({ imageDataUrl: 'data:image/png;base64,YWJj' });
    await expect(service.qr(admin)).rejects.toMatchObject({ status: 409 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('shows only the sender number from a working session', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ status: 'WORKING', me: { id: '628123456789@c.us' } })) as any;
    expect(await new WahaConnectionService().status(admin)).toEqual({ status: 'WORKING', phoneE164: '+628123456789' });
  });
});
