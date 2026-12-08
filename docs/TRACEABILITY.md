# Matriks keterlacakan kebutuhan

Setiap baris menghubungkan kebutuhan PRD ke data, API, layar, dan pengujian. Jika suatu modul berubah, ubah baris terkait dan dokumen sumber secara bersamaan.

| Kebutuhan | Tabel utama | API utama | Halaman | Uji kunci |
| --- | --- | --- | --- | --- |
| FR-01 Login dan role | `users`, `memberships`, `roles` | `/auth/*`, `/me` | login, settings | AUTH-01..03 |
| FR-02 Master dan tugas | `customers`, `vehicles`, `jobs`, `job_stops` | `/customers`, `/vehicles`, `/jobs` | jobs, vehicles | JOB-01 |
| FR-02A Registrasi armada | `vehicles.pool_location`, `vehicles.pool_position`, `vehicle_photos`, `vehicle_events` | `POST /vehicles`, `/vehicles/:id/photos/*`, `GET /vehicles/:id`, `GET /jobs/:id` | vehicles/new, vehicles/[id], vehicles, driver my-jobs/[id] | VEH-01..09 |
| FR-03 Assignment | `dispatch_assignments` | `/jobs/:id/assignments`, `/assignments/:id/*` | job detail, my-jobs | JOB-02 |
| FR-04 Trip/GPS | `trips`, `gps_points` | `/assignments/:id/start-trip`, `/trips/current`, `/trips/:id/gps-points`, `/map/vehicles` | trip, map | TRIP-01, TRIP-CURRENT-01, GPS-01..03 |
| FR-05 Bukti stop | `stop_events`, `proof_files`, `gps_points` | `/stops/:id/events`, `/stop-events/:id/proof-files` | my-jobs detail, trip | STOP-01..03, GPS-04, FILE-01 |
| FR-06 Dashboard | jobs, trips, gps, incidents | `/map/vehicles`, `/jobs`, `/incidents` | dashboard, map | data stale, filter role |
| FR-07 PDF/WA | report schedules/days/recipients/runs/deliveries/attempts | `/report-schedules`, `/report-runs`, `/report-deliveries` | reports | REP-01..05 |
| FR-08 Masalah | `incidents`, `incident_events` | `/incidents` | incidents | transisi, audit, tenant |
| FR-09 Geofence | `geofences`, `geofence_events`, `gps_points` | `/geofences` | map | GEO-01 |
| FR-10 Perawatan | `inspections`, `inspection_items`, `maintenance_plans`, `maintenance_work_orders` | `/inspections`, `/maintenance-*` | vehicles | checklist, due rule |

Catatan kontrak: endpoint yang ditulis sebagai prefix di tabel ini dijelaskan di `API-CONTRACT.md`; jangan membuat endpoint baru hanya karena nama tampilan di sini. Satu `report_delivery_attempt` adalah percobaan provider, sedangkan satu `report_delivery` adalah tujuan logis per penerima/run.

## Dampak perubahan umum

| Perubahan | Dokumen yang wajib diperiksa | Tes ulang |
| --- | --- | --- |
| Tambah kolom/status job | ERD, kamus, normalisasi, migrasi, API, workflow, PDF | JOB, STOP, REP, DATA. |
| Ubah definisi periode/jam laporan | PRD, kamus, API, laporan, deployment | REP-01, TIME-01, dst. |
| Ubah role/izin | PRD, auth, API, UI, security | AUTH, FILE dan tenant isolation. |
| Ubah sampling GPS | PWA, API, kamus, peta, metrik | GPS, UI-01, laporan coverage. |
| Ubah provider WA/template | Reports, consent, API webhook, deployment | CONSENT, REP-03..07. |

Tandai tiap FR `planned/in_progress/implemented/verified` di issue tracker setelah ada tes yang relevan. Dokumen ini tidak menyatakan fitur sudah diimplementasikan. Untuk demo portfolio, tunjukkan bukti runnable dan hasil tes, bukan hanya checklist teks.
