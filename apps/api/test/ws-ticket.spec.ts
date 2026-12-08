import { describe, expect, it, vi } from 'vitest';
import { AuthController } from '../src/modules/auth/auth.controller.js';
import { FleetGateway } from '../src/modules/ws/fleet.gateway.js';

describe('single-use WebSocket tickets', () => {
  it('issues a short-lived ticket bound to the current cookie session', async () => {
    const set = vi.fn().mockResolvedValue('OK');
    const controller = new AuthController({} as any, { client: { set } } as any);
    const result = await controller.createWebSocketTicket({
      cookies: { fleetops_session: 'session-123' },
    } as any);

    expect(result.data.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(set).toHaveBeenCalledWith(
      `ws-ticket:${result.data.ticket}`,
      'session-123',
      'EX',
      60
    );
  });

  it('allows one connection then rejects ticket replay', async () => {
    const getdel = vi.fn().mockResolvedValueOnce('session-123').mockResolvedValueOnce(null);
    const getSession = vi.fn().mockResolvedValue({
      userId: 'user-1',
      activeOrganizationId: 'org-1',
    });
    const query = vi.fn().mockResolvedValue({
      rowCount: 1,
      rows: [{ id: 'member-1', organization_id: 'org-1', role_code: 'operator' }],
    });
    const gateway = new FleetGateway({ client: { getdel }, getSession } as any, { query } as any);
    const ticket = 'a'.repeat(43);
    const socket = () => ({
      handshake: { auth: { ticket }, headers: {} },
      data: {},
      join: vi.fn(),
      disconnect: vi.fn(),
    });

    const first = socket();
    await gateway.handleConnection(first as any);
    expect(first.disconnect).not.toHaveBeenCalled();
    expect(first.join).toHaveBeenCalledWith('org:org-1:fleet');

    const replay = socket();
    await gateway.handleConnection(replay as any);
    expect(replay.disconnect).toHaveBeenCalledOnce();
    expect(getSession).toHaveBeenCalledOnce();
  });

  it('rejects a ticket when its session no longer exists', async () => {
    const redis = {
      client: { getdel: vi.fn().mockResolvedValue('session-123') },
      getSession: vi.fn().mockResolvedValue(null),
    };
    const gateway = new FleetGateway(redis as any, { query: vi.fn() } as any);
    const client = {
      handshake: { auth: { ticket: 'a'.repeat(43) }, headers: {} },
      disconnect: vi.fn(),
    };

    await gateway.handleConnection(client as any);
    expect(client.disconnect).toHaveBeenCalledOnce();
  });

  it('rejects a ticket when the membership is no longer active', async () => {
    const redis = {
      client: { getdel: vi.fn().mockResolvedValue('session-123') },
      getSession: vi.fn().mockResolvedValue({ userId: 'user-1', activeOrganizationId: 'org-1' }),
    };
    const gateway = new FleetGateway(redis as any, {
      query: vi.fn().mockResolvedValue({ rowCount: 0, rows: [] }),
    } as any);
    const client = {
      handshake: { auth: { ticket: 'a'.repeat(43) }, headers: {} },
      disconnect: vi.fn(),
    };

    await gateway.handleConnection(client as any);
    expect(client.disconnect).toHaveBeenCalledOnce();
  });
});
