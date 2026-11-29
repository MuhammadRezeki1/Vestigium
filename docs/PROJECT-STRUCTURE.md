# Struktur folder proyek yang akan dibangun

Dokumen ZIP ini adalah blueprint. Setelah repository kode dibuat, gunakan struktur berikut, selaras dengan Next.js App Router (folder `app`) dan modul NestJS. Nama dalam tanda kurung adalah route group Next.js, bukan segmen URL.

```text
fleetops/
├── AGENTS.md
├── SKILL.md
├── README.md
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── .env.example
├── docker-compose.yml
├── apps/
│   ├── web/
│   │   ├── app/
│   │   │   ├── layout.tsx
│   │   │   ├── manifest.ts
│   │   │   ├── (auth)/login/page.tsx
│   │   │   ├── (operator)/dashboard/page.tsx
│   │   │   ├── (operator)/map/page.tsx
│   │   │   ├── (operator)/jobs/page.tsx
│   │   │   ├── (operator)/jobs/[id]/page.tsx
│   │   │   ├── (operator)/vehicles/page.tsx
│   │   │   ├── (operator)/incidents/page.tsx
│   │   │   ├── (operator)/reports/page.tsx
│   │   │   ├── (operator)/settings/page.tsx
│   │   │   ├── (driver)/my-jobs/page.tsx
│   │   │   ├── (driver)/my-jobs/[id]/page.tsx
│   │   │   └── (driver)/trip/page.tsx
│   │   ├── components/
│   │   │   ├── ui/                 # kode shadcn/ui
│   │   │   ├── dashboard/          # adaptasi dashboard-01
│   │   │   ├── fleet-map/          # MapLibre client component
│   │   │   ├── jobs/
│   │   │   └── driver/
│   │   ├── features/gps/           # watchPosition, buffering, sync
│   │   ├── features/reports/
│   │   ├── lib/api-client/
│   │   ├── lib/auth/
│   │   ├── public/icons/
│   │   ├── public/sw.js
│   │   └── tests/
│   ├── api/
│   │   ├── src/main.ts
│   │   ├── src/modules/auth/
│   │   ├── src/modules/memberships/
│   │   ├── src/modules/vehicles/
│   │   ├── src/modules/customers/
│   │   ├── src/modules/jobs/
│   │   ├── src/modules/dispatch/
│   │   ├── src/modules/trips/
│   │   ├── src/modules/gps/
│   │   ├── src/modules/geofences/
│   │   ├── src/modules/incidents/
│   │   ├── src/modules/maintenance/
│   │   ├── src/modules/reports/
│   │   ├── src/modules/media/
│   │   ├── src/modules/whatsapp-webhook/
│   │   └── test/
│   └── worker/
│       ├── src/main.ts
│       ├── src/scheduler/
│       ├── src/report-generator/
│       ├── src/pdf-renderer/
│       ├── src/whatsapp-sender/
│       └── test/
├── packages/
│   ├── contracts/                 # tipe/validasi API yang dibagi
│   ├── db/                        # migration SQL, repository, seed demo
│   ├── config/                    # skema environment bersama
│   └── report-templates/          # HTML/CSS PDF dan contoh teks WA
├── infra/
│   ├── proxy/
│   └── docker/
└── docs/                        # salin semua spesifikasi .md paket ini

```

## Aturan dependency

- `web` boleh mengimpor `contracts`, bukan `db`, `api`, atau `worker`.
- `api` dan `worker` boleh mengimpor `contracts`, `db`, `config`; template PDF hanya worker.
- `contracts` tidak mengimpor framework server atau kode database.
- `db` menyimpan migration berurutan, fungsi query PostGIS, dan seed data demo; aplikasi tidak membuat tabel secara otomatis saat startup.
- `api` tidak mengerjakan rendering PDF yang lama; `worker` tidak membuka endpoint publik.
- Lokasi route group operator dan driver boleh memiliki path yang sama hanya jika tidak konflik setelah tanda kurung dihapus; contoh di atas memakai path berbeda.

## Tahap inisialisasi

1. Buat monorepo pnpm dan tiga aplikasi (`web`, `api`, `worker`).
2. Pasang Next.js App Router dan shadcn/ui di `apps/web`; jalankan `npx shadcn add dashboard-01` dari direktori itu. Jangan salin `data.json` demo sebagai data produksi.
3. Tambahkan `manifest.ts`, ikon, service worker cache terbatas, dan halaman offline; daftarkan service worker dari client.
4. Buat migration `packages/db`, PostGIS, tabel domain dan seed demo.
5. Mulai API, autentikasi, endpoint dan WebSocket; baru hubungkan worker, Redis, PDF, dan WA.

## Aturan rinci per modul

| Modul/folder | Tanggung jawab | Hindari |
| --- | --- | --- |
| `web/app/(operator)` | route server components untuk data awal, client island pada map/chart/form. | SQL/secret dalam browser. |
| `web/features/gps` | `watchPosition`, antrean IndexedDB, sinkronisasi dan status izin. | Mengklaim service worker dapat mengambil GPS saat browser ditutup. |
| `api/modules/jobs` | validasi, transaksi stop/job, optimistic version, DTO. | Menentukan izin hanya dari menu. |
| `api/modules/dispatch` | assign/reassign dan start dengan row lock. | Menghapus assignment historis. |
| `api/modules/gps` | validate batch, construct PostGIS, dedupe, publish event. | Percaya timestamp/accuracy tanpa batas. |
| `worker/scheduler` | temukan occurrence, claim DB, enqueue. | Cron per-schedule yang hilang saat restart. |
| `worker/report-generator` | query snapshot periode, definisi metrik. | Query setiap penerima yang menghasilkan angka berbeda. |
| `worker/whatsapp-sender` | provider adapter nyata/mock, attempt, reconciliation. | Auto retry status uncertain. |
| `packages/contracts` | skema input/output dan tipe yang aman dibagi. | Import file server/env. |
| `packages/db` | SQL migrations, query typed, seed demo. | Schema auto-sync di produksi. |

## Konfigurasi dan perintah pengembang

Akar repo menyimpan script `dev`, `build`, `lint`, `typecheck`, `test`, `db:migrate`, `db:seed:demo`; package tiap app memiliki `dev` dan `test`. `.env.example` berisi **nama variabel dan contoh non-rahasia**: `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_BUCKET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `APP_BASE_URL`, `APP_ENV`, `GPS_STALE_SECONDS`. Validasi env saat startup per service; worker tidak perlu session secret kecuali desain auth meminta. `docker-compose.yml` hanya dev untuk PostgreSQL+PostGIS, Redis dan storage kompatibel S3; produksi punya secret store serta backup terpisah.

## Catatan route Next.js

`(operator)` dan `(driver)` adalah route group tanpa URL. Tambahkan layout per group yang memeriksa sesi dan role pada server. `manifest.ts` dan service worker berada di origin web yang sama, geolocation hanya konteks aman HTTPS/localhost dan izin pengguna. Halaman map bersifat client component dengan dynamic import bila perlu; web server memanggil API lewat sesi terotorisasi. Template dashboard yang dipasang tetap harus diselaraskan dengan versi CLI dan komponen saat implementasi.
