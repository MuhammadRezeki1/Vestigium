# Kamus data kanonis

Konvensi: `id` UUID PK; semua tenant-owned table memiliki `organization_id UUID NOT NULL`, `created_at TIMESTAMPTZ NOT NULL` bila masuk akal; FK bertipe UUID; teks terbatas secara DTO/DB; waktu kejadian `TIMESTAMPTZ` disimpan UTC. `NULL` hanya pada kolom yang eksplisit bertanda `?`. Status teks memakai CHECK atau tabel lookup dengan nilai di bawah. `UQ` dan indeks rinci di `NORMALIZATION-CONSTRAINTS.md`.

## Identitas, kendaraan dan pelanggan

| Tabel | Kolom bisnis wajib/opsional | Relasi/unik |
| --- | --- | --- |
| `organizations` | `id`, `name text`, `timezone text`, `created_at` | `timezone` IANA. |
| `users` | `id`, `name text`, `email citext`, `phone_e164 text?`, `password_hash text`, `is_active bool` | email UQ; phone UQ saat ada. |
| `roles` | `id`, `code text`, `name text` | code UQ: admin/operator/driver/viewer. |
| `memberships` | `id`, `organization_id`, `user_id`, `role_id`, `status text` | UQ(org,user); status active/suspended. |
| `vehicles` | `id`, `organization_id`, `code text`, `plate_number text?`, `status text`, `vehicle_type?`, `brand?`, `model?`, `production_year?`, `chassis_number?`, `engine_number?`, `capacity_value?`, `capacity_unit?`, `pool_location?`, `pool_position geography(Point,4326)?`, `initial_odometer?`, `odometer_unit?`, `operational_notes?`, `registration_expires_on?`, `inspection_expires_on?`, `insurance_expires_on?`, `created_at`, `updated_at` | code UQ per org; status available/in_service/out_of_service. `pool_position` adalah titik pool statis pilihan operator, bukan GPS terakhir; bila terisi `pool_location` wajib ada. Kolom baru nullable agar armada lama valid. |
| `vehicle_photos` | `id`, `organization_id`, `vehicle_id`, `storage_key`, `mime_type`, `size_bytes`, `width`, `height`, `angle`, `is_primary`, `created_by_membership_id`, `created_at` | FK gabungan tenant ke vehicle dan membership; satu foto utama/armada; maksimal 6 foto oleh transaksi API. Byte WebP disimpan privat. |
| `vehicle_events` | `id`, `organization_id`, `vehicle_id`, `actor_membership_id`, `event_type`, `photo_id?`, `created_at` | Audit append-only `created/photo_added/photo_deleted/photo_primary_changed`; FK gabungan tenant. |
| `customers` | `id`, `organization_id`, `name text`, `contact_name text?`, `contact_phone text?`, `address text?`, `location geography(Point,4326)?` | Customer boleh dipakai ulang oleh banyak jobs. Koordinat lokasi opsional, tetapi jika ada wajib disertai alamat; longitude disimpan sebelum latitude. Hapus master hanya jika belum direferensikan job; perubahan alamat tanpa koordinat mengosongkan lokasi agar titik lama tidak dipakai. |

Validasi pendaftaran kendaraan: `code` 1–50 karakter `[A-Z0-9-]` setelah uppercase; `plate_number` opsional, maksimum 30 karakter, uppercase/spasi tunggal, format 1–2 huruf + 1–4 angka + opsional 1–3 huruf. `brand`, `model`, `chassis_number`, `engine_number` maksimal 80; `pool_location` maksimal 160; `operational_notes` maksimal 1000. `production_year` 1900 hingga tahun berjalan + 1. Kapasitas positif sampai 1.000.000 dengan satuan `kg`/`ton`; odometer awal 0–10.000.000 dengan satuan `km`. Pasangan nilai/satuan hadir bersama. Tanggal masa berlaku `YYYY-MM-DD` valid atau NULL. Semua kolom baru nullable untuk armada lama. Status awal hanya `available` dari server.

`pool_position` dikirim API sebagai `poolLatitude` (-90..90) dan `poolLongitude` (-180..180), keduanya atau tidak sama sekali. PostGIS membangun titik dengan urutan longitude, latitude. `pool_location` tanpa titik tetap valid untuk data lama/input teks; titik tanpa nama/alamat ditolak oleh API dan CHECK DB.

## Tugas dan telemetri

| Tabel | Kolom bisnis wajib/opsional | Relasi/unik |
| --- | --- | --- |
| `jobs` | `id`, `organization_id`, `customer_id?`, `reference_no text`, `title text`, `planned_date date`, `status text`, `version int`, `completed_at?`, `created_by_membership_id`, `created_at` | UQ(org,reference_no); status draft/scheduled/in_progress/completed/canceled; version mulai 1 untuk optimistic lock. |
| `job_stops` | `id`, `organization_id`, `job_id`, `sequence_no int`, `stop_type text`, `address_snapshot text`, `location geography(Point,4326)`, `window_start_at?`, `window_end_at?`, `status text`, `items_description?` | UQ(job_id,sequence_no); type pickup/dropoff/service; status pending/arrived/completed/failed; `items_description` ditetapkan pada pickup, lalu disalin otomatis ke dropoff dari pickup terdekat sebelumnya. Salinan dropoff tidak dapat diubah mandiri; API menyinkronkannya dalam transaksi. CRUD titik pending hanya untuk job draft/scheduled sebelum trip; stop dengan event atau upload tidak boleh dimutasi/dihapus. |
| `dispatch_assignments` | `id`, `organization_id`, `job_id`, `driver_membership_id`, `vehicle_id`, `assigned_by_membership_id`, `status text`, `assigned_at`, `closed_at?`, `cancel_reason?` | status assigned/accepted/rejected/in_progress/completed/canceled; satu aktif per job; `cancel_reason` 3–500 karakter wajib untuk pembatalan operator sebelum reassign. |
| `assignment_events` | `id`, `organization_id`, `assignment_id`, `actor_membership_id?`, `event_type`, `from_status?`, `to_status`, `reason?`, `created_at` | Audit immutable transisi assignment: assigned/accepted/rejected/canceled/started/ended; FK gabungan tenant. |
| `trips` | `id`, `organization_id`, `assignment_id`, `vehicle_id`, `driver_membership_id`, `started_at`, `ended_at?`, `end_reason?` | assignment_id UQ; end_reason completed/aborted bila selesai. |
| `gps_points` | `id`, `organization_id`, `trip_id`, `sample_id uuid`, `position geography(Point,4326)`, `accuracy_m numeric`, `captured_at`, `received_at`, `speed_mps numeric?` | UQ(trip_id,sample_id); immutable. |
| `stop_events` | `id`, `organization_id`, `stop_id`, `actor_membership_id`, `event_type text`, `occurred_at`, `note?`, `recipient_name?`, `failure_reason?`, `position geography(Point,4326)?`, `client_event_id uuid` | UQ(stop_id,client_event_id); event arrived/completed/failed. Untuk `arrived`, `position` berasal dari titik `gps_points` trip yang sudah diterima server, bukan koordinat payload event. |
| `proof_uploads` | `id`, `organization_id`, `stop_id`, `stop_event_id?`, `actor_membership_id`, `storage_key`, `mime_type`, `declared_size_bytes`, `declared_checksum_sha256`, `actual_size_bytes?`, `actual_checksum_sha256?`, `status`, `proof_file_id?`, `verified_at?`, `expires_at`, `created_at`, `updated_at` | status pending/uploaded/verified/attached/expired; intent dua langkah, unik storage_key, FK gabungan org/stop/event/actor. |
| `proof_files` | `id`, `organization_id`, `stop_event_id`, `storage_key text`, `mime_type text`, `size_bytes bigint`, `checksum_sha256 text`, `proof_upload_id?`, `created_at` | File privat; hanya dibuat setelah upload intent terverifikasi (`proof_upload_id` unik); event_type completed/failed. |

## Pemantauan/perawatan

| Tabel | Kolom bisnis wajib/opsional | Relasi/unik |
| --- | --- | --- |
| `geofences` | `id`, `organization_id`, `name`, `area geometry(Polygon,4326)`, `is_active` | Batas polygon valid; satu org. |
| `geofence_events` | `id`, `organization_id`, `geofence_id`, `gps_point_id`, `event_type`, `occurred_at` | UQ(geofence_id,gps_point_id,event_type); entered/exited. |
| `incidents` | `id`, `organization_id`, `job_id?`, `vehicle_id?`, `type`, `type_detail?`, `severity`, `status`, `description`, `reported_by_membership_id?`, `assigned_to_membership_id?`, `resolved_at?` | Tepat satu subjek; status open/acknowledged/resolved; type overdue_job/stale_gps/vehicle_issue/manual; `type_detail` menyimpan label tipe kendala yang diinput manual (3–120 karakter) dan wajib bila `type=manual`. |
| `incident_events` | `id`, `organization_id`, `incident_id`, `actor_membership_id?`, `event_type`, `from_status?`, `to_status`, `note?`, `created_at` | Append-only; event opened/assigned/acknowledged/resolved/reopened. |
| `incident_uploads` | `id`, `organization_id`, `job_id?`, `vehicle_id?`, `incident_id?`, `actor_membership_id`, `storage_key`, `mime_type`, declared/actual size + SHA-256, `status`, `expires_at`, timestamps | Job XOR vehicle; attached uploads reference incident and become immutable; tenant-composite FKs; private JPEG/PNG/WebP/MP4/WebM. |
| `inspections` | `id`, `organization_id`, `vehicle_id`, `driver_membership_id`, `inspected_at`, `overall_status` | overall_status pass/issue. |
| `inspection_items` | `inspection_id`, `item_code`, `result`, `note?` | PK(inspection_id,item_code); result ok/issue/not_checked. |
| `maintenance_plans` | `id`, `organization_id`, `vehicle_id`, `service_type`, `due_date?`, `due_odometer_km?`, `is_active` | Minimal satu pemicu due. Odometer diinput manusia, bukan jarak GPS. |
| `maintenance_work_orders` | `id`, `organization_id`, `vehicle_id`, `plan_id?`, `status`, `opened_at`, `completed_at?`, `odometer_km?`, `cost?`, `notes?` | status open/in_progress/done/canceled; cocokkan vehicle dengan plan. |

## Laporan

`ai_provider_credentials` menyimpan koneksi AI per organisasi: `organization_id UUID` FK organisasi, `provider text` (`9router/openrouter/openai/anthropic/deepseek`), `encrypted_api_key text` (AES-256-GCM dengan AAD organisasi/provider), `model text`, `is_active bool`, `created_at`, `updated_at`. PK `(organization_id,provider)` dan partial unique index `is_active=true` memastikan satu provider aktif per organisasi. Key plaintext tidak pernah dikembalikan API.

`ai_provider_events` adalah audit append-only perubahan koneksi: `id`, `organization_id`, `provider`, `actor_membership_id`, `action` (`saved/deleted`), `model?`, `created_at`. FK gabungan memastikan actor berasal dari organisasi yang sama; event tidak pernah menyimpan key.

| Tabel | Kolom bisnis wajib/opsional | Relasi/unik |
| --- | --- | --- |
| `report_schedules` | `id`, `organization_id`, `name`, `local_time time`, `timezone text`, `period_policy text`, `is_active`, `created_by_membership_id` | MVP period_policy previous_calendar_day. |
| `report_schedule_days` | `schedule_id`, `iso_weekday smallint` | PK(schedule_id,iso_weekday), 1–7. |
| `report_recipients` | `organization_id`, `schedule_id`, `recipient_membership_id`, `opted_in_at timestamptz`, `opted_out_at?`, `phone_e164_consented`, `consent_source` | PK(schedule_id,recipient_membership_id); FK gabungan org ke schedule dan membership. |
| `report_runs` | `id`, `organization_id`, `schedule_id`, `scheduled_for`, `period_start_at`, `period_end_at`, `status`, `pdf_storage_key?`, `summary_snapshot jsonb?`, `generated_at?`, `processing_token uuid?`, `processing_lease_until timestamptz?` | UQ(schedule_id,scheduled_for); status queued/generating/generated/completed/partial_failed/failed. Kedua kolom lease harus sama-sama NULL atau terisi. |
| `report_deliveries` | `id`, `organization_id`, `run_id`, `recipient_membership_id`, `phone_e164_snapshot`, `status`, `attempt_count int`, `wa_message_id?`, `last_error?`, `sent_at?`, `delivered_at?` | UQ(run_id,recipient_membership_id), UQ(wa_message_id) bila ada; status pending/submitted/sent/delivered/read/failed/uncertain. Snapshot status kini; attempt detail di tabel berikut. |
| `report_delivery_attempts` | `id`, `organization_id`, `delivery_id`, `attempt_no int`, `started_at`, `finished_at?`, `status`, `wa_message_id?`, `error_code?` | UQ(delivery_id,attempt_no), wa_message_id unik bila ada; status started/submitted/failed/uncertain. Append-only attempt audit. |
| `report_delivery_events` | `id`, `organization_id`, `delivery_id`, `provider`, `wa_message_id`, `from_status`, `to_status`, `created_at` | Audit append-only ack provider; FK gabungan tenant ke delivery. Ditulis satu transaksi dengan perubahan status current. |

## Definisi metrik laporan

- **Kendaraan beroperasi**: kendaraan dengan trip `started_at` dalam periode atau interval trip yang beririsan periode, sesuai aturan query terdokumentasi; tidak sama dengan jumlah marker terbaru.
- **Perjalanan tercatat**: trip yang mulai dalam `[period_start_at, period_end_at)`; trip lintas hari dibahas di laporan sebagai berlanjut, tanpa menghitung dua kali awalnya.
- **Jarak terekam**: jumlah jarak segmen titik GPS valid berurutan dalam periode, dengan titik batas periode disertakan untuk segmen yang beririsan bila diperlukan; pisahkan dari odometer kendaraan.
- **Tugas selesai/terlambat**: berdasarkan status job/stop dan batas waktu yang ditentukan, bukan sekadar tidak ada GPS.
- **Stale**: `now - max(received_at)` melebihi threshold organisasi pada trip aktif; jika belum ada titik, status “belum ada GPS”.

## Tipe, default, dan kebijakan null yang berlaku lintas tabel

- `id UUID NOT NULL DEFAULT gen_random_uuid()` untuk entity ber-ID; `organizations`, `users`, `roles` tidak punya `organization_id` karena bukan tenant child. Semua entity tenant utama punya `organization_id UUID NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` dan `updated_at` untuk baris mutable. Event immutable memakai `created_at`/waktu peristiwa tanpa `updated_at`.
- `email CITEXT NOT NULL` setelah ekstensi `citext`. Nomor `phone_e164` disimpan seperti `+628...`, divalidasi pada boundary DTO; kosong berarti `NULL`, bukan string kosong. `name`, `code`, `reference_no` dipangkas dan tidak kosong.
- `accuracy_m NUMERIC(8,2) NOT NULL CHECK >=0`; `speed_mps NUMERIC(9,3)` nullable dan jika terisi >=0; `cost NUMERIC(14,2)` nullable >=0; `due_odometer_km NUMERIC(12,1)` nullable >=0. Jangan gunakan float untuk uang.
- `gps_points.position GEOGRAPHY(Point,4326) NOT NULL`: longitude -180..180, latitude -90..90; API mengirim `lat` dan `lng`, backend membentuk `ST_SetSRID(ST_MakePoint(lng,lat),4326)::geography`. `geofences.area GEOMETRY(Polygon,4326) NOT NULL` harus valid dan dibatasi ruang lingkup geografi bisnis.
- Gunakan `TEXT` + `CHECK IN (...)` untuk status pada migrasi awal, supaya kontrak sama dengan API; setiap nilai baru butuh migrasi dan perubahan DTO/UI. `BOOL` default `false` untuk `is_active` bila user belum mengaktifkan, kecuali `users.is_active` sesuai proses registrasi admin.
- Semua FK ke membership dipertahankan saat akun disuspend. `reported_by_membership_id` di incidents boleh null untuk insiden sistem; `assigned_to_membership_id` null bila belum ditangani. Jangan pakai `ON DELETE CASCADE` untuk histori tugas, trip, GPS, laporan dan audit.

## Kontrak status/kolom kondisional

| Entity | Kondisi | Constraint atau validator |
| --- | --- | --- |
| `trips` | `ended_at IS NULL` | `end_reason IS NULL`; saat ended wajib reason, ended_at > started_at. |
| `job_stops` | kedua window ada | `window_end_at > window_start_at`; satu sisi kosong diperbolehkan hanya bila produk mengizinkan jendela terbuka. MVP wajib keduanya terisi atau keduanya null. |
| `stop_events` | `event_type=failed` | `failure_reason` wajib dan tidak kosong. |
| `stop_events` | `event_type=completed` | `recipient_name` opsional menurut stop type; proof diwajibkan oleh service untuk `dropoff`. |
| `incidents` | `status=resolved` | `resolved_at` wajib; bila open/acknowledged, null. |
| `maintenance_plans` | aktif | setidaknya salah satu `due_date` atau `due_odometer_km` terisi. |
| `report_runs` | status `generated/completed/partial_failed` | `pdf_storage_key` dan `summary_snapshot` harus ada; status `failed` dapat belum punya PDF. |
| `report_deliveries` | `submitted/sent/delivered/read` | `wa_message_id` ada jika provider menyediakan; jangan mengarang ID pada mock. |

## Aturan pelaporan dan query analitik

- `period_start_at` inklusif, `period_end_at` eksklusif. Konversi midnight lokal kedua tanggal secara terpisah ke UTC; jangan mengasumsikan semua hari 24 jam karena DST.
- “Job dibuat” = `jobs.created_at` dalam periode. “Job selesai” = transisi ke completed dalam periode; `jobs.completed_at` wajib ada pada migrasi dispatch untuk metrik akhir. Sumber kebenaran waktu completion ini harus diset pada transaksi stop final, immutable setelah selesai.
- Tren ringkasan tujuh hari memakai tanggal lokal organisasi dari `jobs.created_at`, `jobs.completed_at`, dan `incidents.created_at`; hari tanpa event bernilai nol. Data dibatasi `organization_id` sesi. Waktu pembaruan adalah waktu snapshot API, bukan waktu kejadian GPS.
- “Job terlambat” pada cut-off = job belum completed dengan minimal satu stop `window_end_at < period_end_at`, atau stop completed terlambat menurut event waktu; pisahkan `open_overdue` dari `completed_late` agar tidak menghitung ganda.
- “Jarak terekam” dihitung dari segmen antar titik valid berurutan dengan threshold akurasi dan batas kecepatan yang terdokumentasi; tandai coverage rendah, jangan menginterpolasi gap menjadi perjalanan pasti. Tampilkan satu desimal dan `N/A` bila tidak ada titik yang cukup.
- “Kendaraan beroperasi” = kendaraan unik dengan interval trip `[started_at, coalesce(ended_at,infinity))` beririsan periode; “trip dimulai” = `started_at` dalam periode. Kedua angka bisa berbeda.

## Koreksi schema sebelum migrasi pertama

Pastikan `jobs.completed_at TIMESTAMPTZ NULL` pada migrasi dispatch untuk metrik completion; `jobs.updated_at`, `job_stops.updated_at`, `dispatch_assignments.updated_at` untuk optimistic updates; `report_schedules.updated_at`; `report_runs.created_at`; `report_deliveries.created_at`; `stop_events.created_at`. `gps_points.received_at DEFAULT now()` ditentukan oleh server, jangan percaya nilai client. `report_schedules.period_policy` CHECK hanya `previous_calendar_day` pada MVP. Seluruh dokumen merujuk definisi ini; bila implementasi mengubahnya, revisi PRD/API/PDF.

## Tabel pendukung idempotensi dan persetujuan penerima

| Tabel/kolom | Tipe dan nullability | Aturan |
| --- | --- | --- |
| `idempotency_records.id` | UUID PK | Satu pemrosesan HTTP per key. |
| `idempotency_records.organization_id` | UUID NOT NULL FK org | Scoped org; global login tidak memakai tabel ini. |
| `idempotency_records.membership_id` | UUID NOT NULL FK gabungan org | Actor pemilik key. |
| `idempotency_records.method`, `path`, `idempotency_key`, `request_hash` | TEXT NOT NULL | UQ `(organization_id,membership_id,method,path,idempotency_key)`; hash body terkanonisasi. |
| `idempotency_records.response_status`, `response_body` | INT/JSONB NULL | NULL saat processing; simpan response setelah commit. Jangan menyimpan token/secret. |
| `idempotency_records.created_at`, `expires_at` | TIMESTAMPTZ NOT NULL | Cleanup hanya setelah TTL yang didokumentasikan. |
| `report_recipients.opted_out_at` | TIMESTAMPTZ NULL | Aktif jika opted_in_at ada, opted_out_at null, membership aktif, phone tersedia. |
| `report_recipients.phone_e164_consented` | TEXT NOT NULL | Nomor yang disetujui; jika users.phone_e164 berubah, minta persetujuan ulang sebelum pengiriman. |

`idempotency_records` menangani replay HTTP dengan key sementara; `gps_points.sample_id` dan `stop_events.client_event_id` menangani dedupe domain permanen. Tulisan response bisa gagal setelah transaksi bisnis commit: service harus dapat membangun response dari entity yang diciptakan dan memperbaiki record secara idempotent. Alternatif implementasi boleh memakai transactionally coupled mapping ke resource ID, tetapi jangan menghapus jaminan replay. Perubahan consent di atas harus tercermin pada form dan test.

`report_recipients.consent_source TEXT NOT NULL` menyimpan asal persetujuan singkat (mis. `admin_recorded` atau `self_service`) dan audit aksi admin menyimpan bukti/provenance di sistem audit saat fitur produksi. Demo memakai penerima fiktif dan mock provider.
