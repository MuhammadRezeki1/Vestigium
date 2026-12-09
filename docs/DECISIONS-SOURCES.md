# Keputusan, pertanyaan terbuka dan sumber

## Keputusan yang sudah dikunci

| Keputusan | Nilai |
| --- | --- |
| Produk | Armada dan pengiriman multi-stop untuk portofolio. |
| Client | Next.js PWA: operator + driver; lokasi foreground saja. |
| Server | NestJS API dan worker terpisah, Postgres/PostGIS, Redis/BullMQ. |
| Hosting demo awal | Next.js di Vercel; API, worker, PostGIS, Redis, dan bucket privat di Railway. Alamat bawaan provider boleh dipakai untuk demo awal; akses akun, biaya, domain produksi, backup, dan retensi tetap keputusan pemilik. |
| Template | shadcn/ui dashboard-01, MapLibre untuk peta. |
| Auth | Sesi cookie server, RBAC empat role + resource/tenant checks. |
| Laporan | Hari sebelumnya dalam zona IANA, PDF + template WhatsApp dengan dokumen. |
| Uji kirim laporan manual | Satu penerima yang memberi izin; default snapshot hari lokal berjalan untuk uji operasi terkini. Jadwal otomatis tetap hari sebelumnya. Caption WAHA dan PDF memakai satu snapshot. |
| AI organisasi | Admin menyimpan key 9Router/OpenRouter/OpenAI/Anthropic/DeepSeek terenkripsi per organisasi; satu provider aktif. Asisten hanya menerima KPI agregat dan analisis hanya metrik/kualitas snapshot, tanpa data pribadi. Model dipilih admin agar tidak mengunci versi model yang cepat berubah. |
| WhatsApp demo nyata | WAHA Core/GOWS di Railway dengan volume sesi dan QR pemilik akun; Meta template tetap jalur resmi untuk produksi yang memerlukan persetujuan template. |
| Pengelolaan QR WAHA | QR ditampilkan pada menu Koneksi AI & WhatsApp Admin FleetOps lewat API server; satu organisasi pemilik ditetapkan dengan `WAHA_MANAGER_ORG_ID` karena sesi pengirim WAHA dipakai bersama pada deployment demo. |
| Data | `DATABASE-DICTIONARY.md` kanonis; migrasi eksplisit; metadata file privat. |
| Storage demo | `OBJECT_STORAGE_PROVIDER=local` (disk privat) untuk demo/CI tanpa MinIO; production memakai `s3` (MinIO/S3). Keduanya melalui service yang sama, sehingga kode domain tidak berubah. |
| PDF | Playwright/Chromium merender HTML snapshot menjadi PDF nyata; browser harus terpasang di image API/worker. |
| Konteks trip driver | API memilih trip terbuka dari membership sesi; sesudah end, konfirmasi trip terakhir ditampilkan sampai 15 menit. |
| Urutan rute operator | Form baru kosong; pickup #1 wajib, minimal satu dropoff, dan stop bernomor berurutan. Lokasi pelanggan opsional disalin ke pickup ketika dipilih; kendaraan yang dapat dialokasikan hanya `available`. |
| Muatan dropoff | Muatan hanya diisi pada pickup. Dropoff mengikuti pickup terdekat sebelumnya menurut `sequence_no`; perubahan pickup/rute menyinkronkan semua dropoff dalam transaksi. Nilai dropoff dari klien tidak menjadi sumber kebenaran. |
| Pencarian alamat demo | Backend memakai adapter Photon dengan cache dan satu permintaan sekitar 1,1 detik; hanya dipanggil ketika operator selesai mengisi alamat, bukan autocomplete. Endpoint dapat diganti lewat `GEOCODING_BASE_URL` ke Photon milik sendiri/provider kompatibel. Hasil adalah perkiraan yang harus diperiksa dan dapat dikoreksi pada peta; jika gagal, titik dipilih manual. Server publik Photon hanya untuk demo kecil dan tanpa jaminan ketersediaan: https://github.com/komoot/photon#demo-server . Staging/production menolak endpoint publik dan memerlukan `GEOCODING_BASE_URL` privat/terkontrak sebelum alamat pelanggan dikirim. |
| Koreksi stop tersimpan | Job draft/scheduled boleh mengubah stop pending bila belum pernah memiliki trip, event stop, atau upload bukti; delete menjaga rute pickup #1 dan dropoff. Setelah trip, histori stop tidak diganti/dihapus. |
| Pendaftaran armada lengkap | Admin/Operator membuat armada langsung dengan status awal `available`, tanpa approval. Kode uppercase unik/organisasi; plat uppercase/spasi tunggal dengan format Indonesia. Profil dan tanggal berlaku opsional. Nomor rangka/mesin hanya terlihat di detail Admin/Operator. Foto JPEG/PNG/WebP maksimal 5 MB, 6 per armada, 20 MP/6000 px; server menyimpan ulang WebP tanpa EXIF di storage privat. Kuota awal demo 500 MB/organisasi dan 60 aksi unggah/hari/membership; tinjau sebelum produksi. |
| Titik pool awal armada | Operator/Admin boleh mencari alamat melalui adapter geocoding backend yang sudah ada lalu memeriksa/mengoreksi titik di peta MapLibre, atau memilih titik manual. Nama/alamat pool dan koordinat opsional tetapi koordinat wajib berpasangan serta memerlukan nama/alamat. `pool_position` adalah lokasi statis, bukan GPS. Admin/Operator/Viewer organisasi membaca titik dari armada; Driver hanya dari assignment miliknya. Tautan Google Maps membuka koordinat tersimpan; peta pemilihan tetap MapLibre sesuai template proyek, tanpa kunci Google Maps API. |

## Keputusan sebelum produksi

1. Nama organisasi/branding, jenis armada, apakah titik tujuan adalah pelanggan atau lokasi internal.
2. Provider hosting, tile map, object storage, URL domain, backup, dan retensi.
3. Nomor resmi WA, template disetujui, kategori pesan, opt-in, biaya dan aturan penerima.
4. Aturan produksi untuk stop gagal berulang, deadline tanpa window, dan jika beberapa job perlu digabung satu trip. MVP yang dikunci: job completed hanya jika semua stop completed; trip aborted dengan alasan jika tidak. Penggabungan beberapa job dalam satu trip memerlukan bridge `trip_jobs` dan revisi ERD/API.
5. Ambang stale, akurasi GPS minimum, interval sampling, deteksi lompatan, batas foto, quota dan target performa berdasarkan uji perangkat.
6. Kedatangan driver memakai gate UI dan validasi API berdasarkan titik GPS terbaru trip yang telah diterima server: waktu perangkat dan waktu terima maksimal 60 detik, toleransi jam perangkat 5 detik ke depan, akurasi maksimum 50 m, jarak maksimum 100 m dari stop. Ambang produksi masih perlu dikonfigurasi dan diuji di perangkat; ini tidak membuktikan lokasi anti-spoof.
7. Laporan insiden mendukung maksimal 5 media (JPEG/PNG/WebP maks. 10 MB per gambar, MP4/WebM maks. 50 MB per video, total maks. 100 MB). Intent berlaku 30 menit, byte signature dan checksum diverifikasi, storage privat, dan lampiran terikat tenant + pelapor + subjek insiden.

## Sumber primer dan batas penggunaan

- DeepSeek: HTTP 401 berarti autentikasi API key gagal, HTTP 402 berarti saldo tidak cukup; model `deepseek-flash` dan endpoint kompatibel OpenAI didokumentasikan resmi. Sumber: https://api-docs.deepseek.com/quick_start/error_codes/ ; https://api-docs.deepseek.com/quick_start/pricing/ ; https://api-docs.deepseek.com/ . UI hanya menampilkan pesan aman, tidak mengembalikan body provider.
- Grafik ringkasan memakai Recharts 3 dengan animasi bawaan yang mengikuti `prefers-reduced-motion` saat `isAnimationActive="auto"`; data tetap berasal dari snapshot API, bukan animasi sintetis. Sumber: https://recharts.github.io/en-US/guide/animations/ ; https://recharts.github.io/api/ResponsiveContainer/ .
- Garis urutan stop memakai GeoJSON `LineString` MapLibre per job. Ini hubungan titik lurus dan bukan hasil navigasi jalan. Sumber: https://maplibre.org/maplibre-gl-js/docs/examples/add-a-geojson-line/ .

- Next.js PWA dan manifest: https://nextjs.org/docs/app/guides/progressive-web-apps ; https://nextjs.org/docs/app/api-reference/file-conventions/metadata/manifest .
- shadcn/ui dashboard block dan lisensi: https://ui.shadcn.com/blocks/dashboard ; https://github.com/shadcn-ui/ui/blob/main/LICENSE.md . Template memberi struktur UI, **bukan** domain model armada.
- MapLibre realtime: https://maplibre.org/maplibre-gl-js/docs/examples/add-live-realtime-data/ ; kebijakan tile OSM: https://operations.osmfoundation.org/policies/tiles/ .
- Geolocation browser dan batas foreground Chrome: https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition ; https://developer.chrome.com/blog/one-time-permissions/ . Perilaku perangkat tetap perlu diuji.
- Nest task scheduling/queues: https://docs.nestjs.com/application/task-scheduling ; https://docs.nestjs.com/application/queues . Ketepatan exactly-once pengiriman WA memerlukan rekonsiliasi yang dirancang sendiri.
- PostgreSQL constraints/RLS: https://www.postgresql.org/docs/current/ddl-constraints.html ; https://www.postgresql.org/docs/current/ddl-rowsecurity.html .
- PostGIS geography/distance: https://postgis.net/docs/geography.html ; https://postgis.net/docs/ST_DWithin.html .
- Meta policy dan contoh template dokumen: https://whatsappbusiness.com/policy/ ; https://whatsappbusiness.com/blog/manage-message-templates-whatsapp-business-api/ . Kategori dan persetujuan template bergantung Meta.
- Playwright PDF: https://playwright.dev/docs/api/class-page#page-pdf .
- Riset fitur produk armada (inspirasi cakupan, bukan spesifikasi proyek): https://developers.samsara.com/docs/forms-and-workflows ; https://www.traccar.org/geofences/ ; https://support.geotab.com/help/mygeotab/maintenance-and-diagnostics/work-order-management .

## Bukti sumber vs keputusan rancangan

Dokumentasi Next.js, shadcn, Nest, PostGIS, PostgreSQL, Meta dan Playwright di atas adalah sumber kemampuan platform. Pilihan seperti empat role, periode kalender sebelumnya, threshold GPS 2 menit untuk demo, maksimal 100 sampel/batch dan format ringkasan PDF adalah **keputusan rancangan proyek ini**, bukan ketentuan resmi platform. Verifikasi saat implementasi: versi library yang terpasang, izin browser pada perangkat sasaran, template dan kategori yang disetujui akun Meta, serta aturan privasi setempat. Jangan menulis presentasi bahwa rancangan ini telah lolos uji nyata sebelum ada hasilnya.
