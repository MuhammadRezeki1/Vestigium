# Normalisasi, constraint dan indeks

## Target normalisasi

Model transaksi ditargetkan **3NF**: satu fakta per kolom, satu entity per tabel, atribut non-kunci bergantung pada kunci entity itu. Contoh: `users` menyimpan identitas, `memberships` relasi organisasi/role, `job_stops` tujuan terurut, `report_schedule_days` satu hari per baris, `report_recipients` satu penerima per baris. Tidak menyimpan daftar nomor telepon, stop, atau koordinat sebagai teks dipisahkan koma.

| Keputusan yang tampak duplikat | Alasan dan penjaga integritas |
| --- | --- |
| `job_stops.address_snapshot` | Snapshot alamat saat order disahkan. Customer berubah tidak mengubah histori. |
| `job_stops.items_description` pada dropoff | Salinan turunan dari pickup terdekat sebelumnya untuk pembacaan rute yang konsisten. API menghitung ulang dalam transaksi ketika pickup/rute berubah; kolom dropoff bukan input independen. |
| `trips.vehicle_id`, `driver_membership_id` di samping `assignment_id` | Snapshot identitas saat trip mulai + indeks satu trip terbuka. FK gabungan menjamin sama dengan assignment; assignment historis tidak diubah. |
| `jobs.status` dan `job_stops.status` serta `stop_events` | Status kini untuk query operasional; event append-only untuk jejak. Ubah status dan tambah event dalam satu transaksi. |
| `report_deliveries.phone_e164_snapshot` | Alamat kirim historis meskipun profil pengguna berganti. |
| `report_runs.summary_snapshot` dan PDF | Hasil tetap untuk reproduksi laporan; bukan sumber kebenaran transaksi baru. |

## FK gabungan untuk tenant

`vehicle_photos` dan `vehicle_events` memakai FK `(organization_id,vehicle_id)` ke `vehicles` serta `(organization_id,actor_membership_id)` ke `memberships`. Indeks parsial unik pada `vehicle_photos(organization_id,vehicle_id) WHERE is_primary` menjaga satu foto utama; batas 6 foto dan kuota byte ditegakkan dalam transaksi dengan kunci row organisasi/vehicle. `vehicles_org_code_canonical_uq` menjaga keunikan kode tanpa membedakan huruf besar/kecil atau spasi tepi, termasuk data lama; migrasi memerlukan preflight duplikat `upper(btrim(code))` per organisasi.

`vehicles.pool_position geography(Point,4326)` menyimpan satu titik pool statis, sementara `pool_location` menyimpan labelnya. CHECK menolak titik tanpa label. API memvalidasi pasangan koordinat dan rentangnya, menyusun PostGIS dengan `ST_MakePoint(longitude, latitude)`, lalu mengembalikan koordinat dari `ST_X`/`ST_Y`. Tidak ada koordinat ganda di job/assignment; pembacaan mengikuti FK tenant kendaraan.

Pada tiap tabel tenant utama tambahkan `UNIQUE (organization_id, id)` selain PK UUID. Contoh nyata:

```sql
ALTER TABLE vehicles ADD CONSTRAINT vehicles_org_id_uq UNIQUE (organization_id, id);
ALTER TABLE dispatch_assignments ADD CONSTRAINT assignment_vehicle_org_fk
  FOREIGN KEY (organization_id, vehicle_id)
  REFERENCES vehicles (organization_id, id);
```

Pola sama untuk job → customer/member, stop → job, assignment → job/driver/vehicle, trip → assignment, GPS → trip, report_run → schedule, delivery → run/member. Pada `trips`, assignment memiliki `UNIQUE(organization_id,id,vehicle_id,driver_membership_id)`; FK gabungan `(organization_id,assignment_id,vehicle_id,driver_membership_id)` menjamin snapshot benar. `maintenance_work_orders` mempunyai FK gabungan ke `(organization_id, plan_id, vehicle_id)` pada plan bila `plan_id` ada. Nullable FK tidak dieksekusi bila bagian referensi NULL; `vehicle_id` tetap wajib.

## Keunikan dan CHECK

```sql
CREATE UNIQUE INDEX one_active_assignment_per_job
  ON dispatch_assignments (organization_id, job_id)
  WHERE status IN ('assigned','accepted','in_progress');

CREATE UNIQUE INDEX one_open_trip_per_vehicle
  ON trips (organization_id, vehicle_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX one_open_trip_per_driver
  ON trips (organization_id, driver_membership_id) WHERE ended_at IS NULL;

ALTER TABLE incidents ADD CONSTRAINT incident_exactly_one_subject
  CHECK (num_nonnulls(job_id, vehicle_id) = 1);
```

Aturan lain: `UNIQUE (trip_id,sample_id)`, `UNIQUE(stop_id,client_event_id)`, `UNIQUE(job_id,sequence_no)`, `UNIQUE(schedule_id,scheduled_for)`, `UNIQUE(run_id,recipient_membership_id)`, `CHECK accuracy_m >= 0`, `CHECK size_bytes > 0`, `CHECK iso_weekday BETWEEN 1 AND 7`, `CHECK (ended_at IS NULL OR ended_at > started_at)`, `CHECK (window_start_at IS NULL OR window_end_at IS NULL OR window_end_at > window_start_at)`. Untuk trip `ended_at IS NULL` berarti aktif; saat selesai wajib `end_reason` terisi dalam transaksi. Semua ID hasil upload dan event client harus idempotent.

Tambahkan partial unique index `stop_events(stop_id) WHERE event_type='completed'` agar completion final tunggal. `report_delivery_attempts` memiliki `UNIQUE(delivery_id,attempt_no)` dan `UNIQUE(wa_message_id)` saat ID provider ada; webhook dapat dipetakan ke attempt lama tanpa menimpa riwayat. `report_recipients.organization_id` menggunakan dua FK gabungan: ke schedule dan ke membership organisasi yang sama.

`CHECK` PostgreSQL tidak cocok untuk mengakses tabel lain. Karena itu “membership adalah driver aktif”, “assignment diterima sebelum trip”, dan “stop belongs to job assigned” dicek dalam transaksi API, dengan lock baris terkait; trigger dapat dipakai bila ada penulis DB lain. Partial unique index dan FK tidak menggantikan otorisasi user. Rujukan: https://www.postgresql.org/docs/current/ddl-constraints.html .

## Indeks permulaan

```sql
CREATE INDEX gps_trip_time_idx ON gps_points (trip_id, captured_at DESC);
CREATE INDEX gps_position_gist ON gps_points USING GIST (position);
CREATE INDEX stop_location_gist ON job_stops USING GIST (location);
CREATE INDEX geofence_area_gist ON geofences USING GIST (area);
CREATE INDEX jobs_org_date_status_idx ON jobs (organization_id, planned_date, status);
CREATE INDEX incident_queue_idx ON incidents (organization_id, status, severity);
CREATE INDEX report_runs_due_idx ON report_runs (schedule_id, scheduled_for);
```

Indeks FK sisi child yang sering join perlu dibuat eksplisit; PostgreSQL tidak otomatis membuat indeks pada sisi FK tersebut. Index geospatial dibuat hanya untuk pola query yang benar-benar memakai operator spasial; ukur `EXPLAIN ANALYZE` sebelum menambah indeks lain. Lihat https://postgis.net/documentation/faq/spatial-indexes/ .

## Migrasi dan perubahan

Setiap migrasi punya up/down atau rollback yang didokumentasikan; constraint dinamai; seed demo terpisah dari migrasi; jangan edit migrasi yang sudah diterapkan. Jika tabel GPS membesar, ukur retensi, query, dan partisi berdasarkan waktu kemudian; desain PK partisi harus dibahas ulang sebelum migrasi.

## Pembuktian bentuk normal per kelompok

| Kelompok | 1NF | 2NF | 3NF / alasan snapshot |
| --- | --- | --- | --- |
| Schedule | Hari dan penerima adalah baris terpisah, bukan array CSV. | PK `(schedule_id,iso_weekday)` menentukan satu hari; PK `(schedule_id,recipient_membership_id)` menentukan satu penerima. | Timezone/jam ada di parent; `opted_in_at` bergantung pada pasangan penerima. |
| Stop dan event | Satu lokasi/tahap per stop, satu tindakan per event. | `sequence_no` bergantung pada stop/job; bukti ada di tabel tersendiri. | Alamat adalah snapshot yang sengaja disalin demi histori, bukan denormalisasi tak terkendali. |
| Delivery | Satu penerima per baris, satu attempt per panggilan provider. | `attempt_no` unik per delivery; error dan provider ID terikat attempt. | `phone_e164_snapshot` adalah fakta tujuan historis; profile kini tetap di users. |
| Identitas | Role tidak disimpan di user global. | Membership menghubungkan org, user dan role. | Status membership adalah status akses per organisasi; user.is_active global. |

## Aturan transaksi untuk mencegah race

- Saat `POST assignments`, kunci `jobs` row (`SELECT ... FOR UPDATE`) lalu validasi status, membership dan kendaraan; insert assignment; partial unique index tetap menjadi penjaga terakhir. Terjemahkan `23505` menjadi 409.
- Saat `start-trip`, kunci assignment dan kendaraan; pastikan assignment accepted dan belum punya trip, tulis status assignment/job dan trip dalam transaksi. Jika indeks satu trip open gagal, rollback semuanya.
- Saat event stop, kunci stop/job/assignment; periksa urutan yang disyaratkan produk dan client_event_id; tulis event, status stop dan bila final, job completed + completed_at dalam transaksi. Replayed event mengembalikan hasil lama, bukan side effect baru.
- Saat claim report run, lakukan `INSERT ... ON CONFLICT (schedule_id,scheduled_for) DO NOTHING RETURNING id`. Enqueue hanya `runId`; sweeper DB mengantre ulang run `queued` atau `generating` yang lease-nya kedaluwarsa. Pemroses mengambil lease dengan satu `UPDATE ... WHERE processing_token IS NULL OR processing_lease_until < now() RETURNING`; heartbeat memperpanjangnya dan semua penyelesaian memeriksa token. Redis `jobId` hanya dedupe tambahan, bukan pengganti constraint/lease DB.
- Provider WA tidak berada dalam transaksi DB. Buat attempt `started` sebelum panggilan; respons pasti sukses menandai submitted, respons pasti gagal menandai failed, timeout menjadikan uncertain dan memerlukan rekonsiliasi.

## Kebijakan delete dan retensi

Pakailah `RESTRICT` pada FK historis dan `is_active`/status archive untuk master data; jangan `CASCADE` dari organization ke GPS atau delivery. Retensi GPS, proof, PDF dan audit harus ditentukan organisasi/peraturan yang berlaku sebelum produksi. Untuk demo, pakai data fiktif dan command reset terpisah yang hanya bisa berjalan pada environment demo.
