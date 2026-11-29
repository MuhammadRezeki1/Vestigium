import { describe, it, expect } from 'vitest';
import {
  addLocalDays,
  localDayBoundsUtc,
  nextRunAtUtc,
} from '../src/common/timezone.js';
import { sendReportDocument } from '@fleetops/whatsapp';

describe('timezone day boundaries', () => {
  it('uses 24h for Asia/Jakarta', () => {
    const { startUtc, endUtc } = localDayBoundsUtc('2026-11-20', 'Asia/Jakarta');
    expect((endUtc.getTime() - startUtc.getTime()) / 3600000).toBe(24);
    expect(startUtc.toISOString()).toBe('2026-11-19T17:00:00.000Z');
    expect(endUtc.toISOString()).toBe('2026-11-20T17:00:00.000Z');
  });

  it('handles 23h spring-forward day', () => {
    const { startUtc, endUtc } = localDayBoundsUtc('2026-03-29', 'Europe/London');
    expect((endUtc.getTime() - startUtc.getTime()) / 3600000).toBe(23);
  });

  it('handles 25h fall-back day', () => {
    const { startUtc, endUtc } = localDayBoundsUtc('2026-10-25', 'Europe/London');
    expect((endUtc.getTime() - startUtc.getTime()) / 3600000).toBe(25);
  });

  it('adds local days across month boundaries', () => {
    expect(addLocalDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addLocalDays('2026-01-01', -1)).toBe('2025-12-31');
  });
});

describe('nextRunAtUtc', () => {
  it('finds the next weekday occurrence in the schedule timezone', () => {
    // 2026-11-20T10:00Z = Jumat 17:00 Asia/Jakarta.
    const now = new Date('2026-11-20T10:00:00.000Z');
    const next = nextRunAtUtc([1], '09:00', 'Asia/Jakarta', now);
    expect(next?.toISOString()).toBe('2026-11-23T02:00:00.000Z');
  });

  it('returns null when no weekdays are configured', () => {
    expect(nextRunAtUtc([], '09:00', 'Asia/Jakarta')).toBeNull();
  });
});

describe('WhatsApp mock adapter', () => {
  it('reports submitted and never claims delivered for mock provider', async () => {
    const result = await sendReportDocument(
      {
        to: '+628000000000',
        pdf: Buffer.from('%PDF-test'),
        filename: 'Laporan_Armada_2026-11-20.pdf',
        bodyParameters: ['Demo'],
      },
      {
        provider: 'mock',
        phoneNumberId: 'mock',
        accessToken: 'mock',
        templateName: 'fleetops_daily_report_v1',
      }
    );

    expect(result.status).toBe('submitted');
    expect(result.simulated).toBe(true);
    expect(result.waMessageId).toMatch(/^mock_wamid_/);
    expect((result as any).status).not.toBe('delivered');
  });
});
