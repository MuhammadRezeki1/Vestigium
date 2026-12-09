# Kontrak API v1

Prefix `/api/v1`; JSON camelCase di HTTP dipetakan ke snake_case DB. Waktu ISO 8601 UTC dengan offset `Z`, timezone IANA pada jadwal. Semua endpoint kecuali login/webhook butuh sesi cookie dan `organizationId` dari membership aktif pada konteks sesi. ID UUID. Mutasi browser wajib membawa header `X-CSRF-Token` yang nilainya sama dengan cookie `fleetops_csrf` (double-submit), dan server memeriksa Origin/Referer terhadap allowlist `APP_BASE_URL`/`CORS_ALLOWED_ORIGINS`. `POST` yang rentan retry memakai `Idempotency-Key` atau UUID client pada body. Login dibatasi rate limit per IP+email dan GPS per membership; respons `429` menyertakan `Retry-After`.

## Konvensi response

Sukses: `{ "data": ..., "meta": ... }`. Paginated: `meta.nextCursor`, `meta.limit`. Error: `{ "error": { "code": "CONFLICT", "message": "...", "requestId": "...", "details": {} } }`. Kode HTTP: 400 invalid, 401 belum login, 403 tak berhak, 404 tidak ada/di luar organisasi, 409 transisi/unik bertabrakan, 422 data bisnis tak valid, 429 pembatasan, 5xx server. Detail internal/token tak boleh di error.

## Auth dan master

| Method/path | Izin | Inti payload/hasil |
| --- | --- | --- |
| `POST /auth/login` | Publik | email/password; Set-Cookie session HttpOnly/Secure/SameSite, hasil profil & memberships. Jika user memiliki beberapa membership aktif dan belum mempunyai konteks sesi, server memilih prioritas role Admin, Operator, Driver, Viewer; dalam role yang sama memilih membership paling awal dibuat lalu ID sebagai penentu akhir. User dapat berpindah melalui endpoint switch. |
| `GET /auth/ws-ticket` | Login dengan cookie sesi | `{ticket}` acak sekali pakai, TTL 60 detik, `Cache-Control: no-store`. Browser memintanya melalui origin web sebelum menyambung langsung ke `/ws` pada origin API. Tiket ditukar atomik di Redis; izin room tetap dari membership sesi dan DB. |
| `POST /auth/logout` | Login | revoke session. |
| `GET /me` | Login | user, membership organisasi aktif, role. |
| `POST /auth/switch-organization` | Login | `organizationId` milik user; server merotasi session ID (cookie baru) dan CSRF token lama tidak berlaku. |
| `GET/POST /memberships` | Admin (POST); GET Admin/Operator/Viewer | POST membuat akun dan membership dalam satu transaksi. Payload `{name,email,password,phone?,roleCode}`; nama 2-120 karakter, email valid dan unik global, password 8-128 karakter, nomor opsional E.164, role admin/operator/driver/viewer. Email terdaftar menghasilkan 409 tanpa mengubah akun lama; payload tidak valid 400. |
| `PATCH /memberships/:id/phone` | Admin | `{phoneE164}` E.164; ID dan organisasi berasal dari membership sesi. Ubah nomor user dan opt-out izin laporan untuk nomor lama dalam satu transaksi. Akun dengan membership lintas organisasi ditolak 409. Respons `{id,phoneE164,consentRequiresRenewal}`. |
| `GET /vehicles?search=` | Admin/Operator/Viewer | Pencarian kode/plat di server, hanya organisasi sesi. Daftar memuat profil, `poolLocation`, `poolLatitude`, `poolLongitude`, dan `primaryPhotoUrl`; tanpa nomor rangka/mesin. Titik pool statis bukan posisi GPS. |
| `POST /vehicles` | Admin/Operator | JSON tanpa foto atau multipart (`photos` maksimal 6, `photoAngles` JSON array, `primaryPhotoIndex` opsional). Field: `code`, `plateNumber?`, `vehicleType?`, `brand?`, `model?`, `productionYear?`, `chassisNumber?`, `engineNumber?`, `capacityValue?` + `capacityUnit?`, `poolLocation?`, `poolLatitude?` + `poolLongitude?`, `initialOdometer?` + `odometerUnit?`, `operationalNotes?`, `registrationExpiresOn?`, `inspectionExpiresOn?`, `insuranceExpiresOn?`. Koordinat harus berpasangan, terbatas lintang -90..90/bujur -180..180 dan membutuhkan nama/alamat pool; 400 untuk pelanggaran. Field lain ditolak. Server normalisasi kode/plat, menetapkan `status=available`; konflik kode 409 `DUPLICATE_VEHICLE_CODE`. |
| `GET /vehicles/:id` | Admin/Operator/Viewer | Detail, titik pool statis, dan foto privat milik organisasi sesi; nomor rangka/mesin hanya Admin/Operator. |
| `POST /vehicles/:id/photos` | Admin/Operator | Multipart satu `photo`, `angle`, `makePrimary?`; 5 MB/file, 6 foto/armada, kuota organisasi 500 MB, rate 60 aksi/hari/membership. |
| `PATCH /vehicles/:id/photos/:photoId/primary` dan `DELETE /vehicles/:id/photos/:photoId` | Admin/Operator | Ubah foto utama atau hapus foto; audit dan filter tenant. |
| `GET /vehicles/:id/photos/:photoId/content` | Admin/Operator/Viewer | Byte WebP privat setelah otorisasi tenant; `nosniff`, `private, no-store`. |
| `GET/POST /customers` | Admin/Operator (POST), Viewer (GET) | Nama/contact, `address`, `latitude` dan `longitude` opsional sebagai pasangan; bila koordinat ada, alamat wajib. GET mengembalikan lokasi agar operator dapat membuat pickup dari pelanggan terpilih. |
| `GET /customers/geocode?address=` | Admin/Operator | Alamat 8–500 karakter dicari oleh backend melalui adapter Photon; hasil satu perkiraan `{latitude,longitude,label}`. Kegagalan provider `502`, tak ditemukan `404`, geocoder production/staging belum dikonfigurasi `503`; operator dapat memilih titik manual di peta. FE tidak memanggil geocoder langsung. Pencarian hanya ketika alamat selesai diisi, dengan cache dan pembatasan request server. |
| `GET/PATCH/DELETE /customers/:id` | Admin/Operator; Viewer GET | Baca/ubah/hapus pelanggan dalam organisasi sesi. PATCH pasangan koordinat bersama alamat, alamat yang berubah tanpa koordinat menghapus lokasi lama. DELETE pelanggan yang sudah direferensikan job menghasilkan `409 CUSTOMER_IN_USE`; ID tidak valid `400`, lintas organisasi `404`. |

## Asisten AI dan koneksi provider

Semua endpoint di bawah memakai sesi organisasi aktif; klien tidak dapat mengirim `organizationId` atau role. Key tidak pernah keluar dari server dalam respons. Provider yang didukung: `9router`, `openrouter`, `openai`, `anthropic`, `deepseek`. 9Router memakai endpoint kompatibel OpenAI dan base URL server `NINE_ROUTER_BASE_URL` (default `https://9router.com`), bukan URL bebas dari klien.

| Method/path | Izin | Kontrak |
| --- | --- | --- |
| `GET /ai/providers` | Admin | Daftar `{provider,model,isActive,updatedAt}` organisasi sesi, tanpa key. |
| `PUT /ai/providers/:provider` | Admin | `{apiKey?,model,isActive}`; key wajib saat pertama membuat koneksi, kosong berarti pertahankan key lama. Satu provider aktif; simpan secara transaksional. |
| `DELETE /ai/providers/:provider` | Admin | Hapus key organisasi sesi. |
| `POST /ai/providers/:provider/test` | Admin | Panggil provider dengan pesan uji kecil; hasil hanya status koneksi/model. Dibatasi 12 panggilan AI per jam per membership. |
| `POST /ai/ask` | Admin/Operator | `{question}` 3–1000 karakter; server menambahkan KPI agregat organisasi aktif. Hasil `{answer,provider,model,generatedAt}`. |
| `POST /ai/reports/:runId/analyze` | Admin/Operator | Ringkasan metrik dan kualitas data dari snapshot laporan organisasi sesi; ID organisasi lain `404`. PDF, nama, nomor, dan koordinat tidak dikirim ke provider. |

`POST /whatsapp/waha/webhook` menerima hanya webhook WAHA dengan HMAC SHA-512 pada raw body; `message.ack` mengubah status delivery berdasarkan message ID dan tidak menurunkan status yang lebih final.

Koneksi WAHA dikelola dari menu Koneksi AI & WhatsApp (`/integrations`) oleh Admin pada organisasi yang ID-nya cocok dengan `WAHA_MANAGER_ORG_ID` server. API key WAHA tidak pernah dikirim ke browser. Semua respons status/QR memakai `Cache-Control: private, no-store`; nomor pengirim hanya dikembalikan kepada Admin pemilik saat sesi `WORKING`.

| Method/path | Izin | Kontrak |
| --- | --- | --- |
| `GET /whatsapp/connection` | Admin organisasi pemilik koneksi | `{status,phoneE164}` dari sesi `WAHA_SESSION`; nomor hanya tersedia saat `WORKING`, selain itu `null`; `NOT_CREATED` bila belum ada. |
| `POST /whatsapp/connection/connect` | Admin organisasi pemilik koneksi | Membuat sesi bila belum ada, memulai jika `STOPPED`, restart jika `FAILED`, dan tidak mengubah sesi yang sudah `WORKING`/`STARTING`/menunggu QR. |
| `GET /whatsapp/connection/qr` | Admin organisasi pemilik koneksi | `{imageDataUrl}` PNG QR hanya saat `SCAN_QR_CODE`; selain itu `409`. QR diperbarui saat browser memuat status. |

## Tugas dan eksekusi

| Method/path | Izin | Inti payload/hasil |
| --- | --- | --- |
| `GET /jobs?search=&date=&dateFrom=&dateTo=&status=&assignmentStatus=&vehicleId=&progress=&sort=&cursor=&limit=` | Admin/Operator/Viewer; Driver hanya milik sendiri | daftar dengan status/stop count/assignment (`id`, `status`, `vehicleId`, `vehicleCode`, `vehiclePoolLocation`, `vehiclePoolLatitude`, `vehiclePoolLongitude`, `tripId`, `tripStartedAt`, `tripEndedAt`); filter selalu di server. Titik pool hanya milik kendaraan pada assignment yang boleh dibaca, bukan GPS. `assignmentStatus` menerima status assignment atau `unassigned`; `progress` = `all/none/partial/complete`; `sort` = `planned_desc/planned_asc/created_desc/created_asc` (default `planned_desc`). Nilai filter tidak dikenal ditolak `400 INVALID_FILTER`. Hasil `{data, meta:{limit,total,returned,hasMore,nextCursor,sort,filters}}`; `cursor` keyset memakai `(plannedDate, createdAt, id)` dengan tie-breaker `id`, `nextCursor` hanya untuk `sort` yang sama. |
| `POST /jobs` | Admin/Operator | `referenceNo`, `title`, `customerId?`, `plannedDate`, `stops:[{sequenceNo,stopType,address,longitude,latitude,windowStartAt?,windowEndAt?,itemsDescription?}]`; awal status draft. |
| `GET /jobs/:id` | Sesuai ownership | detail stop, assignment, status. |
| `PATCH /jobs/:id` | Admin/Operator saat draft/scheduled | edit dengan `version`/If-Match untuk konflik; penggantian seluruh stop hanya sebelum trip dan tanpa event/upload stop. |
| `POST /jobs/:id/stops` | Admin/Operator; draft/scheduled sebelum trip | Tambah stop nomor berikutnya; pickup tetap #1, minimal satu dropoff pada rute yang disimpan. Validasi DTO dan state DB dalam transaksi. |
| `PATCH/DELETE /jobs/:id/stops/:stopId` | Admin/Operator; draft/scheduled sebelum trip | Ubah tipe/alamat/lokasi/muatan pickup atau hapus stop pending. Muatan dropoff selalu dihitung dari pickup terdekat sebelumnya; nilai muatan dropoff pada request diabaikan. Hapus menomori ulang dan menyinkronkan muatan secara transaksional; rute harus tetap memiliki pickup #1, dropoff, minimal dua stop. Stop/job dengan event, upload bukti atau trip historis tidak diubah; ID di luar organisasi `404`, state/rute tak valid `422`. |
| `POST /jobs/:id/schedule` | Admin/Operator | validasi pickup pertama, minimal satu dropoff, tanggal dan waktu; draft → scheduled. |
| `POST /jobs/:id/assignments` | Admin/Operator | `{driverMembershipId,vehicleId}`; menolak `409 CONFLICT` bila masih ada assignment aktif. Assignment lama harus dibatalkan lewat aksi beralasan. |
| `POST /assignments/:id/cancel` | Admin/Operator | `{reason}` 3–500 karakter; hanya `assigned`/`accepted`; `in_progress` harus abort trip dulu. Menulis `cancel_reason` + `assignment_events`. |
| `POST /assignments/:id/accept` | Driver pemilik | assigned → accepted. |
| `POST /assignments/:id/reject` | Driver pemilik | `{reason}`; assigned → rejected. |
| `POST /assignments/:id/start-trip` | Driver pemilik | accepted → in_progress; buat trip, balas tripId. |
| `GET /trips/current` | Driver | Ringkasan `{activeTrip,endedTrip}` untuk membership sesi dan organisasi aktif; pemilihan trip terjadi di server dengan prioritas trip terbuka, bukan dengan memfilter halaman daftar job di FE. Jika tidak ada trip terbuka, `endedTrip` berisi trip yang berakhir dalam 15 menit terakhir untuk pesan konfirmasi. |
| `POST /trips/:id/end` | Driver pemilik/Operator beralasan | `{endReason}`; berakhir setelah aturan stop terpenuhi atau `aborted` dengan insiden. |
| `POST /trips/:id/gps-points` | Driver pemilik trip berjalan | `{samples:[{sampleId,latitude,longitude,accuracyM,capturedAt,speedMps?}]}` maksimal batch yang ditentukan config; hasil `accepted/duplicate/rejected` per sample. |
| `GET /trips/:id/track?from=&to=` | Admin/Operator/Viewer; Driver pemilik | GeoJSON dari titik valid, paginated/simplified sesuai skala. |
| `POST /stops/:id/events` | Driver assigned | `{clientEventId,eventType,occurredAt,note?,recipientName?,failureReason?,latitude?,longitude?,uploadId?}`; arrived/completed/failed. Untuk `arrived`, API mengabaikan koordinat request sebagai bukti lokasi dan memeriksa titik GPS terbaru yang diterima server untuk trip aktif: `captured_at` dan `received_at` maksimal 60 detik, toleransi jam perangkat 5 detik ke depan, akurasi ≤50 m, jarak PostGIS ke stop ≤100 m. Tanpa titik/posisi tak layak, balas 422 (`GPS_REQUIRED`, `GPS_STALE`, `GPS_INACCURATE`, `OUTSIDE_STOP_RADIUS`). |
| `POST /stop-events/:id/proof-files` | Driver pemilik/Operator | 2-langkah: minta signed upload, lalu konfirmasi metadata/checksum; file privat. |

Contoh GPS: `POST /trips/UUID/gps-points` dengan body `{"samples":[{"sampleId":"UUID","latitude":-6.2,"longitude":106.8,"accuracyM":18,"capturedAt":"2026-11-13T02:00:00Z"}]}`. Backend membangun titik dari **longitude dahulu, latitude kemudian**, memeriksa permission dan menolak timestamp di luar toleransi; toleransi final jadi config dan diuji.

## Peta, insiden, perawatan

| Method/path | Izin | Inti |
| --- | --- | --- |
| `GET /map/vehicles?status=` | Admin/Operator/Viewer | posisi terbaru + `lastReceivedAt`, `isStale`, `accuracyM`; Driver tidak dapat daftar seluruh armada. |
| `GET /map/stops` | Admin/Operator/Viewer | Semua stop pickup/dropoff dari job draft/scheduled/in_progress dalam organisasi sesi, termasuk status, lokasi, job, pelanggan, driver dan armada dari assignment aktif; tanpa pagination untuk demo. Driver tidak dapat daftar seluruh penugasan. |
| `GET /dashboard/summary?dateFrom=&dateTo=` | Admin/Operator/Viewer | KPI periode berbasis `planned_date` lokal: total/completed/in_progress/scheduled, insiden terbuka, armada aktif/stale. `dateFrom`/`dateTo` format `YYYY-MM-DD`. |
| `GET /dashboard/trend` | Admin/Operator/Viewer | Tujuh hari kalender organisasi, termasuk hari tanpa event; jumlah job dibuat (`created_at`), selesai (`completed_at`), dan insiden dilaporkan (`created_at`) per hari lokal. Respons memuat `timezone`, `days[]`, `generatedAt`. Tidak mengklaim riwayat GPS atau stream saat halaman ditutup. |
| `GET/POST /geofences` | Admin/Operator (POST) | polygon GeoJSON valid pada organisasi; hanya titik masuk memicu event. |
| `GET /geofences/events` | Admin/Operator/Viewer | event `entered`/`exited` 200 terakhir, termasuk trip dan waktu. |
| `GET /vehicles/export.csv` | Admin/Operator/Viewer | CSV terfilter organisasi; nama file `vehicles.csv`. |
| `GET /incidents?status=&severity=&page=&limit=` | Admin/Operator/Viewer; Driver hanya laporannya sendiri | Filter dan pagination di backend, default halaman 1/10 baris, maksimal 50; hasil `{data,meta:{page,limit,total}}`. Menyertakan `type_detail` untuk kendala manual, armada/plat dari assignment saat laporan. Filter atau nomor halaman tak valid `400`. |
| `GET /incidents/:id` | Admin/Operator/Viewer; Driver hanya pelapor | Detail halaman berisi subjek job/kendaraan, armada dan plat dari assignment saat laporan dibuat untuk insiden job, pelapor, penangan, lampiran privat, event audit. Jika belum ada assignment saat laporan, armada null; ID lintas organisasi/pelapor lain `404`. |
| `GET /incidents/report-context?jobId=...` atau `?vehicleId=...` | Admin/Operator; Driver owner | Tepat satu UUID subjek; respons ringkas `{job,vehicle}` untuk formulir. Backend memeriksa organisasi dan assignment sebelum mengembalikan ringkasan, sehingga FE tidak perlu mengambil/memfilter daftar tugas atau mempercayai ID URL. |
| `POST /incidents` | Admin/Operator; Driver pemilik tugas/kendaraan | body `{type, typeDetail?, severity, description, jobId XOR vehicleId, attachmentUploadIds?}`. `type=manual` wajib `typeDetail` 3–120 karakter; `description` 10–500 karakter; maksimal 5 upload terverifikasi yang terikat actor dan subjek yang sama. |
| `POST /incidents/uploads` | Admin/Operator/Driver owner | Membuat intent untuk satu job atau vehicle, MIME JPEG/PNG/WebP/MP4/WebM, batas gambar 10 MB/video 50 MB; masa berlaku 30 menit. |
| `PUT /incidents/uploads/:id/content` | Actor pembuat intent | Byte mentah, Content-Type harus cocok, magic byte + size + SHA-256 wajib cocok; server menyimpan privat dan tidak memberikan kredensial storage. |
| `POST /incidents/uploads/:id/confirm` | Actor pembuat intent | Memeriksa object metadata di storage dan menandai upload verified. |
| `GET /incidents/attachments/:id/content` | Admin/Operator; Driver pelapor | Streaming privat, driver lain menerima 404, `Content-Disposition: attachment`, `nosniff`, `private, no-store`. |
| `POST /incidents/:id/acknowledge` | Admin/Operator | acknowledge + event audit. |
| `POST /incidents/:id/resolve` | Admin/Operator | catatan wajib + event audit. |
| `POST /inspections` | Driver pada kendaraan tugasnya | checklist hasil per item. |
| `GET/POST /maintenance-plans` | Admin/Operator (POST) | due date/odometer. |
| `GET/POST /maintenance-work-orders` | Admin/Operator (POST) | pekerjaan/status/cost. |
| `PATCH /maintenance-work-orders/:id` | Admin/Operator | transisi `open→in_progress→done`, atau `canceled`; status terminal tidak boleh mundur; `done` mengisi `completed_at`. |
| `GET /inspections` | Admin/Operator/Viewer; Driver miliknya | daftar inspeksi + item; driver difilter berdasarkan membership. |

## Laporan

| Method/path | Izin | Inti |
| --- | --- | --- |
| `GET/POST /report-schedules` | Admin/Operator (POST) | `name`, `localTime` HH:mm, `timezone`, `weekdays` 1..7, `recipientMembershipIds`, `enabled`; seluruh recipient harus aktif dan opt-in. |
| `PATCH /report-schedules/:id` | Admin/Operator | ubah hari/jam/penerima atomik; hasil `nextRunAt`. |
| `POST /report-schedules/:id/test` | Admin/Operator | `{recipientMembershipId,period?:'today'|'previous_day'}`; default `today`. Hanya satu penerima aktif, opt-in, dan nomornya cocok. Membuat PDF dan ringkasan WA dari snapshot periode yang sama, mengembalikan `runId`, `deliveryStatus`, `localDate`; tidak mengganggu run reguler. Pengiriman ini nyata saat provider WAHA aktif. |
| `GET /report-runs?from=&to=` | Admin/Operator/Viewer | Status run, snapshot, dan hitungan delivery terpisah: `submitted_deliveries`, `sent_deliveries`, `delivered_deliveries`, `read_deliveries`, `failed_deliveries`, `uncertain_deliveries`. `submitted` tidak ditampilkan sebagai delivered. |
| `POST /report-runs/:id/reconcile` | Admin/Operator | Baca `ackName` pesan WAHA yang sudah punya ID dan masih `submitted/sent/uncertain`; cocokkan ID dan `fromMe`, lalu naikkan status secara monoton dengan event audit. Tidak mengirim pesan baru. Hasil `{checked,updated}`. |
| `GET /report-runs/:id/pdf` | Admin/Operator/Viewer | URL sementara/stream terotorisasi, audit akses. |
| `POST /report-deliveries/:id/retry` | Admin/Operator | hanya status gagal/pasti belum terkirim; cek status provider untuk keadaan ambigu. |
| `GET /whatsapp/webhook` dan `POST /whatsapp/webhook` | Meta | verifikasi subscription/tanda tangan dan update status message secara idempotent. |

## WebSocket

Pada domain web/API terpisah, klien mengirim tiket `GET /auth/ws-ticket` lewat `handshake.auth.ticket`; tiket tidak boleh dicatat atau dipakai ulang.

Namespace/path `/ws`; sesi sama dengan API dan `CORS_ALLOWED_ORIGINS`; otorisasi server. Room `org:{orgId}:fleet` hanya Admin/Operator/Viewer organisasi itu; `driver:{membershipId}` hanya pemilik. Event `vehicle.position.updated` diterbitkan **setelah commit** ingest GPS dan memuat `{vehicleId,tripId,latitude,longitude,accuracyM,capturedAt,receivedAt,freshnessStatus}` (tanpa `sampleId`); `job.status.changed`, `incident.changed`, dan `geofence.event` (`{geofenceId,geofenceName,tripId,eventType,occurredAt}`). Jangan menerima `orgId`/room dari client sebagai bukti izin. Client wajib fetch snapshot ulang saat reconnect; event tidak menggantikan DB state.

## Kontrak lintas endpoint

- `organizationId` tidak boleh diterima sebagai sumber izin pada body/query. Session menyimpan active membership ID, server memuat org dan role dari DB. Respons dari org lain berupa 404 untuk resource ID agar tidak membocorkan keberadaan; 403 untuk aksi yang dikenal dalam org tetapi tidak diizinkan.
- Cursor harus mengandung key sort stabil seperti `(createdAt,id)` dan ditandatangani/di-encode; `limit` default 20, maksimum 100. Query `from`/`to` memakai ISO UTC, rentang maksimum ditentukan API agar route GPS tidak memuat data tak terbatas.
- `Idempotency-Key` diberikan untuk POST create job/assignment/report test; server menyimpan hash `(org,membership,method,path,key,body)` dengan TTL. Key sama + body berbeda → 409. GPS dan stop event punya dedupe domain permanen berdasarkan UUID client, tidak tergantung TTL key HTTP.
- `PATCH jobs` memakai `If-Match: <version>` yang integer; sukses increment `version`, versi usang → 409 dengan versi kini yang aman. Sort/filter tidak boleh membypass scope role.

## Contoh payload dan hasil

**Create job** `POST /api/v1/jobs`:

`stops` harus memiliki minimal dua elemen, dimulai `pickup`, memuat sekurangnya satu `dropoff`, dan `sequenceNo` berurutan mulai 1. Aturan sama berlaku saat `PATCH /jobs/:id` mengganti seluruh stop; `POST /jobs/:id/stops` hanya dapat menambah nomor berikutnya dan stop pertama wajib pickup. `itemsDescription` pada pickup menjadi sumber muatan untuk setiap dropoff berikutnya hingga pickup berikutnya; API mengabaikan nilai `itemsDescription` dropoff dari klien dan menyimpan salinan yang dihitung server. Perubahan muatan pickup, jenis stop, penambahan, penghapusan, atau penggantian rute menyinkronkan salinan dropoff dalam transaksi. `PATCH/DELETE /jobs/:id/stops/:stopId` menjaga rute valid, menolak trip historis serta event/upload terkait, dan menaikkan versi job secara transaksional. `POST /jobs/:id/schedule` memeriksa rute lagi di DB. `POST /jobs/:id/assignments` hanya menerima kendaraan `available`, termasuk ketika request dikirim tanpa UI.

```json
{
  "referenceNo": "DEM-2026-001", "title": "Pengiriman sampel",
  "plannedDate": "2026-11-16", "customerId": null,
  "stops": [
    {"sequenceNo":1,"stopType":"pickup","address":"Gudang Demo","latitude":-6.21,"longitude":106.82,"windowStartAt":"2026-11-16T01:00:00Z","windowEndAt":"2026-11-16T02:00:00Z","itemsDescription":"50 Karton Minuman Segar"},
    {"sequenceNo":2,"stopType":"dropoff","address":"Toko Demo","latitude":-6.18,"longitude":106.85,"windowStartAt":"2026-11-16T02:00:00Z","windowEndAt":"2026-11-16T04:00:00Z"}
  ]
}
```

**GPS batch**: maksimal 100 titik/request, `sampleId` UUID, akurasi 0–1000m, captured time tidak lebih dari 5 menit masa depan atau 24 jam lalu dan harus berada dalam waktu trip dengan toleransi konfigurabel. Batas ini keputusan produk awal, bukan jaminan lokasi asli. Respons per item `{sampleId,status:"accepted"|"duplicate"|"rejected",reason?}`; status HTTP 200 untuk batch campuran, 422 bila bentuk batch invalid. Uji out-of-order; untuk peta terbaru pilih capturedAt valid terbesar dengan tie-break receivedAt, tampilkan kedua timestamp.

**Schedule** `POST /api/v1/report-schedules`:

```json
{"name":"Laporan pagi","localTime":"09:00","timezone":"Asia/Jakarta","weekdays":[1,2,3,4,5],"recipientMembershipIds":["00000000-0000-4000-8000-000000000001"],"enabled":true}
```

Server memvalidasi hari unik 1–7, time HH:mm, zona IANA sah, minimal satu hari dan penerima opt-in aktif dengan `phone_e164`. Result `{id,nextRunAt,periodPolicy:"previous_calendar_day"}`. Update schedule atomik; occurrence yang sudah diclaim tidak diubah retroaktif.

## Upload proof dua langkah

`POST /stops/:id/proof-uploads` atau `POST /stop-events/:id/proof-files` membuat upload intent: `{mimeType,sizeBytes,checksumSha256}`; server hanya mengizinkan JPEG/PNG/WebP dan batas 10 MB, mengembalikan `uploadId`, `uploadUrl` (`PUT /api/v1/proof-uploads/:uploadId/content`), `expiresAt`, dan header Content-Type yang wajib. Endpoint PUT menerima byte mentah terautentikasi (tanpa membocorkan kredensial storage), memeriksa ukuran/tipe/SHA-256, lalu menyimpan objek privat. `POST /proof-uploads/:uploadId/confirm` memverifikasi object size/type/hash di storage dan menandai `verified`. Alur completion dropoff: buat event `arrived`, upload + confirm, lalu `completed` disertai `uploadId`; service memeriksa upload milik stop/actor yang sama dan berstatus `verified`, lalu menulis event + `proof_files` + status `attached` dalam satu transaksi. `GET /proof-files/:id/download` streaming privat untuk driver pemilik/Admin/Operator; Viewer ditolak. Cleanup job menghapus intent/object orphan dan intent kedaluwarsa.

## Webhook dan stream

Webhook GET membalas challenge hanya jika verify token cocok; POST memverifikasi signature pada raw body dan melakukan idempotensi berdasarkan provider message ID + status/timestamp. Jangan memproses webhook sebagai user session; whitelist event yang diminta. `GET /map/vehicles` menggunakan polling 15–30 detik sebagai fallback WebSocket, dengan `serverNow`, `lastReceivedAt`, `lastCapturedAt`, `freshnessStatus: fresh|stale|never_seen`, `accuracyM`. Browser mengulang subscribe setelah reconnect dan fetch snapshot ulang; WebSocket event tidak menggantikan DB state.

## Matriks kode error penting

| Keadaan | HTTP/code | Tindakan klien |
| --- | --- | --- |
| Tidak login/session habis | 401/UNAUTHENTICATED | Ke login; jangan replay POST otomatis tanpa idempotency. |
| Role tak berhak di org | 403/FORBIDDEN | Sembunyikan aksi, tampilkan alasan netral. |
| ID di tenant lain/tak ada | 404/NOT_FOUND | Jangan ungkap tenant. |
| Versi/assignment/trip bertabrakan | 409/CONFLICT | Refresh resource; tampilkan state terbaru. |
| State atau deadline tidak sah | 422/INVALID_STATE | Minta koreksi input. |
| Rate limit GPS/login | 429/RATE_LIMITED | Backoff dengan Retry-After. |
| Provider WA uncertain | 202/RECONCILIATION_REQUIRED pada aksi retry | Operator periksa attempt; jangan send lagi. |

## Persetujuan penerima WA

`POST /api/v1/report-recipients/:membershipId/consent` hanya Admin yang mencatat bukti persetujuan yang diperoleh melalui alur organisasi (atau self-service penerima bila ditambah nanti); payload `{phoneE164,consentSource,consentedAt}` harus sesuai nomor user yang terverifikasi. Simpan sumber persetujuan pada audit terproteksi; untuk implementasi awal tambahkan `consent_source TEXT NOT NULL` pada `report_recipients`. `POST /api/v1/report-recipients/:membershipId/opt-out` oleh Admin atau penerima sendiri mencatat `opted_out_at`. Untuk nomor berbeda, persetujuan lama tidak berlaku. Ini adalah alur produk yang harus diuji dengan syarat platform yang berlaku, bukan jaminan izin kirim oleh provider.
