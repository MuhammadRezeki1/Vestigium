# Deployment dan operasi

## Target Vercel + Railway untuk demo awal

- Vercel: satu proyek dari `apps/web` pada repo GitHub; framework Next.js, sumber paket workspace di luar root directory harus disertakan. Script `apps/web/package.json` membangun `@fleetops/contracts` sebelum Next.js agar build GitHub/Vercel tidak bergantung pada artefak lokal. Build command dari root repo: `pnpm --filter @fleetops/web... build`. Set `API_PROXY_ORIGIN=https://<domain-api-railway>` (tanpa slash akhir) dan `NEXT_PUBLIC_WS_URL` ke origin API yang sama. `API_PROXY_ORIGIN` wajib pada build Vercel; web mem-proxy `/api/v1/*` tetapi Socket.IO tersambung langsung ke Railway.
- Railway: satu proyek dengan layanan `api`, `worker`, PostGIS, Redis, dan bucket privat. Layanan kode memakai root repo `/`, `RAILWAY_DOCKERFILE_PATH=/deploy/Dockerfile.railway`. API memakai CMD default; worker start command `pnpm --filter @fleetops/worker start`. API pre-deploy command `pnpm --filter @fleetops/db migrate`; jangan pasang migrasi yang sama pada worker. API public domain dan health path `/api/v1/health`; worker tidak mendapat public domain. Docker image memasang Chromium untuk render PDF.
- PostGIS harus tersedia sebelum migrasi `0001_extensions.sql`; PostgreSQL biasa tanpa paket PostGIS gagal. Redis dipakai sesi dan antrean; keduanya tersedia melalui variable reference privat Railway.
- Redis Railway memakai volume `/data` dan jaringan privat. Pastikan `maxmemory-policy=noeviction` untuk BullMQ, lalu verifikasi backup dan kapasitas sebelum produksi; jangan mengaktifkan TCP proxy publik untuk aplikasi. API memakai retry Redis terbatas, sedangkan koneksi worker BullMQ menunggu pemulihan Redis. Queue menyimpan hanya `runId` dan prefix `fleetops:queue`; state yang harus dipulihkan tetap di PostgreSQL.
- API dan worker memakai `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, `APP_ENV=demo` (atau `production` setelah gate produksi), `NODE_ENV=production`, `APP_BASE_URL=https://<domain-web-vercel>`, `API_PUBLIC_BASE_URL=https://<domain-api-railway>`, `WA_PROVIDER=mock` untuk demo. Set CORS hanya origin web. `PORT` mengikuti port layanan Railway.
- Untuk pengujian WA nyata, buat layanan WAHA Core image GOWS versi tetap, volume `/app/.sessions`, dan domain dashboard dengan autentikasi kuat. Set `WAHA_API_KEY`, `WAHA_DASHBOARD_USERNAME/PASSWORD`, `WHATSAPP_DEFAULT_ENGINE=GOWS`, `WHATSAPP_HOOK_URL=https://<api>/api/v1/whatsapp/waha/webhook`, `WHATSAPP_HOOK_EVENTS=message.ack`, `WHATSAPP_HOOK_HMAC_KEY`; di API/worker set `WA_PROVIDER=waha`, `WAHA_BASE_URL=http://waha.railway.internal:3000`, `WAHA_API_KEY`, `WAHA_SESSION=default`, dan di API `WAHA_WEBHOOK_HMAC_KEY`. Simpan semua rahasia hanya di variable Railway. Nonaktifkan jadwal demo fiktif, pasangkan QR, cek `WORKING`, lalu uji hanya ke penerima yang menyetujui.
- Untuk pairing dari menu Koneksi AI & WhatsApp FleetOps (`/integrations`), set `WAHA_MANAGER_ORG_ID` pada API Railway ke UUID organisasi pemilik sesi pengirim. Admin organisasi lain ditolak. API meneruskan status/QR dari WAHA melalui koneksi privat; browser tidak pernah menerima API key WAHA. QR tidak di-cache dan diperbarui berkala selama status `SCAN_QR_CODE`.
- API menyimpan key AI organisasi terenkripsi dengan `AI_ENCRYPTION_KEY` acak 32 byte base64 di Railway. Backup key bersama database secara aman; hilangnya key membuat koneksi AI lama tidak dapat didekripsi. Konfigurasi provider dilakukan admin di `/integrations`; jangan simpan key di Vercel.
- 9Router cloud memakai `https://9router.com/v1/chat/completions`; untuk 9Router milik sendiri, tetapkan `NINE_ROUTER_BASE_URL` pada API Railway ke origin gateway yang terkontrol. Nilai ini tidak diambil dari request browser agar API tidak menjadi proxy SSRF.
- Object storage production/demo publik memakai `OBJECT_STORAGE_PROVIDER=s3`; bucket Railway baru memerlukan `OBJECT_STORAGE_FORCE_PATH_STYLE=false`, `OBJECT_STORAGE_REGION=auto`, dan endpoint/bucket/akses dari variable reference Railway. Jangan memakai disk container untuk bukti/PDF yang harus bertahan restart.
- Cookie sesi diterbitkan pada origin web melalui proxy `/api`, sementara WebSocket mengambil tiket sekali pakai melalui `GET /api/v1/auth/ws-ticket` dan menyambung langsung ke API. Uji login, CSRF, tiket replay, dan reconnect pada dua domain publik. Tiket hidup 60 detik dan tidak boleh masuk log/cache.
- CSP web memakai nonce per permintaan dari middleware. Root layout harus dirender dinamis agar Next.js menambahkan nonce yang sama ke skrip HTML; setelah deploy, periksa konsol browser dan pengalihan `/` ke `/login` tanpa sesi.
- Seed demo hanya pada lingkungan demo dan secara eksplisit, setelah migrasi. Set `DEMO_SEED_PASSWORD` acak minimal 12 karakter di Railway sebelum seed; tidak ada sandi bawaan. Production menolak seed. Lakukan smoke test sebelum mengumumkan URL; aktifkan backup DB dan kebijakan retensi bucket sesuai keputusan pemilik.

## Lingkungan

- `local`: Docker Compose PostGIS, Redis, MinIO, API, worker, Next.js; mock WhatsApp default.
- `staging`: HTTPS publik dengan nomor/test template resmi sesuai izin; data fiktif; webhook terverifikasi.
- `production`: konfigurasi organisasi, penerima dan template disetujui; backup/retensi dan monitoring aktif.

## Contoh nama environment (tanpa nilai rahasia)

```text
DATABASE_URL
REDIS_URL
SESSION_SECRET
APP_BASE_URL
API_PUBLIC_BASE_URL
OBJECT_STORAGE_PROVIDER
OBJECT_STORAGE_LOCAL_DIR
OBJECT_STORAGE_ENDPOINT
OBJECT_STORAGE_BUCKET
OBJECT_STORAGE_ACCESS_KEY
OBJECT_STORAGE_SECRET_KEY
WHATSAPP_PHONE_NUMBER_ID
WHATSAPP_ACCESS_TOKEN
WHATSAPP_WEBHOOK_VERIFY_TOKEN
WHATSAPP_APP_SECRET
WHATSAPP_TEMPLATE_NAME
MAP_TILE_STYLE_URL
```

Rahasia di secret manager/env server; `NEXT_PUBLIC_*` hanya nilai yang memang aman diumumkan (mis. style URL publik yang diizinkan provider). Jangan memasukkan token WA, DB, session atau object storage ke bundle web. `.env.example` hanya nama variabel dan contoh nonrahasia.

## Deploy berurutan

1. Backup DB dan periksa migration; jalankan migration satu kali sebelum API baru menerima trafik.
2. Deploy API lebih dulu agar migration `0018_report_run_lease.sql` selesai, lalu worker BullMQ. Scheduler boleh lebih dari satu replika karena slot run unik dan lease DB memagari pemrosesan.
3. Deploy Next.js, lalu smoke test login, map, satu job, GPS simulasi, PDF dan webhook staging.
4. Rollback aplikasi bila perlu; migrasi destructive dilakukan dengan pola expand–migrate–contract, bukan drop kolom serentak.

## Observabilitas

Log JSON dengan `requestId`, `organizationId`, `jobId`, `tripId`, `reportRunId`, `deliveryId`; jangan log password, koordinat massal, nomor lengkap atau token. Metrik: GPS ingest diterima/ditolak, latensi pembaruan, job antrean gagal, waktu sejak scheduler tick, report_run missed, status delivery WA, backlog offline saat client terbuka. Alert bila tick terlewat melewati toleransi atau laporan gagal. Backup PG dan object storage; lakukan uji restore. Retensi data GPS/bukti ditentukan kebijakan organisasi sebelum produksi.

## Kinerja awal

Paginate job/incident/report list; batasi titik GPS yang ditarik untuk replay dengan rentang waktu; gunakan bounding box/simplifikasi pada peta; jangan memuat seluruh histori ke browser. Partisi GPS hanya bila hasil pengukuran membenarkan.

## Checklist rilis yang dapat dijalankan

1. Build image web, API, worker dengan lockfile terkunci; scan secret dan dependency. Buat bucket privat dan database PostGIS; jalankan migrasi sekali sebagai release job sebelum API baru menerima trafik. Instal browser Playwright di image worker/API (`pnpm exec playwright install --with-deps chromium`) karena PDF dirender oleh Chromium. Untuk demo/CI tanpa MinIO, `OBJECT_STORAGE_PROVIDER=local` menulis PDF/bukti ke direktori privat `OBJECT_STORAGE_LOCAL_DIR`; production wajib `s3` dengan bucket privat dan kredensial terbatas.
2. Siapkan DNS/HTTPS, CORS origin terbatas, cookie Secure, proxy WebSocket, health endpoint liveness/readiness. Aplikasi tidak boleh ready jika migrasi wajib belum diterapkan.
3. Pisahkan env `local/demo/staging/production`; `WA_PROVIDER=mock` default pada local/demo, production memerlukan kredensial Meta dan template ID yang disetujui.
4. Observability: metric `gps_ingest_rejected`, `active_trip_stale`, `report_runs_queued_age`, `report_delivery_uncertain`, `webhook_reject`, `storage_upload_fail`; alert bila backlog/uncertain melewati threshold operasional yang ditentukan setelah baseline.
5. Backup DB harian dengan restore drill; object storage versioning/lifecycle sesuai retensi; simpan secret pada secret manager. Dokumentasikan waktu restore hasil uji, bukan janji SLA.
6. Rollback aplikasi tidak boleh otomatis menghapus kolom/schema. Jalankan deployment kompatibel maju-mundur dan uji migrasi staging dengan salinan data anonim.

**Cron reliability:** scheduler dapat berjalan lebih dari satu replika karena claim DB unik; sweep run `queued/generating` yang lease-nya kedaluwarsa, lalu resume secara idempotent. Jangan memutar ulang delivery `uncertain` tanpa pemeriksaan provider. `nextRunAt` di UI dihitung dari schedule disimpan, bukan dari interval 24 jam UTC.
