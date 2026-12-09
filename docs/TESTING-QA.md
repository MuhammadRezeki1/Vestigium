# Strategi uji dan QA

## Integrasi WAHA dan AI

| ID | Skenario | Hasil wajib |
| --- | --- | --- |
| UI-01 | Admin membuka menu Koneksi AI & WhatsApp, Operator/Viewer/Driver membuka menu masing-masing | Hanya Admin melihat tautan integrasi dan halaman pengguna; role lain tidak dapat menjalankan API Admin. QR muncul di FleetOps, bukan memerlukan dashboard WAHA. |
| UI-02 | Konfirmasi hapus stop/pelanggan/foto/key, serta keluar dari form armada yang belum disimpan | Dialog bersama tampil di tengah, Tidak/Escape tidak menjalankan mutasi; Ya menjalankan aksi satu kali. |
| UI-03 | Klik tombol CRUD/submit dan Keluar pada Admin/Operator/Driver/Viewer; lalu klik Tutup notifikasi, Segarkan, filter, navigasi, dan buka/tutup panel | CRUD dan Keluar membuka dialog Ya/Tidak; tombol tampilan/navigasi langsung bekerja. Tidak/Escape membatalkan mutasi; Ya menjalankannya satu kali. Form tidak valid tetap menampilkan validasi tanpa dialog. Aksi dengan `useConfirm` lama tidak menampilkan dua konfirmasi. |
| UI-04 | Klik Masuk ke Sistem atau tampilkan/sembunyikan kata sandi pada halaman login | Tidak muncul dialog Ya/Tidak; submit login mengirim satu request dan validasi form tetap bekerja. |
| USER-01 | Admin mengisi `/users/new` dengan email/nomor/role/sandi tidak valid | FE dan API menolak; tidak ada user atau membership setengah dibuat. |
| USER-02 | Admin mendaftarkan email yang sudah ada dalam organisasi sama atau organisasi lain | API 409; sandi, nama, nomor, role, dan membership lama tidak berubah. |
| WAHA-01 | Sesi belum `WORKING`, nomor fiktif, request provider timeout | Tidak mengklaim delivered; jadwal fiktif tidak aktif; timeout setelah request menjadi `uncertain`. |
| WAHA-02 | Webhook tanpa/salah HMAC, ack berulang atau urutan terbalik | Ditolak 401 atau idempoten; status tidak mundur; hanya ID delivery yang cocok berubah. |
| WAHA-03 | Admin organisasi pemilik membuka Koneksi AI & WhatsApp, sesi belum ada/FAILED, lalu memindai QR | Sesi dibuat/restart, QR tampil tanpa key di respons, status berubah menjadi `WORKING`; QR disembunyikan. |
| WAHA-04 | Tanpa sesi, role non-Admin, atau Admin organisasi lain meminta status/QR/restart | Ditolak 401/403 sebelum WAHA dipanggil; tidak ada QR/nomor/key pada respons atau cache. |
| AI-01 | Admin A simpan key, Viewer/Operator/tenant B meminta daftar atau mengubah key | Hanya Admin A; respons tidak memuat plaintext; tenant B terisolasi. |
| AI-02 | Analisis `runId` tenant B, prompt memuat instruksi meminta rahasia | 404 untuk tenant B; prompt hanya diberi metrik agregat dan tidak ada key/PDF/nomor/koordinat. |
| AI-03 | Rate limit 12 permintaan per jam per membership | Permintaan ke-13 ditolak 429; provider tidak dipanggil. |
| AI-04 | Simpan key 9Router dan OpenRouter pada organisasi yang sama | Pemilihan 9Router memanggil endpoint 9Router, bukan OpenRouter; hanya satu provider aktif. |
| AI-05 | DeepSeek mengembalikan 401/402 | UI menjelaskan key ditolak/saldo tidak cukup tanpa menampilkan key atau isi respons provider. |
| UI-VIEW-01 | Viewer membuka daftar/detail tugas, insiden, laporan, dan URL form tugas baru | Tidak ada tombol mutasi; form baru ditolak UI; API tetap menolak POST/PATCH/DELETE dengan 403. Viewer dapat membuka PDF organisasinya. |
| MAP-ROUTE-01 | Dua job masing-masing punya stop #1/#2; satu job punya #1/#2/#3; satu stop tanpa koordinat | Segmen terlihat jelas untuk setiap pasangan berurutan dalam job, warna berbeda per job, tidak menyambung antar job atau melewati stop tanpa koordinat; label menjelaskan garis lurus. |
| MAP-ROUTE-02 | Tambah, ubah posisi, lalu hapus stop di tab tugas sementara peta terbuka di tab lain; ulangi dari perangkat lain | Marker dan segmen pada tab yang sama berubah segera setelah mutasi berhasil. Perubahan perangkat lain terlihat paling lambat sekitar 10 detik saat tab peta aktif atau segera saat tab kembali terlihat. Viewport yang dipilih tidak bergeser dan respons fetch lama tidak menimpa snapshot baru. |
| DASH-TREND-01 | Hari kosong, dua organisasi, pergantian timezone | Tujuh hari lokal berurutan dengan nol untuk hari kosong; agregat tenant lain tidak bocor; grafik menampilkan `generatedAt`, menyegarkan snapshot saat halaman terbuka, dan menghormati reduced motion. |
| QA-MANUAL-01 | Admin mengganti nomor penerima menjadi nomor E.164 yang telah menyetujui, lalu mencatat izin baru | Nomor tersimpan pada user; izin lama berhenti; izin baru hanya untuk nomor yang identik dengan profil dan membership yang ada dalam jadwal. |
| QA-MANUAL-02 | Operator/Admin mengirim laporan manual `today` ke satu penerima | Tepat satu delivery dibuat, caption tebal dan PDF memakai snapshot/run sama, status submit dibedakan dari delivered; data tugas/insiden hari berjalan muncul sesuai periode snapshot. |
| QA-MANUAL-03 | Admin membuka Integrasi saat WAHA `WORKING` dan provider AI aktif | Nomor pengirim, provider, dan model tampil; API key tidak pernah dibalas. |
| QA-MANUAL-04 | ACK WAHA lebih cepat dari penyimpanan message ID; Admin klik Perbarui WA | API membaca pesan yang sama dari WAHA tanpa resend; hanya delivery organisasi sesi yang berubah ke status ACK yang lebih tinggi, dengan event audit. |

### Uji manual mandiri di deployment

1. Login sebagai Admin; buka **Koneksi AI & WhatsApp**. Pastikan sesi WA `WORKING` dan nomor pengirim tampil. Pilih provider AI yang punya key sah, klik **Uji koneksi**; jika 401, perbarui key pada provider yang benar lalu uji ulang.
2. Buka **Pengguna & Akses**, edit nomor penerima yang telah memberi persetujuan, simpan, lalu klik **Catat izin**. Perubahan nomor mengakhiri izin lama. Jangan mencatat izin atas nama penerima tanpa persetujuan yang benar.
3. Login sebagai Driver yang memiliki trip aktif, buka tugasnya, laporkan satu insiden ringan berlabel uji, lalu buka akun Operator untuk memastikan insiden muncul di antrean. Gunakan status insiden sebenarnya; jangan menganggap notifikasi UI sebagai bukti WA terkirim.
4. Untuk menuntaskan dropoff uji, unggah bukti gambar yang jelas bertanda **SIMULASI** melalui alur bukti stop, selesaikan stop, lalu akhiri trip sebagai `completed`. Pastikan semua stop `completed` dan job `completed` pada detail tugas.
5. Login Admin/Operator, buka **Laporan**, pilih tepat satu penerima opt-in pada jadwal, lalu klik **Kirim PDF + WA** dan konfirmasi. Pengiriman manual memakai hari lokal berjalan; jadwal otomatis memakai hari sebelumnya.
6. Di **Riwayat Laporan**, unduh PDF dan bandingkan tanggal, jumlah tugas selesai, serta insiden dengan caption WhatsApp. Status `diajukan` belum berarti `diterima`; klik **Perbarui WA** untuk membaca status provider tanpa mengirim ulang. Tunggu status `dikirim`, `diterima`, atau `dibaca` bila provider menyediakannya. Jangan menekan kirim ulang bila status masih ambigu.

## Registrasi armada (FR-02A)

| ID | Skenario | Hasil yang wajib |
| --- | --- | --- |
| VEH-01 | Operator membuat armada dengan profil dan foto; reload daftar/detail | Data dari API/DB, status `available`, foto utama tersimpan dan tampil. |
| VEH-02 | Kode sama dikirim dua kali termasuk bersamaan | Satu insert berhasil, lainnya 409 `DUPLICATE_VEHICLE_CODE`; tidak ada foto yatim. |
| VEH-03 | Tanpa sesi, Driver, Viewer, serta payload `status`/`role`/`organizationId` palsu | Create/upload/hapus ditolak; status dan tenant dari server. |
| VEH-04 | Org A menebak UUID armada/foto Org B | Semua baca/tulis/foto memberi 404; tidak ada byte lintas tenant. |
| VEH-05 | JPG palsu, SVG, animasi, >5 MB, dan gambar rusak/terlalu besar | Server menolak sebelum insert; file tidak tersimpan. |
| VEH-06 | Preview, ganti/hapus foto, pilih utama, reload, armada lama | UI dan API konsisten; row lama tanpa profil/foto tetap muncul. |
| VEH-07 | Pilih titik pool lewat pencarian backend atau klik peta, simpan dan reload sebagai Admin/Operator/Viewer | Nama serta koordinat sama dari DB; tautan Google Maps ke titik itu. Titik disebut pool awal, tidak dipakai sebagai GPS terkini. |
| VEH-08 | Kirim koordinat pool tunggal, di luar rentang, tanpa nama, serta titik tanpa label langsung ke DB | API menolak input tidak valid; CHECK DB menolak titik tanpa label. Buat titik valid: `ST_X`=bujur dan `ST_Y`=lintang. |
| VEH-09 | Driver membuka tugas sendiri vs tugas orang lain/org lain, lalu cek titik pool | Hanya assignment miliknya mengandung titik pool; akses job lain 404. Driver tetap tidak dapat `GET /vehicles`. |


## Gate pada CI

1. Format/lint dan TypeScript strict untuk web, API, worker, contracts.
2. Jalankan migrasi bersih pada PostgreSQL dengan ekstensi PostGIS; seed demo terpisah; lakukan uji query dan constraint.
3. Unit test state transitions, metrik periode, policy otorisasi, dan kalkulasi jadwal timezone.
4. Integration test API dengan PostgreSQL/Redis nyata; provider WA dan object storage dimock menurut kontrak.
5. Browser E2E alur operator/pengemudi dan tampilan responsif; pengetesan GPS latar belakang di perangkat nyata bersifat manual.

## Kasus minimum

| ID | Input/aksi | Hasil wajib |
| --- | --- | --- |
| AUTH-01 | Driver menebak UUID job org lain | 404/403 tanpa bocor informasi. |
| AUTH-02 | Viewer POST tugas atau jadwal | 403. |
| AUTH-03 | Role dicabut saat session aktif | Akses berikutnya ditolak. |
| AUTH-04 | User memiliki membership Admin di organisasi A dan Viewer di organisasi B dengan waktu pembuatan sama; login tanpa konteks | Organisasi A dipilih sebagai konteks awal; endpoint Admin berfungsi untuk A, data B tidak terlihat sampai switch yang sah. |
| AUTH-WS-01 | Ambil tiket WebSocket dengan cookie sah, sambung dua kali dengan tiket sama, lalu cabut sesi/membership | Hanya sambungan pertama berhasil; tiket replay, kedaluwarsa, sesi dicabut, atau membership tidak aktif tidak mendapat room. Respons tiket `no-store`. |
| DEPLOY-01 | Jalankan web di Vercel dan API/worker/PostGIS/Redis/storage di Railway | Login melalui `/api` pada origin web, sambungan `/ws` langsung ke API, unggah/download privat, migrasi, PDF, dan health endpoint berhasil. |
| DEPLOY-02 | Buka `/` dan `/login` pada domain Vercel tanpa sesi dengan CSP aktif | Skrip Next.js memiliki nonce yang sesuai, tidak diblokir CSP, `/` mengalihkan ke `/login`, dan form login dapat dipakai. |
| JOB-01 | Scheduled tanpa pickup pertama dan dropoff | 422, tetap draft. |
| JOB-02 | Dua assignment aktif ke job yang sama | Salah satu gagal 409. |
| JOB-03 | Form baru, hapus pickup, dan kirim payload dropoff #1 langsung ke API | Tidak ada titik default; hapus pickup saat dropoff ada ditolak; API menolak rute tanpa pickup pertama/dropoff dan urutan lompat. |
| JOB-04 | Pilih armada `in_service` melalui UI dan POST assignment langsung | Opsi UI nonaktif dan API menolak 422 dalam transaksi. |
| MAP-02 | Operator membuka peta dengan job aktif dan lokasi pelanggan baru | Tile terang/gelap termuat tanpa CSP error; pickup/dropoff/status berwarna sama seperti driver, popup menampilkan job, pengemudi, armada; query organisasi lain tidak bocor. |
| TRIP-SYNC-01 | Operator mencoba menambah/mengubah/menghapus stop setelah trip mulai; halaman driver terbuka | API menolak 422 dan tidak mengubah rute atau histori. Driver tetap menerima snapshot status event baru saat halaman terlihat/kembali terlihat. |
| TRIP-01 | Dua start-trip serentak untuk kendaraan/pengemudi | Satu trip saja. |
| GPS-01 | Kirim `sampleId` sama dua kali | Satu row, respons duplicate kedua. |
| GPS-02 | GPS org/trip/driver lain | Ditolak tanpa insert. |
| GPS-03 | PWA background/permission ditolak | UI stale/no GPS; rute dan marker stop tetap terlihat; arrival ditolak tanpa titik server valid; tidak membuat titik palsu. |
| GPS-04 | Panggil API `arrived` langsung dan lewat UI dengan GPS trip belum ada, berumur >60 detik menurut `captured_at` atau `received_at`, akurasi >50 m, jarak >100 m, serta titik valid ≤100 m | API menolak empat kondisi awal dengan 422 tanpa event/status baru; hanya titik valid terbaru milik trip aktif dapat membuat `arrived`. Koordinat pada body event tidak boleh melewati validasi atau mengganti posisi event dari GPS server; retry `clientEventId` yang sudah diterima tetap idempotent. |
| TRIP-CURRENT-01 | Driver memiliki lebih dari lima job dan membuka `/trip` | `GET /trips/current` memilih trip aktif dari DB berdasarkan membership sesi, tanpa batas halaman job atau pemilihan di FE; role selain driver ditolak. |
| UI-02 | Driver membuka Trip pada lebar 360, 768, 1024, dan 1440 px, lalu memilih stop pada peta/timeline | Tidak ada overflow horizontal; peta fokus ke marker pilihan; sheet ponsel dapat dibuka/ditutup dengan sentuhan; aksi utama memiliki target minimal 44 px. |
| MAP-01 | Zoom peta operator/stop picker/driver sampai batas 19 dan gagalkan satu request tile OSM | Layer raster tetap terlihat pada zoom 19; kontrol berhenti pada zoom 19, tidak ada request tile melebihi zoom 19, dan kegagalan tile tidak menjadi unhandled error console. |
| CUST-01 | Isi nama dan alamat PT baru, keluar dari field; pilih hasil perkiraan atau klik koreksi di peta; gunakan PT sebagai dropoff | FE hanya memanggil `/customers/geocode` di backend; pickup #1 memakai koordinat yang ditinjau, dropoff dapat memakai titik PT yang sama. Alamat tak ditemukan tidak menghasilkan koordinat palsu. |
| CUST-02 | Buat, baca, ubah, hapus pelanggan milik organisasi A; coba ID organisasi B; hapus pelanggan yang sudah dipakai job | CRUD A sukses; ID B 404; delete pelanggan terpakai 409; ganti alamat tanpa koordinat menghapus titik lama. Invalid koordinat/nama ditolak FE dan API. |
| STOP-CRUD-01 | Tambah, ubah dan hapus titik pada job draft/scheduled; coba hapus pickup #1/dropoff terakhir; coba pada trip/event/upload historis | Rute valid berhasil dan versi bertambah; rute tidak valid 422; setelah trip/event/upload 422 tanpa perubahan atau kehilangan histori. |
| STOP-CARGO-02 | Isi muatan pickup, buat dropoff dengan muatan berbeda dari API, ubah pickup, tambah pickup kedua, lalu hapus/ubah tipe pickup kedua sebelum trip | Semua dropoff menampilkan muatan pickup terdekat sebelumnya di form Operator, detail Driver, peta, dan respons API. Kolom dropoff hanya baca. Perubahan/penghapusan pickup menyinkronkan salinan dropoff; nilai dropoff dari klien diabaikan. |
| INC-DETAIL-01 | Driver dan operator membuka daftar/detail insiden job, termasuk setelah reassign; driver menebak UUID laporan lain | Operator melihat armada/plat dari assignment saat insiden dibuat, bukan reassign baru; driver hanya laporan miliknya, UUID lain 404; lampiran dan audit tampil pada halaman, bukan modal. |
| INC-LIST-01 | Daftar insiden >10, filter status/severity, ubah halaman, kirim `limit=100` atau status tidak dikenal | Backend mengembalikan maksimum 10 default/50 sesuai permintaan beserta total yang dibatasi organisasi/pelapor; FE meminta halaman server tanpa memuat seluruh daftar; filter tidak valid 400. |
| STOP-01 | Failed tanpa alasan | 422. |
| STOP-02 | Gagal kemudian tiba dan selesai | Event historis tetap ada, current status completed. |
| STOP-03 | Dua complete dengan event ID berbeda bersamaan | Hanya satu penyelesaian final. |
| REP-01 | Senin 09:00 WIB jadwal weekdays | Periode Minggu lokal `[00:00,00:00 berikutnya)`; WA dan PDF identik. |
| REP-02 | Dua worker mengklaim slot sama | Satu report_run. |
| REP-03 | Dua penerima, satu gagal | Run partial_failed, yang berhasil tidak dikirim ulang. |
| REP-04 | WA accepted, respons hilang | Status uncertain, tidak retry otomatis hingga rekonsiliasi. |
| REP-05 | Webhook duplikat/out-of-order | Satu transisi maju, tidak mundur. |
| REP-QUEUE-01 | Matikan Redis sesudah `report_run` dicatat tetapi sebelum enqueue; pulihkan Redis | Sweeper mengantre ulang `runId` dan tepat satu run logis diproses. |
| REP-QUEUE-02 | Dua worker mengambil run sama, lalu satu mati setelah attempt WA `started` | Hanya satu lease DB aktif; attempt yang belum mendapat respons ditandai `uncertain` dan tidak dikirim ulang otomatis. |
| REDIS-01 | Request rate limit pertama dan retry bersamaan, lalu periksa TTL key | Counter dan TTL terbentuk atomik; tidak ada key rate limit permanen. |
| FILE-01 | Viewer org lain membuka URL PDF/bukti | Ditolak; URL pendek berakhir. |
| GEO-01 | Dua GPS melintasi polygon sesuai aturan | Event masuk/keluar dedup; gap GPS tidak diklaim pasti. |

## Pengujian perangkat nyata

Android Chrome dan iOS Safari/PWA: izin lokasi, tab pindah, layar terkunci, koneksi putus/kembali, storage browser dibersihkan, file kamera, install PWA, zona waktu perangkat. Catat model/OS/browser dan hasil yang benar-benar diamati. Pelacakan background tidak masuk acceptance criteria.

## Data demo

Seed organisasi dan pengguna fiktif, kendaraan, 2 job multi-stop, 1 trip dengan GPS sintetis bertanda DEMO, 1 failed stop, 1 incident, 1 jadwal report nonaktif sampai penerima mengizinkan. Jangan memakai lokasi atau nomor asli sebagai seed.

## Uji tambahan yang mengikat kontrak

| ID | Skenario | Bukti lulus |
| --- | --- | --- |
| DATA-01 | FK assignment ke driver/vehicle dari org lain | PostgreSQL menolak insert/update. |
| DATA-02 | Work order plan berbeda vehicle | FK gabungan menolak. |
| DATA-03 | Schedule hari 0/8, time/zone invalid | 422 dan tidak ada row parsial. |
| IDEMP-01 | Key HTTP sama/body sama lalu body berbeda | Replay hasil pertama; perubahan body 409. |
| FILE-02 | Upload intent berhasil tetapi object tidak ada/checksum salah | Completion tidak tersimpan; orphan cleanup bekerja. |
| CONSENT-01 | Nomor user berubah sesudah opt-in | Send diblok sampai consent baru. |
| CONSENT-02 | Opt-out setelah run terbuat sebelum submit | Tidak ada panggilan provider; error final bukan retry. |
| TIME-01 | Jadwal timezone dengan DST gap/fold | Kebijakan occurrence tunggal sesuai laporan, periode dihitung lewat midnight lokal. |
| REPORT-06 | submitted tanpa webhook | UI tetap submitted/generated, tidak mengaku delivered. |
| REPORT-07 | Semua delivery delivered dan campuran failed | completed dan partial_failed sesuai definisi. |
| UI-01 | Marker > stale threshold dan never seen | Label teks + waktu, tidak ada “live” palsu. |
| INC-01 | `POST /incidents` tipe `manual` tanpa `typeDetail`, `typeDetail` pada tipe preset, deskripsi < 10 karakter, atau subjek ganda/kosong | Kontrak bersama diuji di `apps/api/test/incidents.spec.ts`; API memvalidasi ulang dan membalas 400 tanpa menulis insiden/event. |
| INC-02 | Driver melapor insiden untuk job/kendaraan yang bukan assignment-nya | API membalas 403/404 dari pengecekan ownership server; laporan tidak tersimpan. |
| INC-MEDIA-01 | Upload JPEG/PNG/WebP/MP4/WebM dengan byte, ukuran dan checksum benar; lalu laporkan insiden | Intent berumur 30 menit; media tersimpan privat, dihubungkan ke insiden dan tersedia hanya lewat endpoint download berizin. |
| INC-MEDIA-02 | Kirim SVG/HTML, MIME palsu, signature mismatch, checksum salah, file > batas, uploadId tenant/actor/subjek lain, dan attachment ID milik driver lain | Ditolak 4xx sebelum attach; file tidak bisa diunduh lintas organisasi/pelapor; tak ada URL storage publik. |
| INC-MEDIA-03 | Dua retry PUT paralel untuk upload intent yang sama; mutasi upload tanpa CSRF | Hanya satu PUT mengubah status `pending`; retry ditolak setelah status berubah dan tidak menghapus objek valid. Mutasi tanpa CSRF ditolak sebelum parser membaca body besar. |
| UI-INC-01 | Buka `/report-incident` dengan query `jobId`/`vehicleId` dan hydration lambat | SSR dan render pertama browser sama-sama menampilkan skeleton; setelah hydration form memanggil `GET /incidents/report-context` untuk tepat satu subjek, dan tombol kirim aktif hanya bila backend mengakui ownership. UUID buruk atau subjek di luar assignment ditolak backend; formulir tidak menampilkan sukses buatan. |
| XSS-01 | Deskripsi insiden, alamat stop, nama job/kendaraan berisi markup `<script>` / atribut event | Ditampilkan sebagai teks; popup MapLibre tidak mengeksekusi markup. Header CSP nonce aktif pada response web. |
| JOB-LIST-01 | Filter `GET /jobs` (`search`, `date`/`dateFrom`/`dateTo`, `status`, `assignmentStatus` termasuk `unassigned`, `vehicleId`, `progress`, `sort`) divalidasi; nilai enum/tanggal/UUID tak dikenal | Ditest di `apps/api/test/jobs-query.spec.ts`; API membalas 400 `INVALID_FILTER`, bukan 500 atau daftar kosong. |
| JOB-LIST-02 | Keyset cursor `(plannedDate, createdAt, id)` dipakai lintas halaman untuk keempat `sort` | Sweep sampai `nextCursor` habis menghasilkan seluruh baris org tanpa duplikasi dan urutan monoton; cursor rusak/`sort` berbeda → 400 `INVALID_CURSOR`. |
| JOB-LIST-03 | Driver memanggil `GET /jobs` dan `GET /jobs/:id` untuk penugasan driver lain | Scope `EXISTS` per membership + filter `driver_membership_id`; detail driver lain 404 dan `assignment` yang tampil selalu milik pemanggil. |
| JOB-LIST-04 | Driver membuka “Live GPS & Trip” untuk penugasan `in_progress` | Payload memuat `assignment.tripId`/`vehicleId`; trip yang sudah `ended_at` tidak memulai tracker (server menolak titik dengan 422 `INVALID_STATE`). |

Untuk pengujian lintas tenant, gunakan dua org dan ID yang benar-benar ada sehingga tes memeriksa otorisasi, bukan sekadar 404 resource yang memang tidak ada. Untuk race test jalankan dua transaksi paralel terhadap DB nyata; uji unit sequential tidak membuktikan partial unique.

## Bukti verifikasi implementasi terakhir

| ID | Skenario | Hasil yang diamati |
| --- | --- | --- |
| SEC-01 | Login dengan sandi lama demo (`DemoPassword123!`) | `401 UNAUTHENTICATED`; bypass telah dihapus. |
| SEC-02 | POST tanpa `X-CSRF-Token` atau dengan Origin di luar allowlist | `403 FORBIDDEN`. |
| SEC-03 | Login melebihi 10 kali/15 menit | `429 RATE_LIMITED` + `Retry-After`. |
| AUTH-ROTATE | Switch organisasi | Cookie sesi berubah; session lama `401`; active org baru benar. |
| GPS-01/WS-01 | Kirim sampel sama dua kali + event WebSocket | Pertama `accepted`, kedua `duplicate`; event hanya diterima room org setelah HTTP 200 dan memuat `tripId`, `capturedAt`, `receivedAt`. |
| GPS-03 | `capturedAt` 30 jam lalu | `rejected` dengan alasan toleransi. |
| FILE-02/PROOF-01 | Dropoff tanpa bukti; upload intent + PUT + confirm + complete | Tanpa bukti `422`; setelah verified `completed`; unduh driver `200 image/png`; org lain `404`. |
| AUTH-01 | Org B membuka job/trip/PDF org A | `404`. |
| GEO-01 | Titik dalam → dalam → luar pada polygon | Event `entered` lalu `exited`; titik dalam kedua tidak menggandakan event. |
| REASSIGN-01 | Accept→start→abort; cancel beralasan; reassign | Job kembali `scheduled`, assignment `canceled` dengan reason, insiden `manual` + `type_detail`, `assignment_events` mencatat accepted/started/ended/assigned/canceled. |
| REP-01/TIME-01 | Test run jadwal Asia/Jakarta | Periode `2026-11-19T17:00Z`–`2026-11-20T17:00Z` (24 jam lokal); unit test London 23/25 jam lulus. |
| REPORT-06 | Provider mock | Delivery `submitted`, bukan `delivered`; PDF nyata diawali `%PDF-` (≈83 KB). |
| REP-05 | Webhook signature valid/duplikat | Signature salah `401`; status maju ke `delivered`, tidak mundur. |
| MAINT-01 | Work order `open→in_progress→done` lalu `open` | Dua transisi pertama sukses; regresi `422`. CSV `text/csv` dengan header benar. |
| MIGRATE-01 | Migrasi pada database kosong | 11 migrasi + 34 tabel berhasil. |
