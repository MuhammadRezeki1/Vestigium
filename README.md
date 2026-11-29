# FleetOps — Enterprise Fleet Operations & Telematics

Aplikasi manajemen operasional armada (Fleet Management System) dengan pelacakan GPS telematika real-time, manajemen rute titik singgah (pickup & dropoff), penugasan driver, dan pelaporan otomatis.

## Dokumentasi Proyek

Seluruh dokumentasi teknis, spesifikasi, dan arsitektur berada di dalam folder [`docs/`](./docs/):

* **Petunjuk Awal & Panduan:** [`docs/00-README.md`](./docs/00-README.md)
* **Aturan Pengembang & AI Agent:** [`docs/AGENTS.md`](./docs/AGENTS.md)
* **Spesifikasi Produk (PRD):** [`docs/PRD.md`](./docs/PRD.md)
* **Arsitektur Sistem:** [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
* **Kamus Data & Skema Database:** [`docs/DATABASE-DICTIONARY.md`](./docs/DATABASE-DICTIONARY.md)
* **Diagram Entitas Relasi (ERD):** [`docs/ERD.md`](./docs/ERD.md)
* **Kontrak API & Endpoint:** [`docs/API-CONTRACT.md`](./docs/API-CONTRACT.md)
* **Alur State & Transisi Bisnis:** [`docs/WORKFLOWS-STATE.md`](./docs/WORKFLOWS-STATE.md)
* **Autentikasi & RBAC Multi-Tenant:** [`docs/AUTH-RBAC.md`](./docs/AUTH-RBAC.md)
* **Rencana Pengujian & QA:** [`docs/TESTING-QA.md`](./docs/TESTING-QA.md)

---

## Menjalankan Proyek Secara Lokal

1. **Infrastruktur (Docker Compose):**
   ```bash
   pnpm docker:up
   ```
2. **Database Migrasi & Seed Data Demo:**
   ```bash
   pnpm db:migrate
   pnpm db:seed:demo
   ```
3. **Browser PDF (Playwright):**
   ```bash
   pnpm --filter @fleetops/report-templates exec playwright install chromium
   ```
4. **Menjalankan Development Server:**
   ```bash
   pnpm dev
   ```
   * Frontend: [http://localhost:3030](http://localhost:3030)
   * Backend API: [http://localhost:3001/api/v1](http://localhost:3001/api/v1)

Catatan penyimpanan: default `.env.example` memakai `OBJECT_STORAGE_PROVIDER=local` (folder privat `var/object-storage`) agar demo berjalan tanpa MinIO. Untuk deployment, set `OBJECT_STORAGE_PROVIDER=s3` beserta endpoint/bucket/kredensial MinIO atau S3. WhatsApp default `WA_PROVIDER=mock` dan tidak pernah mengaku `delivered`; kirim nyata memerlukan kredensial, template, dan consent resmi.
