# Tech stack final

| Layer | Pilihan | Catatan implementasi |
| --- | --- | --- |
| Monorepo | pnpm workspaces + TypeScript strict | Lockfile dikomit; versi dependensi dikunci saat implementasi. |
| PWA | Next.js App Router, React, TypeScript | Manifest di `app/manifest.ts`, service worker di `public/sw.js`; geolocation hanya client component. |
| UI | Tailwind CSS, shadcn/ui `dashboard-01` | Salin blok resmi; sesuaikan sidebar, kartu, tabel, chart. |
| Map | MapLibre GL JS + provider tile berlisensi | Komponen client-only; atribusi penyedia. |
| API | NestJS REST + WebSocket | DTO tervalidasi, modul per domain. |
| Database | PostgreSQL + PostGIS; SQL migration eksplisit | `geography(Point,4326)` dan `geometry(Polygon,4326)`; jangan bergantung pada ORM untuk geospasial tanpa verifikasi SQL. |
| Jobs/sesi | Redis + BullMQ + Nest Scheduler | Worker terpisah; DB menjadi kunci idempotensi bisnis. |
| PDF | Playwright Chromium dari HTML/CSS print | Template server-side, tidak memakai browser pengguna. |
| File | S3-compatible object storage privat; MinIO lokal | DB menyimpan `storage_key`/metadata. |
| WhatsApp | Meta WhatsApp Business Platform Cloud API | Approved media template dengan header dokumen; webhook status. |
| Dev/CI | Docker Compose, lint/typecheck, migration, integration/E2E | CI tidak membutuhkan nomor WA nyata untuk tes rutin. |

## Ketentuan pemilihan

- Template UI: https://ui.shadcn.com/blocks/dashboard (blok `dashboard-01`), preview https://ui.shadcn.com/view/new-york-v4/dashboard-01, kode https://github.com/shadcn-ui/ui dengan lisensi MIT. Perintah resmi: `npx shadcn add dashboard-01` dalam `apps/web` setelah konfigurasi shadcn.
- PWA Next.js: https://nextjs.org/docs/app/guides/progressive-web-apps . Instalasi PWA tidak membuka akses GPS latar belakang terus-menerus.
- Nest scheduler: https://docs.nestjs.com/application/task-scheduling ; antrean https://docs.nestjs.com/application/queues .
- Peta: https://maplibre.org/maplibre-gl-js/docs/ ; pilih tile provider sesuai perjanjian. Jangan menganggap server tile publik OSM bebas untuk produksi: https://operations.osmfoundation.org/policies/tiles/ .
- PostGIS: https://postgis.net/docs/ST_DWithin.html .
- WhatsApp: https://whatsappbusiness.com/policy/ .

## Alasan tidak menambah komponen dulu

Tidak perlu Kafka, microservices banyak, time-series database, AI prediksi, dan mesin ABAC penuh pada portofolio ini. Pisahkan worker dari API agar jadwal dan PDF tidak menghambat permintaan pengguna; ukur volume GPS sebelum partisi atau cache posisi terbaru.

## Matriks keputusan final

| Lapisan | Pilihan | Alasan untuk portofolio | Keterbatasan/aturan |
| --- | --- | --- | --- |
| UI/operator/driver | Next.js App Router + TypeScript + React | Satu basis web/PWA dengan route group. | GPS di client foreground; SSR tidak memakai geolocation. |
| Komponen UI | shadcn/ui `dashboard-01`, Tailwind CSS | Sumber template resmi dan kode yang dapat disesuaikan. | Template memberi layout awal, bukan logika bisnis. |
| Peta | MapLibre GL JS | Render map/GeoJSON, kontrol UI sendiri. | Pilih tile provider dengan izin dan atribusi. |
| API | NestJS + DTO validation/OpenAPI | Modul jelas untuk auth, dispatch, GPS, report. | Validasi role/resource di service, bukan controller saja. |
| Worker | NestJS worker + BullMQ/Redis | Jadwal, render PDF, retry queue. | DB claim penting karena job queue bisa dikirim ulang. |
| Database | PostgreSQL + PostGIS | FK/partial unique/transaksi dan query spasial. | Hindari schema auto-sync; SQL migration teruji. |
| Storage | S3 compatible bucket privat | Foto/PDF terpisah dari DB. | Signed URL singkat dan cek org. |
| PDF | HTML/CSS + Playwright server | Layout laporan konsisten dan dapat diuji. | Browser binary di image worker; resource dibatasi. |
| Pesan | WhatsApp Business Platform Cloud API | Template + dokumen dan status webhook. | Perlu akun/template/opt-in; mock untuk demo. |
| Testing | Vitest/Jest sesuai package, Playwright browser, PostgreSQL integration | Menguji state, race, akses dan UI. | Perangkat nyata untuk perilaku PWA. |

Versi paket dikunci dalam `pnpm-lock.yaml` pada saat repo dibuat. Baca compatibility notes resmi lalu pilih versi LTS stabil yang tersedia; dokumen ini sengaja tidak mengarang nomor versi yang mungkin berubah. Alternatif pengelola jadwal tidak mengubah kontrak occurrence DB dan timezone.
