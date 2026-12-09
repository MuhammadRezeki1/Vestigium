import { BadGatewayException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { config } from '@fleetops/config';
import { AuthenticatedMembership } from '../../common/types.js';

const validStatuses = new Set(['STOPPED', 'STARTING', 'SCAN_QR_CODE', 'WORKING', 'FAILED', 'PASSKEY_REQUIRED', 'PASSKEY_CONFIRMATION_REQUIRED']);

@Injectable()
export class WahaConnectionService {
  private authorize(membership: AuthenticatedMembership) {
    if (!config.WAHA_MANAGER_ORG_ID || config.WA_PROVIDER !== 'waha' || !config.WAHA_BASE_URL || !config.WAHA_API_KEY) {
      throw new ServiceUnavailableException('WhatsApp connection is not configured');
    }
    if (membership.organizationId !== config.WAHA_MANAGER_ORG_ID) {
      throw new ForbiddenException('WhatsApp connection belongs to another organization');
    }
  }

  private async request(path: string, method = 'GET', body?: unknown, accept = 'application/json'): Promise<Response> {
    try {
      return await fetch(`${config.WAHA_BASE_URL.replace(/\/$/, '')}${path}`, {
        method,
        headers: {
          'X-Api-Key': config.WAHA_API_KEY,
          Accept: accept,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      });
    } catch {
      throw new ServiceUnavailableException('WhatsApp server is unreachable');
    }
  }

  async status(membership: AuthenticatedMembership): Promise<{ status: string; phoneE164: string | null }> {
    this.authorize(membership);
    const response = await this.request(`/api/sessions/${encodeURIComponent(config.WAHA_SESSION)}`);
    if (response.status === 404) return { status: 'NOT_CREATED', phoneE164: null };
    if (!response.ok) throw new BadGatewayException('Unable to read WhatsApp session');
    const session = await response.json() as { status?: unknown; me?: { id?: unknown } | null };
    const status = typeof session.status === 'string' && validStatuses.has(session.status) ? session.status : 'UNKNOWN';
    const id = typeof session.me?.id === 'string' ? session.me.id : '';
    const phone = id.match(/^([1-9]\d{7,14})@(?:c\.us|s\.whatsapp\.net)$/)?.[1];
    return { status, phoneE164: status === 'WORKING' && phone ? `+${phone}` : null };
  }

  async connect(membership: AuthenticatedMembership): Promise<{ status: string; phoneE164: string | null }> {
    const current = await this.status(membership);
    if (current.status === 'WORKING' || current.status === 'STARTING' || current.status === 'SCAN_QR_CODE') return current;
    let path = `/api/sessions/${encodeURIComponent(config.WAHA_SESSION)}/restart`;
    let body: unknown;
    if (current.status === 'NOT_CREATED') {
      path = '/api/sessions';
      body = { name: config.WAHA_SESSION };
    } else if (current.status === 'STOPPED') {
      path = `/api/sessions/${encodeURIComponent(config.WAHA_SESSION)}/start`;
    }
    const response = await this.request(path, 'POST', body);
    if (!response.ok) throw new BadGatewayException('Unable to start WhatsApp session');
    return this.status(membership);
  }

  async qr(membership: AuthenticatedMembership): Promise<{ imageDataUrl: string }> {
    const current = await this.status(membership);
    if (current.status !== 'SCAN_QR_CODE') throw new ConflictException('WhatsApp QR is not ready');
    const response = await this.request(`/api/${encodeURIComponent(config.WAHA_SESSION)}/auth/qr`, 'GET', undefined, 'application/json');
    if (!response.ok) throw new BadGatewayException('Unable to load WhatsApp QR');
    const image = await response.json() as { mimetype?: unknown; data?: unknown };
    if (image.mimetype !== 'image/png' || typeof image.data !== 'string' || image.data.length > 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) {
      throw new BadGatewayException('Invalid WhatsApp QR response');
    }
    return { imageDataUrl: `data:image/png;base64,${image.data}` };
  }
}
