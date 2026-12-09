# ERD logis — FleetOps

Sumber nama dan tipe kolom terperinci: `DATABASE-DICTIONARY.md`. Diagram dipecah per domain agar terbaca. Semua tabel operasional diisolasi oleh `organization_id`; FK gabungan dibahas pada `NORMALIZATION-CONSTRAINTS.md`. `||--o{` = satu ke banyak opsional; `||--o|` = satu ke nol/tepat satu.

## Identitas dan aset

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ MEMBERSHIPS : memiliki
    USERS ||--o{ MEMBERSHIPS : bergabung
    ROLES ||--o{ MEMBERSHIPS : memberi_role
    ORGANIZATIONS ||--o{ VEHICLES : memiliki
    VEHICLES ||--o{ VEHICLE_PHOTOS : memiliki
    VEHICLES ||--o{ VEHICLE_EVENTS : diaudit
    MEMBERSHIPS ||--o{ VEHICLE_PHOTOS : mengunggah
    MEMBERSHIPS ||--o{ VEHICLE_EVENTS : bertindak
    ORGANIZATIONS ||--o{ CUSTOMERS : melayani
```

## Eksekusi tugas

`VEHICLES.pool_location` adalah label pool opsional dan `VEHICLES.pool_position` adalah titik geografis opsional pada row yang sama. Keduanya adalah data master statis; assignment membaca titik melalui kendaraan dalam organisasi yang sama dan tidak membuat salinan koordinat baru. `pool_position` yang terisi memerlukan label.

```mermaid
erDiagram
    CUSTOMERS ||--o{ JOBS : memesan
    JOBS ||--o{ JOB_STOPS : terdiri_dari
    JOBS ||--o{ DISPATCH_ASSIGNMENTS : riwayat_assignment
    MEMBERSHIPS ||--o{ DISPATCH_ASSIGNMENTS : menjalankan
    VEHICLES ||--o{ DISPATCH_ASSIGNMENTS : digunakan
    DISPATCH_ASSIGNMENTS ||--o| TRIPS : memiliki_trip
    TRIPS ||--o{ GPS_POINTS : merekam
    JOB_STOPS ||--o{ STOP_EVENTS : memiliki_event
    STOP_EVENTS ||--o{ PROOF_FILES : dilampiri
```

`JOBS.customer_id` dapat kosong untuk tugas internal. Rute pickup/dropoff memiliki minimal dua stop (pickup pertama dan sekurangnya satu dropoff) pada saat `scheduled`; DB FK saja tidak menjamin urutan dan minimal child, jadi transisi status diperiksa dalam transaksi. Setiap assignment memiliki nol atau satu trip. `stop_events` boleh beberapa kali (gagal kemudian dicoba kembali).

Untuk rute pickup/dropoff yang dibuat operator, stop pertama harus pickup dan harus ada minimal satu dropoff. Lokasi `CUSTOMERS` opsional; saat operator memilih pelanggan yang memiliki lokasi, UI menyalinnya ke stop pickup pertama sebagai snapshot. Perubahan lokasi pelanggan berikutnya tidak mengubah stop historis.

## Pemantauan dan perawatan

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ GEOFENCES : memiliki
    GEOFENCES ||--o{ GEOFENCE_EVENTS : memicu
    GPS_POINTS ||--o{ GEOFENCE_EVENTS : sumber
    ORGANIZATIONS ||--o{ INCIDENTS : mengelola
    INCIDENTS ||--o{ INCIDENT_EVENTS : riwayat
    VEHICLES ||--o{ INSPECTIONS : diperiksa
    INSPECTIONS ||--o{ INSPECTION_ITEMS : memuat
    VEHICLES ||--o{ MAINTENANCE_PLANS : dijadwalkan
    MAINTENANCE_PLANS ||--o{ MAINTENANCE_WORK_ORDERS : menghasilkan
```

`INCIDENTS` merujuk tepat satu dari `job_id` atau `vehicle_id`. Kolom opsional `type_detail` menyimpan label tipe kendala yang diinput manual dan wajib terisi bila `type = manual`. `MAINTENANCE_WORK_ORDERS.plan_id` opsional sehingga work order ad hoc tetap mungkin; `vehicle_id` wajib dan harus cocok dengan kendaraan pada plan bila plan terisi.

## Laporan

Ekstensi: `organizations (1) -> (0..5) ai_provider_credentials`; PK `(organization_id,provider)` dan partial unique `is_active` membatasi satu provider aktif. `organizations (1) -> (0..n) ai_provider_events` menyimpan audit tanpa key. `report_deliveries (1) -> (0..n) report_delivery_events` dengan FK gabungan `(organization_id,delivery_id)`; event acknowledgement append-only ditulis pada transaksi yang sama dengan current status delivery.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ REPORT_SCHEDULES : memiliki
    ORGANIZATIONS ||--o{ AI_PROVIDER_CREDENTIALS : mengonfigurasi
    ORGANIZATIONS ||--o{ AI_PROVIDER_EVENTS : audit_konfigurasi
    REPORT_SCHEDULES ||--o{ REPORT_SCHEDULE_DAYS : memilih_hari
    REPORT_SCHEDULES ||--o{ REPORT_RECIPIENTS : memilih_penerima
    MEMBERSHIPS ||--o{ REPORT_RECIPIENTS : menerima
    REPORT_SCHEDULES ||--o{ REPORT_RUNS : mengeksekusi
    REPORT_RUNS ||--o{ REPORT_DELIVERIES : mengirim
    REPORT_DELIVERIES ||--o{ REPORT_DELIVERY_ATTEMPTS : percobaan
    REPORT_DELIVERIES ||--o{ REPORT_DELIVERY_EVENTS : acknowledgement
```

Kunci unik `report_runs(schedule_id,scheduled_for)` menjadikan satu eksekusi logis; `report_deliveries(run_id,recipient_membership_id)` mencegah duplikasi catatan penerima. Integrasi WA eksternal tetap memerlukan rekonsiliasi saat respons API tidak pasti.

`REPORT_RUNS.processing_token` dan `processing_lease_until` adalah lease sementara untuk satu pemroses BullMQ. Snapshot/PDF tetap pada run yang sama bila worker mengulang setelah crash; lease bukan status bisnis atau relasi baru.

## Keputusan relasi penting

- `trips` menyimpan snapshot `vehicle_id` dan `driver_membership_id`, tetapi FK gabungan ke assignment memaksa kesesuaian saat dibuat. Reassign menghasilkan assignment baru.
- `job_stops.address_snapshot` adalah fakta historis order; perubahan alamat customer tidak mengubah order lampau. `job_stops.items_description` diisi operator pada pickup; nilai dropoff adalah salinan pickup terdekat sebelumnya dalam urutan stop. API menyinkronkan salinan dalam transaksi saat rute berubah, sehingga semua pembaca memakai nilai yang sama.
- `gps_points` adalah log immutable; posisi terakhir dihitung dari titik paling baru yang diterima, bukan kolom sumber pada `vehicles`.
- `report_deliveries.phone_e164_snapshot` menyimpan tujuan pengiriman saat itu, terpisah dari nomor pengguna terkini.

## Peta kunci dan kardinalitas yang wajib diimplementasikan

| Parent → child | FK pada child | Kardinalitas | Aturan putus hubungan |
| --- | --- | --- | --- |
| `organizations → memberships` | `(organization_id)` | 1:N | Suspend membership; jangan hapus histori. |
| `users → memberships` | `user_id` | 1:N antar org | Nonaktifkan user; pertahankan creator audit. |
| `roles → memberships` | `role_id` | 1:N | Role sistem seeded; jangan hapus role dipakai. |
| `customers → jobs` | `(organization_id, customer_id)` nullable | 1:N | Restrict deletion bila dipakai; master yang belum dipakai boleh dihapus. Perubahan lokasi master tidak mengubah snapshot stop. |
| `jobs → job_stops` | `(organization_id, job_id)` | 1:N; scheduled ≥2 | Pickup pertama dan minimal satu dropoff; CRUD stop hanya sebelum trip/event/upload, stop historis tidak dihapus. |
| `jobs → dispatch_assignments` | `(organization_id, job_id)` | 1:N historis; ≤1 aktif | Reassign menutup lama, buat baru satu transaksi. |
| `dispatch_assignments → trips` | `(organization_id, assignment_id, vehicle_id, driver_membership_id)` | 1:0..1 | Trip tidak boleh dipindah assignment. |
| `trips → gps_points` | `(organization_id, trip_id)` | 1:N | Hapus hanya lewat kebijakan retensi yang diaudit. |
| `job_stops → stop_events` | `(organization_id, stop_id)` | 1:N | Append only; update stop status atomik. |
| `stop_events → proof_files` | `(organization_id, stop_event_id)` | 1:N | File disimpan privat; metadata tetap untuk audit. |
| `report_schedules → report_runs` | `(organization_id, schedule_id)` | 1:N | Disable schedule, jangan hapus runs. |
| `report_runs → report_deliveries` | `(organization_id, run_id)` | 1:N | Satu per membership snapshot pada saat run. |
| `report_deliveries → report_delivery_attempts` | `(organization_id, delivery_id)` | 1:N | Append only; jangan overwrite error lama. |

## Invariant lintas entity

1. Driver yang dipilih assignment harus membership aktif, role `driver`, dalam organisasi yang sama. Kendaraan harus `available` saat assign; perubahan status kendaraan ketika trip berjalan harus menghasilkan insiden/penanganan eksplisit.
2. Stop event hanya diterima untuk stop milik job assignment pada trip driver tersebut. Karena `stop_events` menunjuk `stop_id` saja, service harus membaca dan mengunci job, assignment dan stop yang relevan; rancang query yang memeriksa semua org sebelum update. Untuk `arrived`, service membaca titik `gps_points` terbaru milik trip aktif dalam transaksi yang sama dan menyimpan posisi titik itu pada event setelah validasi waktu, akurasi, dan jarak.
3. Geofence event hanya boleh mengacu pada GPS dan geofence dalam org yang sama. Pasangan `geofence_id,gps_point_id,event_type` unik, tetapi dedupe state enter/exit juga bergantung pada state terakhir per `(trip,geofence)`.
4. `report_schedule_days` dan `report_recipients` menggunakan FK ke schedule; membership penerima memiliki org yang sama. `report_deliveries` selalu mereferensikan `run` dan membership dari org yang sama.
5. Saat assignment sudah punya trip, reassign job tidak boleh mengalihkan trip; trip lama diakhiri dengan `aborted` dan assignment ditutup sebelum assignment baru dibuat.
6. Status kini (`jobs`, `job_stops`, `incidents`, `deliveries`) adalah materialisasi untuk baca cepat. Event/attempt adalah jejak fakta; perubahan status dan event harus dalam satu transaksi untuk data internal.

## Catatan desain ERD

ERD konseptual di atas sengaja dipisah per domain. Bentuk fisik lengkap ditentukan oleh tabel pada `DATABASE-DICTIONARY.md`, DDL berurutan pada `MIGRATION-PLAN.md`, dan CHECK/index pada `NORMALIZATION-CONSTRAINTS.md`. Relasi `INCIDENTS` ke `JOBS` dan `VEHICLES` adalah eksklusif: salah satu FK diisi, bukan keduanya. Status laporan kepada provider bersifat eventual; menyimpan run sukses PDF tidak membuktikan pesan delivered.

Untuk menampilkan armada pada insiden yang menunjuk job, baca `dispatch_assignments` pada organisasi yang sama dengan `assigned_at` terakhir yang tidak melewati `incidents.created_at`; ini relasi baca historis, tidak menambah FK atau mengubah subjek XOR. Bila tidak ada assignment saat laporan, armada tampil kosong.

## Relasi pendukung HTTP

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ IDEMPOTENCY_RECORDS : memiliki
    MEMBERSHIPS ||--o{ IDEMPOTENCY_RECORDS : membuat
```

`idempotency_records` terpisah dari log bisnis dan memiliki TTL; tidak menggantikan unique constraint pada entity bisnis. `report_recipients` menampung nomor yang secara eksplisit disetujui dan waktu opt-out, sedangkan `report_deliveries` menyimpan snapshot nomor yang benar-benar dituju pada saat pengiriman.
