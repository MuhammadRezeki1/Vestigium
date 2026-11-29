export interface FetchOptions extends RequestInit {
  idempotencyKey?: string;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  const match = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return match ? decodeURIComponent(match.slice(prefix.length)) : null;
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, any>
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function apiUpload(
  endpoint: string,
  body: Blob,
  contentType: string
): Promise<any> {
  if (!endpoint.startsWith('/api/v1/') || endpoint.startsWith('//')) {
    throw new ApiError(400, 'INVALID_UPLOAD_URL', 'Upload URL must be a local backend API path');
  }
  const headers = new Headers({ 'Content-Type': contentType });
  const csrfToken = readCookie('fleetops_csrf');
  if (csrfToken) headers.set('X-CSRF-Token', csrfToken);

  const response = await fetch(endpoint, {
    method: 'PUT',
    body,
    headers,
    credentials: 'include',
  });

  const contentTypeHeader = response.headers.get('content-type') || '';
  const parsed = contentTypeHeader.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const errorObj = parsed?.error || {};
    throw new ApiError(
      response.status,
      errorObj.code || 'UPLOAD_FAILED',
      errorObj.message || response.statusText || 'Upload failed',
      errorObj.details
    );
  }

  return parsed?.data ?? parsed;
}

export async function apiFetch<T = any>(
  endpoint: string,
  options: FetchOptions = {}
): Promise<T> {
  const url = endpoint.startsWith('/') ? `/api/v1${endpoint}` : `/api/v1/${endpoint}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }

  const method = (options.method || 'GET').toUpperCase();
  if (UNSAFE_METHODS.has(method)) {
    const csrfToken = readCookie('fleetops_csrf');
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include', // sends cookies
  });

  const contentType = response.headers.get('content-type') || '';
  let body: any = null;
  if (contentType.includes('application/json')) {
    body = await response.json();
  } else {
    body = await response.text();
  }

  if (!response.ok) {
    const errorObj = body?.error || {};
    throw new ApiError(
      response.status,
      errorObj.code || 'UNKNOWN_ERROR',
      errorObj.message || response.statusText || 'Request failed',
      errorObj.details
    );
  }

  if (body === null || body === undefined || body.data === undefined) {
    return body;
  }

  // Envelope ber-`meta` (mis. `GET /jobs`) dikembalikan utuh supaya pemanggil
  // dapat membaca `meta.total`/`meta.nextCursor`; `data` tetap di posisi semula.
  if (body.meta !== undefined) {
    return body;
  }

  return body.data;
}

