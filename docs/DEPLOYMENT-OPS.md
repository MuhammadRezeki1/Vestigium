# Deployment dan operasi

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
2. Deploy API dan worker versi kontrak kompatibel; worker tetap satu scheduler leader atau memakai DB lease/lock.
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
