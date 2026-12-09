export interface ReportSummarySnapshot {
  schemaVersion: number;
  organizationId: string;
  organizationName: string;
  runId: string;
  timezone: string;
  localDate: string;
  periodStartAt: string;
  periodEndAt: string;
  generatedAt: string;
  isDemo?: boolean;
  metrics: {
    registeredVehicles: number;
    activeVehicles: number;
    jobsCreated: number;
    jobsCompleted: number;
    jobsOverdue: number;
    jobsFailed: number;
    tripsStarted: number;
    recordedDistanceKm: number;
    openIncidents: number;
    staleVehicles: number;
  };
  jobs: Array<{
    referenceNo: string;
    title: string;
    customerName?: string | null;
    driverName?: string | null;
    vehicleCode?: string | null;
    completedStops: number;
    totalStops: number;
    status: string;
    deadline?: string | null;
    anomalyNote?: string | null;
  }>;
  vehicles: Array<{
    code: string;
    plateNumber?: string | null;
    tripCount: number;
    recordedDistanceKm: number;
    lastGpsAt?: string | null;
    freshnessStatus: string;
  }>;
  exceptions: Array<{
    type: string;
    description: string;
    severity?: string;
  }>;
  dataQuality: {
    gpsFreshnessRatio: number;
    coverageNotes: string;
  };
}

function reportOrganizationName(snapshot: ReportSummarySnapshot): string {
  // Keep the stored snapshot untouched; only the presentation omits the seed suffix.
  return snapshot.organizationName.replace(/\s+Demo\b/gi, '').trim();
}

export function formatReportWhatsAppCaption(snapshot: ReportSummarySnapshot): string {
  const { metrics } = snapshot;
  const openIssues = snapshot.exceptions.slice(0, 2).map((item) =>
    `• ${item.description.replace(/[\r\n*]/g, ' ').slice(0, 100)}`
  );
  const completedJobs = snapshot.jobs.filter((item) => item.status === 'completed').slice(0, 2).map((item) =>
    `• ${item.referenceNo}: ${item.title.replace(/[\r\n*]/g, ' ').slice(0, 80)}`
  );
  const lines = [
    `*LAPORAN ARMADA ${reportOrganizationName(snapshot).toUpperCase()}*`,
    snapshot.isDemo ? '*SIMULASI*' : '',
    `*Periode:* ${snapshot.localDate} (${snapshot.timezone})`,
    '',
    '*Ringkasan operasional*',
    `• Tugas dibuat: ${metrics.jobsCreated} | selesai: ${metrics.jobsCompleted}`,
    `• Tugas terlambat: ${metrics.jobsOverdue} | gagal: ${metrics.jobsFailed}`,
    `• Armada aktif: ${metrics.activeVehicles}/${metrics.registeredVehicles} | stale: ${metrics.staleVehicles}`,
    `• Perjalanan dimulai: ${metrics.tripsStarted} | jarak GPS terekam: ${metrics.recordedDistanceKm.toFixed(1)} km`,
    `• Insiden terbuka: ${metrics.openIncidents}`,
    ...(completedJobs.length ? ['', '*Tugas selesai*', ...completedJobs] : []),
    ...(openIssues.length ? ['', '*Insiden perlu ditinjau*', ...openIssues] : []),
    '',
    '*Perhatian:* ' + (metrics.jobsOverdue + metrics.jobsFailed + metrics.openIncidents > 0
      ? `${metrics.jobsOverdue + metrics.jobsFailed + metrics.openIncidents} indikator memerlukan pemeriksaan operator.`
      : 'Tidak ada indikator tertunda/gagal atau insiden terbuka pada periode ini.'),
    `*Kualitas GPS:* ${Math.round(snapshot.dataQuality.gpsFreshnessRatio * 100)}% armada aktif terpantau segar.`,
    '',
    'Rincian tugas, armada, dan catatan kualitas data ada pada PDF terlampir.',
  ];
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').slice(0, 1024);
}

export function renderReportHtml(data: ReportSummarySnapshot): string {
  const organizationName = reportOrganizationName(data);
  // Older persisted snapshots did not contain detail arrays or failed-job counts.
  // Keep those fields unavailable rather than claiming they were measured as zero.
  const jobs = Array.isArray(data.jobs) ? data.jobs : [];
  const vehicles = Array.isArray(data.vehicles) ? data.vehicles : [];
  const exceptions = Array.isArray(data.exceptions) ? data.exceptions : [];
  const localDate = data.localDate || new Date(data.periodStartAt).toLocaleDateString('sv-SE', { timeZone: data.timezone });
  const attentionCount = Number.isFinite(data.metrics.jobsFailed)
    ? data.metrics.openIncidents + data.metrics.jobsOverdue + data.metrics.jobsFailed
    : null;
  const demoBadge = (data.isDemo || /\bDemo\b/i.test(data.organizationName))
    ? '<span style="background:#fee2e2;color:#991b1b;padding:4px 8px;border-radius:4px;font-size:12px;font-weight:bold;">DATA SIMULASI</span>'
    : '';

  const jobRows = jobs.map(j => `
    <tr>
      <td style="font-family:monospace;font-weight:600;">${j.referenceNo}</td>
      <td>${j.title}</td>
      <td>${j.customerName || '-'}</td>
      <td>${j.driverName || '-'} / ${j.vehicleCode || '-'}</td>
      <td style="text-align:center;">${j.completedStops}/${j.totalStops}</td>
      <td><span class="badge ${j.status}">${j.status}</span></td>
      <td>${j.deadline ? new Date(j.deadline).toLocaleTimeString() : '-'}</td>
    </tr>
  `).join('');

  const vehicleRows = vehicles.map(v => `
    <tr>
      <td style="font-weight:600;">${v.code} (${v.plateNumber || '-'})</td>
      <td style="text-align:center;">${v.tripCount}</td>
      <td style="text-align:right;">${v.recordedDistanceKm.toFixed(1)} km</td>
      <td>${v.lastGpsAt ? new Date(v.lastGpsAt).toLocaleTimeString() : 'Belum ada GPS'}</td>
      <td><span class="badge ${v.freshnessStatus}">${v.freshnessStatus}</span></td>
    </tr>
  `).join('');

  const exceptionItems = !Array.isArray(data.exceptions)
    ? '<li>Rincian pengecualian tidak tersedia pada snapshot lama.</li>'
    : exceptions.length > 0
    ? exceptions.map(e => `<li><strong>[${e.type.toUpperCase()}]</strong> ${e.description}</li>`).join('')
    : '<li>Tidak ada insiden atau pengecualian tercatat pada periode ini.</li>';

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Laporan Operasi Armada - ${organizationName}</title>
  <style>
    @page {
      size: A4;
      margin: 15mm;
    }
    body {
      font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
      color: #1e293b;
      margin: 0;
      padding: 0;
      font-size: 13px;
      line-height: 1.5;
    }
    .header {
      border-bottom: 2px solid #0284c7;
      padding-bottom: 12px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .header h1 {
      margin: 0 0 4px 0;
      font-size: 22px;
      color: #0f172a;
    }
    .header .meta {
      font-size: 11px;
      color: #64748b;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 24px;
    }
    .card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px 14px;
    }
    .card .label {
      font-size: 11px;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .card .value {
      font-size: 20px;
      font-weight: 700;
      color: #0f172a;
      margin-top: 4px;
    }
    h2 {
      font-size: 15px;
      color: #0f172a;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 6px;
      margin-top: 24px;
      margin-bottom: 12px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 16px;
      font-size: 12px;
    }
    th, td {
      border: 1px solid #e2e8f0;
      padding: 6px 8px;
      text-align: left;
    }
    th {
      background: #f1f5f9;
      font-weight: 600;
      color: #334155;
    }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: bold;
      text-transform: uppercase;
    }
    .badge.completed { background: #dcfce7; color: #166534; }
    .badge.in_progress { background: #dbeafe; color: #1e40af; }
    .badge.scheduled { background: #fef3c7; color: #92400e; }
    .badge.failed { background: #fee2e2; color: #991b1b; }
    .badge.fresh { background: #dcfce7; color: #166534; }
    .badge.stale { background: #ffedd5; color: #9a3412; }
    .badge.never_seen { background: #f1f5f9; color: #475569; }
    .methodology {
      background: #f8fafc;
      border-left: 4px solid #94a3b8;
      padding: 8px 12px;
      font-size: 11px;
      color: #475569;
      margin-top: 24px;
    }
    .footer {
      margin-top: 30px;
      border-top: 1px solid #e2e8f0;
      padding-top: 8px;
      font-size: 10px;
      color: #94a3b8;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${organizationName} — Laporan Operasi Armada</h1>
      <div class="meta">
        Periode: ${localDate} (00:00 - 23:59 ${data.timezone}) &bull; Dibuat pada ${new Date(data.generatedAt).toLocaleString('id-ID', { timeZone: data.timezone })}
      </div>
    </div>
    <div>${demoBadge}</div>
  </div>

  <div class="grid">
    <div class="card">
      <div class="label">Kendaraan Beroperasi</div>
      <div class="value">${data.metrics.activeVehicles} / ${data.metrics.registeredVehicles}</div>
    </div>
    <div class="card">
      <div class="label">Tugas Selesai</div>
      <div class="value">${data.metrics.jobsCompleted}</div>
      <div class="label">${data.metrics.jobsCreated} tugas baru dalam periode</div>
    </div>
    <div class="card">
      <div class="label">Jarak Terekam (GPS)</div>
      <div class="value">${data.metrics.recordedDistanceKm.toFixed(1)} km</div>
    </div>
    <div class="card">
      <div class="label">Perlu Perhatian</div>
      <div class="value" style="color: ${attentionCount === null ? '#92400e' : attentionCount > 0 ? '#b91c1c' : '#15803d'}">
        ${attentionCount === null ? 'Tidak tersedia' : attentionCount}
      </div>
    </div>
  </div>

  <h2>Daftar Tugas</h2>
  <table>
    <thead>
      <tr>
        <th>No. Ref</th>
        <th>Judul</th>
        <th>Pelanggan</th>
        <th>Driver / Armada</th>
        <th>Progress Stop</th>
        <th>Status</th>
        <th>Batas Waktu</th>
      </tr>
    </thead>
    <tbody>
      ${jobRows || `<tr><td colspan="7" style="text-align:center;">${Array.isArray(data.jobs) ? 'Tidak ada tugas pada periode ini' : 'Rincian tugas tidak tersedia pada snapshot lama'}</td></tr>`}
    </tbody>
  </table>

  <h2>Ringkasan Armada</h2>
  <table>
    <thead>
      <tr>
        <th>Kendaraan</th>
        <th>Jml Trip</th>
        <th>Jarak Terekam</th>
        <th>GPS Terakhir</th>
        <th>Status Lokasi</th>
      </tr>
    </thead>
    <tbody>
      ${vehicleRows || `<tr><td colspan="5" style="text-align:center;">${Array.isArray(data.vehicles) ? 'Tidak ada kendaraan aktif' : 'Rincian armada tidak tersedia pada snapshot lama'}</td></tr>`}
    </tbody>
  </table>

  <h2>Pengecualian & Perlu Perhatian</h2>
  <ul style="padding-left: 20px; font-size: 12px; color: #334155;">
    ${exceptionItems}
  </ul>

  <div class="methodology">
    <strong>Metodologi & Batasan Data:</strong><br>
    Jarak dihitung secara spasial dari segmen titik GPS valid yang diterima server selama trip aktif, bukan pembacaan odometer kendaraan fisik. Titik lokasi diperoleh dari PWA pengemudi dalam mode foreground (aktif). Gap data dapat terjadi bila aplikasi diminimalkan atau sistem operasi menjeda pelacakan. Data yang tidak tersedia ditampilkan sebagai simbol dash (-), bukan nilai nol yang menyesatkan.
  </div>

  <div class="footer">
    <div>FleetOps Reporting Engine &bull; Run ID: ${data.runId || 'Tidak tersedia'}</div>
    <div>Detail rute lengkap tersedia melalui portal web operator terotorisasi.</div>
  </div>
</body>
</html>`;
}

/**
 * Render HTML laporan menjadi PDF nyata memakai Chromium Playwright.
 * Dipakai worker dan test-run API agar PDF yang diunduh bukan HTML.
 */
export async function renderReportPdf(html: string): Promise<Buffer> {
  // Import dinamis agar proses yang tidak merender PDF tidak memuat browser.
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate:
        '<div style="font-size:8px;color:#94a3b8;width:100%;padding:0 15mm;display:flex;justify-content:space-between;"><span>FleetOps — laporan otomatis</span><span>Halaman <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
      margin: { top: '15mm', bottom: '18mm', left: '15mm', right: '15mm' },
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}

export function formatWhatsAppMessage(data: ReportSummarySnapshot): string {
  const attentionCount = data.metrics.openIncidents + data.metrics.jobsOverdue + data.metrics.jobsFailed;
  return `Yth. Tim Operasional ${reportOrganizationName(data)}, laporan armada untuk ${data.localDate} (${data.timezone}) telah tersedia. Tugas selesai ${data.metrics.jobsCompleted}, tugas baru ${data.metrics.jobsCreated}, tugas perlu perhatian ${attentionCount}, kendaraan beroperasi ${data.metrics.activeVehicles}/${data.metrics.registeredVehicles}, jarak GPS terekam ${data.metrics.recordedDistanceKm.toFixed(1)} km. Rincian dan catatan kelengkapan data terlampir pada PDF. Laporan dibuat ${new Date(data.generatedAt).toLocaleTimeString('id-ID', { timeZone: data.timezone })}. — FleetOps`;
}

