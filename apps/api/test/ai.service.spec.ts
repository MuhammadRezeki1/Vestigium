import { describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@fleetops/contracts';
import type { AuthenticatedMembership } from '../src/common/types.js';

vi.mock('@fleetops/config', () => ({ config: { AI_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'), NINE_ROUTER_BASE_URL: 'https://9router.com' } }));
import { AiService } from '../src/modules/ai/ai.service.js';

const orgA = '11111111-1111-4111-8111-111111111111';
const orgB = '22222222-2222-4222-8222-222222222222';
const runId = '33333333-3333-4333-8333-333333333333';
const admin = { id: 'a', organizationId: orgA, roleCode: RoleCode.ADMIN } as AuthenticatedMembership;

describe('AI connection and tenant boundary', () => {
  it('explains a DeepSeek 401 without exposing the stored key or provider body', async () => {
    let encrypted = '';
    const db = {
      withTransaction: async (callback: any) => callback({ query: async (sql: string, params: unknown[]) => {
        if (sql.includes('INSERT INTO ai_provider_credentials')) encrypted = params[2] as string;
        return { rowCount: 1, rows: [] };
      } }),
      query: async () => ({ rowCount: 1, rows: [{ provider: 'deepseek', model: 'deepseek-flash', encrypted_api_key: encrypted }] }),
    };
    const service = new AiService(db as any, { consumeRateLimit: async () => ({ allowed: true }) } as any, {} as any);
    await service.save(admin, 'deepseek', { apiKey: 'sk-private-test-key', model: 'deepseek-flash', isActive: true });
    const original = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => Response.json({ error: 'echo sk-private-test-key' }, { status: 401 })) as any;
    try {
      try { await service.test(admin, 'deepseek'); } catch (error: any) {
        expect(error.status).toBe(502);
        const message = JSON.stringify(error.response);
        expect(message).toContain('API key');
        expect(message).not.toContain('sk-private-test-key');
        expect(message).not.toContain('echo');
      }
    } finally { globalThis.fetch = original; }
  });
  it('stores an encrypted key, never lists it, and sends only aggregate facts', async () => {
    let encrypted = '';
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    const db = {
      withTransaction: async (callback: any) => callback({ query: async (sql: string, params: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes('INSERT INTO ai_provider_credentials')) encrypted = params[2] as string;
        return { rowCount: 1, rows: [] };
      } }),
      query: async (sql: string, params: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes('encrypted_api_key FROM')) return { rowCount: 1, rows: [{ provider: '9router', model: 'test-model', encrypted_api_key: encrypted }] };
        if (sql.includes('SELECT provider, model, is_active')) return { rowCount: 1, rows: [{ provider: '9router', model: 'test-model', is_active: true, updated_at: new Date() }] };
        throw new Error(sql);
      },
    };
    const redis = { consumeRateLimit: async () => ({ allowed: true }) };
    const dashboard = { summary: async () => ({ period: { dateFrom: '2026-12-09' }, kpis: { totalJobs: 2 } }) };
    const service = new AiService(db as any, redis as any, dashboard as any);
    await service.save(admin, '9router', { apiKey: 'sk-secret-test-value', model: 'test-model', isActive: true });
    expect(encrypted).not.toContain('sk-secret-test-value');
    expect(JSON.stringify(await service.list(admin))).not.toContain('sk-secret-test-value');
    const original = globalThis.fetch;
    let sentBody = '';
    let sentUrl = '';
    globalThis.fetch = vi.fn(async (url, options) => {
      sentUrl = String(url);
      sentBody = String(options?.body);
      return Response.json({ choices: [{ message: { content: 'Dua tugas tercatat.' } }] });
    }) as any;
    try {
      const answer = await service.ask(admin, 'Bagaimana kondisi hari ini?');
      expect(answer.answer).toContain('Dua tugas');
      expect(sentBody).toContain('totalJobs');
      expect(sentBody).not.toContain('sk-secret-test-value');
      expect(sentBody).not.toContain('phone');
      expect(sentUrl).toBe('https://9router.com/v1/chat/completions');
    } finally { globalThis.fetch = original; }
    expect(queries.some((entry) => entry.params?.[0] === orgA)).toBe(true);
  });

  it('rejects a report from a different organization before calling a provider', async () => {
    const db = { query: vi.fn(async () => ({ rowCount: 0, rows: [] })) };
    const redis = { consumeRateLimit: async () => ({ allowed: true }) };
    const service = new AiService(db as any, redis as any, {} as any);
    await expect(service.analyzeReport({ ...admin, organizationId: orgB }, runId)).rejects.toMatchObject({ status: 404 });
    expect(db.query.mock.calls[0][1]).toEqual([runId, orgB]);
  });

  it('enforces Redis rate limit before any report or provider lookup', async () => {
    const db = { query: vi.fn() };
    const redis = { consumeRateLimit: async () => ({ allowed: false }) };
    const service = new AiService(db as any, redis as any, {} as any);
    await expect(service.analyzeReport(admin, runId)).rejects.toMatchObject({ status: 429 });
    expect(db.query).not.toHaveBeenCalled();
  });
});
