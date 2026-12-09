import { describe, it, expect } from 'vitest';
import {
  addLocalDays,
  localDayBoundsUtc,
  nextRunAtUtc,
} from '../src/common/timezone.js';
import { sendReportDocument } from '@fleetops/whatsapp';
import { formatReportWhatsAppCaption, type ReportSummarySnapshot } from '@fleetops/report-templates';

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

describe('caption laporan dari snapshot PDF', () => {
  it('merangkum tugas dan insiden tanpa mengirim data penerima', () => {
    const snapshot: ReportSummarySnapshot = {
      schemaVersion: 1, organizationId: 'org', organizationName: 'Armada Uji', runId: 'run',
      timezone: 'Asia/Jakarta', localDate: '2026-12-09', periodStartAt: '2026-12-08T17:00:00Z',
      periodEndAt: '2026-12-09T17:00:00Z', generatedAt: '2026-12-09T06:00:00Z', isDemo: true,
      metrics: { registeredVehicles: 2, activeVehicles: 1, jobsCreated: 0, jobsCompleted: 1,
        jobsOverdue: 0, jobsFailed: 0, tripsStarted: 0, recordedDistanceKm: 0,
        openIncidents: 1, staleVehicles: 0 },
      jobs: [{ referenceNo: 'UJI-001', title: 'Pengiriman uji', completedStops: 2, totalStops: 2, status: 'completed' }],
      vehicles: [], exceptions: [{ type: 'manual', description: 'Kendala ringan untuk uji operator', severity: 'low' }],
      dataQuality: { gpsFreshnessRatio: 1, coverageNotes: 'uji' },
    };
    const caption = formatReportWhatsAppCaption(snapshot);
    expect(caption).toContain('*LAPORAN ARMADA ARMADA UJI*');
    expect(caption).toContain('*SIMULASI*');
    expect(caption).toContain('selesai: 1');
    expect(caption).toContain('UJI-001: Pengiriman uji');
    expect(caption).toContain('Kendala ringan untuk uji operator');
    expect(caption).not.toContain('081266104300');
    expect(caption.length).toBeLessThanOrEqual(1024);
  });
});
