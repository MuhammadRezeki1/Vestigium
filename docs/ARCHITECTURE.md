# Arsitektur sistem

```mermaid
flowchart TD
    W["Next.js PWA<br/>Operator dan Pengemudi"] -->|"HTTPS /api"| A["NestJS API"]
    W <-->|"WebSocket /ws"| A
    A --> D["PostgreSQL + PostGIS"]
    A --> O["Object storage privat"]
    K["NestJS Worker<br/>jadwal dan antrean"] --> D
    K --> R["Redis / BullMQ"]
    K --> O
    K --> M["WhatsApp Cloud API"]
```

## Batas tanggung jawab

- **Web (`apps/web`)**: UI, installable PWA, `watchPosition` saat halaman pelacak aktif, buffer IndexedDB, peta dan form. Tidak menghitung status otorisasi final atau mengirim WA langsung.
- **API (`apps/api`)**: validasi sesi, RBAC + pemeriksaan kepemilikan, transaksi state, query PostGIS, penerimaan sampel GPS, WebSocket terautentikasi, URL upload/download terbatas.
- **Worker (`apps/worker`)**: satu scheduler pemilik tugas (atau lock saat multi-replika), klaim due schedules, render PDF, pengiriman WA, retry, pencatatan hasil. Tidak menjadwalkan cron dari browser.
- **Database**: sumber data relasional; `report_runs` mencatat satu eksekusi; partial unique index menahan balapan.
- **Redis**: sesi/rate limit/tiket WebSocket memakai key sementara ber-TTL; BullMQ memakai prefix `fleetops:queue` pada Redis privat. Pesan antrean dapat diproses ulang; ketepatan bisnis dijaga oleh constraint DB, lease, dan idempotency.
- **Object storage**: foto bukti dan PDF. Metadata di DB; berkas privat.

## Alur transaksi GPS

1. PWA membuat `sample_id`, `captured_at`, titik, akurasi; simpan lokal sampai API mengakui.
2. API autentikasi membership `driver`; cocokkan trip → assignment → driver/vehicle dan organisasi; validasi koordinat, akurasi, waktu.
3. `INSERT ... ON CONFLICT (trip_id,sample_id) DO NOTHING`; commit; terbitkan event WebSocket setelah commit.
4. Dashboard menampilkan posisi terakhir dan `received_at`. Jika tidak ada titik baru melewati threshold, status **stale**, bukan posisi live.

## Alur transaksi laporan

Worker mengecek jadwal setiap menit memakai jam UTC dan menghitung jatuh tempo dalam zona IANA. DB `UNIQUE(schedule_id,scheduled_for)` menetapkan klaim. Agregasi periode `[start,end)` dibuat sekali, PDF disimpan privat, lalu tiap penerima memiliki baris delivery unik. Worker mengirim template media PDF; callback status memperbarui delivery. Bila proses terhenti, worker dapat lanjut dari status tersimpan. Lihat `REPORT-WA-PDF.md` untuk keterbatasan exactly-once pada API eksternal.

## Batas deploy

Satu origin publik mengarahkan `/` ke Next.js, `/api` ke NestJS, dan `/ws` ke gateway. Worker tidak terekspos ke internet; hanya endpoint webhook Meta pada API yang publik dan diverifikasi. Gunakan HTTPS untuk geolocation dan cookie.

## Keputusan deployment dan kepemilikan data

`apps/web` melayani operator dan driver dari satu origin PWA; API NestJS tetap sumber kebenaran state, Postgres sumber kebenaran transaksi, Redis untuk queue/session/cache sementara, object storage privat untuk proof/PDF, dan worker untuk laporan/jadwal. WebSocket hanya notifikasi cepat; browser melakukan refetch API setelah reconnect. Provider WA eksternal hanya menerima data minimum. Jangan menaruh kredensial API/WA di Next.js client bundle.

```mermaid
flowchart TD
    W["Web/PWA"] --> A["NestJS API"]
    A --> P["PostgreSQL + PostGIS"]
    A --> R["Redis / Queue"]
    R --> K["NestJS Worker"]
    K --> P
    K --> O["Storage privat"]
    K --> M["WhatsApp Cloud API"]
```

Alur GPS: PWA foreground → API validasi auth/ownership dan sampel → DB GPS → publish event setelah commit → dashboard WebSocket/refetch. Alur laporan: scheduler worker → claim run DB → queue → snapshot DB → PDF storage → provider adapter → webhook API → status attempt/delivery DB. Jika Redis hilang, run yang sudah diclaim/queued harus ditemukan kembali oleh sweeper DB; jika WebSocket hilang, polling snapshot tetap benar.

## Boundary transaksi

- Transaksi DB berlaku untuk satu perubahan state dan event auditnya. Jangan menahan transaksi saat mengunggah objek atau memanggil Meta.
- Setiap worker job punya `runId`/`deliveryId` sebagai kunci dedupe dan retry. Redis queue at-least-once; DB constraint/lease memberi idempotensi internal.
- Read model peta menggunakan query latest point per active trip (index trip/time), bukan menulis posisi ke vehicles sebagai sumber kebenaran. Cache boleh dipakai dengan TTL yang jelas.
- Multi-tenant: setiap route, query, object key dan event room discope organisasi; DB composite FK menghindari referensi silang. Admin org bukan superuser seluruh DB.

## Pilihan skala awal dan batasnya

Satu instance API dan satu worker cukup untuk demo; scheduler dengan claim DB tetap aman bila diskalakan ke banyak replika. Partisi GPS belum perlu sebelum ukuran data dan retention diketahui; uji indeks dan query nyata dulu. Ketersediaan WebSocket, storage dan provider harus ditampilkan berbeda dari ketersediaan DB. Observability memakai structured logs dengan `requestId`, `organizationId` yang tidak sensitif, `runId` dan metrics queue; jangan log koordinat/nomor lengkap.
