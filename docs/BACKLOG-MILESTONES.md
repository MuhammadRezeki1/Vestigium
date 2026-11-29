# Backlog dan urutan implementasi

| Fase | Hasil reviewable | Gate |
| --- | --- | --- |
| 0. Fondasi | Monorepo, CI, Compose, migrasi, seed, session, auth, RBAC | AUTH-01..03 lulus. |
| 1. Master dan tugas | Customer, vehicle, jobs/stops, assignments, UI operator adaptasi dashboard-01 | JOB-01..02 lulus. |
| 2. PWA pengemudi | My jobs, accept/reject, trip, GPS foreground, IndexedDB retry, map operator | TRIP-01, GPS-01..03 lulus perangkat. |
| 3. Bukti/insiden | Stop events, foto privat, queue masalah, resolve | STOP-01..03 dan FILE-01 lulus. |
| 4. Laporan | Schedule UI, worker, PDF, template WA, webhook, log delivery | REP-01..05 lulus di mock dan sandbox yang diizinkan. |
| 5. Tambahan | Geofence, inspections, maintenance, CSV | Uji modul dan regresi P0/P1. |

## Demo untuk perekrut

1. Login operator; buat job 2 stop dan pilih driver + kendaraan.
2. Login driver pada PWA terpasang; terima dan mulai trip; lihat titik baru di dashboard. Tunjukkan timestamp dan label stale setelah tab disembunyikan.
3. Selesaikan stop pertama dengan foto; tandai stop kedua gagal; operator triage incident.
4. Buat jadwal demo, tampilkan preview PDF dan pesan formal, lakukan test send ke nomor yang telah opt-in bila kredensial resmi tersedia; jika belum, perlihatkan mock jelas berlabel.
5. Jelaskan constraint DB, batas PWA, retry idempotent, dan akses empat role.

Jangan memulai fase berikutnya sebelum alur fase sekarang bisa didemokan. Perkiraan durasi tidak dikunci; sesuaikan dengan kemampuan pengembang dan umpan balik target perusahaan.

## Urutan kerja dua mingguan (estimasi untuk satu pengembang, bukan janji deadline)

| Sprint | Deliverable reviewable | Gate |
| --- | --- | --- |
| 0 | Repo, Next/Nest/worker, compose DB/PostGIS/Redis/storage, CI, migration 0001–0003. | Build + migration fresh. |
| 1 | Login, membership, role guard, CRUD master, org A/B test. | AUTH dan DATA tenant lulus. |
| 2 | Job/stop, assignment, trip state dan concurrency. | JOB/TRIP race lulus. |
| 3 | PWA driver, GPS foreground, offline dedupe, proof privat, map. | GPS/STOP/FILE uji browser + API. |
| 4 | Dashboard, insiden, KPI, stale dan empty states. | UI angka cocok query snapshot. |
| 5 | Scheduler, PDF, mock WA, real adapter dan webhook jika akun siap. | REP/TIME/CONSENT lulus. |
| 6 | P2 geofence/maintenance, hardening, demo, dokumentasi hasil. | GEO dan operasional lulus. |

Jika waktu portofolio terbatas, selesaikan P0 dan P1 laporan mock yang jujur terlebih dahulu; P2 tetap didokumentasikan tetapi jangan ditampilkan sebagai selesai. Setiap sprint berakhir dengan demo dan catatan mismatch kontrak.
