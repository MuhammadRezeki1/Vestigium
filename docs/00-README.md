# GPS Tracking / FleetOps — Paket Spesifikasi Implementasi

**Versi dokumen:** 1.0, 14 November 2026  
**Tujuan:** portofolio aplikasi operasi armada dengan dashboard operator dan PWA pengemudi.  
**Status:** rancangan untuk diimplementasikan; bukan aplikasi yang sudah berjalan. Semua contoh organisasi, nomor kendaraan, dan data demo harus fiktif.

## Mulai di sini

Buka ZIP, lalu baca berurutan `PRD.md` → `SCOPE-ACCEPTANCE.md` → `ARCHITECTURE.md` → `ERD.md` → `DATABASE-DICTIONARY.md` → `NORMALIZATION-CONSTRAINTS.md` → `API-CONTRACT.md` → `WORKFLOWS-STATE.md` → `REPORT-WA-PDF.md`. `AGENTS.md` dan `SKILL.md` berisi instruksi kerja untuk AI pembangun, bukan pengganti spesifikasi. Seluruh berkas spesifikasi `.md` berada di dalam folder `docs/` agar struktur repositori tetap rapi dan terpusat.

## Indeks berkas dan keputusan yang dikunci

| File | Kegunaan dan keluaran yang diharapkan |
| --- | --- |
| `PRD.md` | Masalah, persona, aturan produk, fitur, metrik, dan skenario sukses. |
| `SCOPE-ACCEPTANCE.md` | Batas MVP, kriteria penerimaan dengan hasil yang bisa diperiksa. |
| `ARCHITECTURE.md` | Batas komponen, deployment, dependensi, alur request/event. |
| `TECH-STACK.md` | Stack final, alasan pilihan, pembatasan versi dan lisensi. |
| `PROJECT-STRUCTURE.md` | Struktur monorepo Next.js/NestJS/worker, tanggung jawab folder. |
| `DASHBOARD-TEMPLATE.md` | Asal template shadcn `dashboard-01`, route dan tata letak layar. |
| `ERD.md` | ERD domain, kardinalitas, invariant lintas tabel. |
| `DATABASE-DICTIONARY.md` | Tabel, tipe, nullability, status, kunci dan definisi metrik. |
| `NORMALIZATION-CONSTRAINTS.md` | 1NF–3NF, snapshot, FK tenant, partial unique, indeks dan migrasi. |
| `API-CONTRACT.md` | Endpoint, hak akses, payload, error, pagination dan idempotensi. |
| `WORKFLOWS-STATE.md` | Transisi kerja, concurrency, GPS, geofence dan insiden. |
| `AUTH-RBAC.md` | Matriks hak akses dan pemeriksaan scope resource. |
| `PWA-GPS-OFFLINE.md` | Tracking foreground, izin, offline queue dan ketidakpastian data. |
| `REPORT-WA-PDF.md` | Jadwal lokal, worker, PDF, template WA, retry dan webhook. |
| `TESTING-QA.md` | Skenario uji yang mengukur invariant dan kriteria P0/P1. |
| `DEPLOYMENT-OPS.md` | Environments, konfigurasi, migrasi, backup, observabilitas. |
| `BACKLOG-MILESTONES.md` | Urutan implementasi realistis untuk portofolio. |
| `SECURITY-PRIVACY.md` | Ancaman, izin lokasi, retensi, audit dan akses berkas. |
| `DECISIONS-SOURCES.md` | Keputusan final, hal terbuka, serta sumber primer resmi. |
| `TRACEABILITY.md` | Jejak FR → API → tabel → layar → pengujian. |
| `MIGRATION-PLAN.md` | Urutan migrasi dan SQL constraint representatif. |
| `DEMO-SEED.md` | Dataset fiktif, skenario demo, dan expected result. |
| `MANUAL-ROLE-SIMULATION.md` | Satu alur uji manual Admin, Operator, Driver, dan Viewer pada deployment aktif. |
| `AGENTS.md` | Aturan operasional AI di repository proyek. |
| `SKILL.md` | Prosedur singkat AI yang menunjuk spesifikasi kanonis. |

## Aturan sumber kebenaran

1. Produk dan prioritas: `PRD.md`. Status dan transisinya: `WORKFLOWS-STATE.md`.
2. Nama kolom dan semantik null: `DATABASE-DICTIONARY.md`. Invariant DB: `NORMALIZATION-CONSTRAINTS.md`; urutan pembuatan: `MIGRATION-PLAN.md`.
3. Bentuk HTTP dan error: `API-CONTRACT.md`. Izin: `AUTH-RBAC.md`. Komponen UI: `DASHBOARD-TEMPLATE.md`.
4. Jika dua dokumen tidak cocok, hentikan perubahan terkait, catat konflik, pilih satu keputusan, lalu ubah semua dokumen yang terdampak sebelum coding. Jangan diam-diam mengarang tabel, izin, endpoint, atau kategori WA.
5. Contoh SQL/JSON dimaksudkan sebagai kontrak desain. Tetap jalankan migrasi terhadap PostgreSQL sungguhan dan tes terhadap provider sandbox sebelum menyebut fitur selesai.

## Alur implementasi

Buat repo dari `PROJECT-STRUCTURE.md`; pasang basis data; terapkan migrasi dan seed; implementasikan auth/RBAC; jobs dan assignments; PWA trip/GPS/stop; dashboard; reporting PDF dan WA; lalu P1 ops dan hardening. Demo boleh memakai simulasi pengemudi dengan label jelas. Integrasi WhatsApp nyata memerlukan akun, template dan persetujuan penerima; mock provider untuk demo lokal.

## Batas penting

PWA dapat dipasang sebagai aplikasi web dan mengambil geolocation dengan izin ketika halaman aktif. Tidak menjanjikan pelacakan terus menerus saat aplikasi ditutup atau OS membatasi background. Jangan menampilkan titik GPS terakhir sebagai posisi real time tanpa timestamp, akurasi dan label stale. Jarak GPS tidak sama dengan odometer atau jarak rute jalan.
