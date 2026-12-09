# Rencana Migrasi Database — urutan dan constraint fisik

Dokumen ini memberi urutan implementasi PostgreSQL + PostGIS. SQL di bawah representatif, bukan dump seluruh schema. Semua tabel/kolom lain wajib mengikuti `DATABASE-DICTIONARY.md`; semua FK tenant mengikuti pola composite yang dijelaskan di sini. Jalankan migrasi pada database kosong dan database yang sudah terisi di lingkungan staging sebelum rilis.

## 1. Urutan migrasi

| Migrasi | Isi | Uji setelah migrasi |
| --- | --- | --- |
| 0001_extensions | `pgcrypto`, `citext`, `postgis`; cek izin ekstensi environment. | `SELECT postgis_version()`. |
| 0002_identity | organizations, users, roles, memberships; seed 4 role. | UQ email dan `(organization_id,user_id)`. |
| 0003_master | vehicles, customers; FK org; code per org. | Cross-tenant customer/vehicle ditolak. |
| 0014_vehicle_profile_photos | Profil kendaraan nullable, `vehicle_photos`/`vehicle_events`, FK tenant dan indeks satu foto utama. | Armada lama tetap terbaca. Rollback memerlukan backup foto/audit sebelum drop tabel atau kolom. |
| 0015_vehicle_code_normalized_unique | Indeks unik `(organization_id, upper(code))` untuk kode lama bercampur huruf kecil/besar. | Preflight `GROUP BY organization_id, upper(code) HAVING count(*) > 1` wajib kosong; konflik lama harus diputuskan sebelum migrasi. Rollback: drop indeks ini. |
| 0016_vehicle_code_canonical_unique | Indeks final `(organization_id, upper(btrim(code)))` menangani kode lama dengan spasi tepi; mengganti indeks 0015. | Preflight `GROUP BY organization_id, upper(btrim(code)) HAVING count(*) > 1` wajib kosong. Rollback: buat lagi indeks 0015 sebelum drop indeks 0016. |
| 0017_vehicle_pool_position | Tambahkan `vehicles.pool_position geography(Point,4326)` nullable dan CHECK titik membutuhkan label `pool_location`. | Data lama tanpa titik tetap valid; insert titik tanpa label ditolak DB; query `ST_X`/`ST_Y` mengembalikan bujur/lintang. Rollback: drop constraint dan kolom setelah backup titik pool. |
| 0018_report_run_lease | Tambahkan `report_runs.processing_token` dan `processing_lease_until` nullable berpasangan serta indeks recovery. | Run lama tetap valid; satu worker mengklaim lease secara atomik, lease kedaluwarsa dapat diambil worker pengganti. Rollback hanya setelah worker lama dijalankan kembali. |
| 0004_dispatch | jobs, stops, assignments, trips; status/CHECK/partial unique. | Dua assignment aktif dan dua trip open ditolak. |
| 0005_telemetry | gps_points, stop_events, proof_files; GIS/idempotensi. | Duplikat sample/event ID ditolak. |
| 0006_operations | geofences/events, incidents/events, inspections/items, maintenance plans/work orders. | Exclusive incident subject dan vehicle/plan cocok. |
| 0007_reporting | schedules/days/recipients/runs/deliveries/attempts. | Run dan delivery unik; org penerima cocok. |
| 0008_indexes | Indeks baca yang didukung query nyata. | `EXPLAIN` untuk jobs queue dan GPS replay. |
| 0009_incident_type_detail | Kolom `incidents.type_detail` untuk label tipe kendala input manual + CHECK panjang 3–120 dan kewajiban saat `type=manual` (`NOT VALID` agar data lama aman). | Insert `manual` tanpa detail ditolak DB; tipe preset dengan detail ditolak kontrak/API. |
| 0010_job_stops_items_description | `job_stops.items_description` 1–500 karakter. | Stop tanpa muatan tetap NULL; deskripsi tampil ke driver. |
| 0011_proof_upload_and_assignment_audit | `dispatch_assignments.cancel_reason`; tabel `assignment_events`; tabel `proof_uploads` + `proof_files.proof_upload_id` unik dan FK gabungan tenant. | Completion dropoff tanpa upload verified ditolak; upload/checksum salah tidak membuat `proof_files`; reassign menolak assignment aktif; audit transisi tercatat. |
| 0012_incident_media_uploads | Intent dan lampiran media insiden privat. | Validasi tipe, ukuran, checksum dan scope organisasi. |
| 0013_customer_locations | `customers.address` dan `customers.location geography(Point,4326)` opsional, dengan CHECK alamat bila lokasi ada. | Koordinat longitude lalu latitude; pelanggan tanpa lokasi lama tetap valid. |

## 2. DDL pola identity dan tenant

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email citext NOT NULL UNIQUE,
  phone_e164 text UNIQUE,
  password_hash text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code IN ('admin','operator','driver','viewer')),
  name text NOT NULL
);
CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,user_id),
  UNIQUE (organization_id,id)
);
```

Pada setiap tenant table dengan `id`, tambahkan `UNIQUE(organization_id,id)` untuk target FK gabungan. Untuk relasi customer nullable gunakan `FOREIGN KEY(organization_id,customer_id) REFERENCES customers(organization_id,id)`; jika customer_id null, hubungan internal job tetap org yang benar. Pada `report_schedule_days` tanpa `organization_id`, schedule_id mengidentifikasi satu schedule global melalui UUID, tetapi jika row mempunyai org, selalu FK gabungan. Semua akses API tetap memfilter org meski FK benar.

## 3. DDL penjaga concurrency

```sql
CREATE UNIQUE INDEX one_active_assignment_per_job
  ON dispatch_assignments (organization_id, job_id)
  WHERE status IN ('assigned','accepted','in_progress');
CREATE UNIQUE INDEX one_open_trip_per_driver
  ON trips (organization_id,driver_membership_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX one_open_trip_per_vehicle
  ON trips (organization_id,vehicle_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX stop_completed_once
  ON stop_events (organization_id,stop_id) WHERE event_type = 'completed';
ALTER TABLE trips ADD CONSTRAINT trip_end_pair CHECK (
  (ended_at IS NULL AND end_reason IS NULL) OR
  (ended_at IS NOT NULL AND end_reason IN ('completed','aborted') AND ended_at > started_at)
);
ALTER TABLE incidents ADD CONSTRAINT incident_one_subject
  CHECK (num_nonnulls(job_id,vehicle_id) = 1);
ALTER TABLE gps_points ADD CONSTRAINT gps_accuracy_nonnegative CHECK (accuracy_m >= 0);
```

`stop_completed_once` berarti sebuah stop yang telah completed tidak dapat completed lagi. Failed event boleh beberapa kali. Pastikan event final disimpan sesudah proof upload berhasil diverifikasi; bila upload object berhasil tetapi transaksi DB gagal, hapus orphan object secara asynchronous. Sebaliknya jangan commit proof metadata tanpa objek yang valid.

## 4. FK yang menangkap hubungan tidak langsung

```sql
ALTER TABLE dispatch_assignments ADD CONSTRAINT assignment_snapshot_uq
  UNIQUE (organization_id,id,vehicle_id,driver_membership_id);
ALTER TABLE trips ADD CONSTRAINT trip_assignment_snapshot_fk
  FOREIGN KEY (organization_id,assignment_id,vehicle_id,driver_membership_id)
  REFERENCES dispatch_assignments(organization_id,id,vehicle_id,driver_membership_id);
ALTER TABLE maintenance_plans ADD CONSTRAINT plan_vehicle_uq
  UNIQUE (organization_id,id,vehicle_id);
ALTER TABLE maintenance_work_orders ADD CONSTRAINT work_order_plan_vehicle_fk
  FOREIGN KEY (organization_id,plan_id,vehicle_id)
  REFERENCES maintenance_plans(organization_id,id,vehicle_id);
```

`report_recipients` memakai FK `(organization_id,schedule_id)` ke schedules dan `(organization_id,recipient_membership_id)` ke memberships. `report_deliveries` memakai FK `(organization_id,run_id)` dan `(organization_id,recipient_membership_id)`. `geofence_events` memakai FK gabungan pada geofence dan GPS point. `stop_events` ke stop dan actor membership juga gabungan. Trigger/service memastikan `stop_events.actor_membership_id` adalah driver assignment yang sedang aktif; FK tidak bisa memeriksa role atau state parent.

## 5. Migrasi data dan rollback

Migrasi `0022_sync_dropoff_cargo.sql` menyamakan `job_stops.items_description` pada dropoff lama dengan pickup terdekat sebelumnya (per organisasi/job/urutan). Jalankan sekali sebelum API versi yang menurunkan muatan dropoff menerima trafik. Migrasi tidak menghapus stop/event historis; perubahan nilai deskripsi historis perlu dicatat pada catatan rilis.

Sebelum menambah `NOT NULL` pada tabel berisi data: tambah nullable → backfill bertahap → audit null → tambah constraint; pada trafik besar gunakan `NOT VALID`/`VALIDATE CONSTRAINT` bila sesuai. Perubahan status cek kompatibilitas worker dan web, deploy kode yang menerima kedua bentuk lebih dulu. Rollback schema yang menghapus data tidak otomatis aman: siapkan backup dan prosedur restore, jangan menghapus kolom historis saat rollback aplikasi. Seed role idempotent (`ON CONFLICT(code) DO UPDATE` yang hanya mengubah label) dan demo seed hanya di environment demo.

## 6. Tambahan pada migrasi identity/reporting

Pada `0002_identity` atau migrasi terpisah setelahnya, buat `idempotency_records` dengan FK gabungan ke membership dan UQ key sesuai kamus data; indeks `expires_at` untuk cleanup. Pada `0007_reporting` tambahkan `report_recipients.opted_out_at` dan `phone_e164_consented`; CHECK nomor consent tidak kosong. Pastikan fungsi pengiriman mengunci baris penerima dan memeriksa `users.phone_e164 = phone_e164_consented`, membership aktif, dan `opted_out_at IS NULL` tepat sebelum panggilan provider. Uji pergantian nomor dan opt-out setelah report_run dibuat.

Tambahkan `report_recipients.consent_source TEXT NOT NULL` pada `0007_reporting`, dengan nilai seed demo `demo_mock`; jangan backfill persetujuan untuk penerima nyata tanpa bukti.
