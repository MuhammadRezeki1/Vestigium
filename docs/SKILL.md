---
name: build-fleetops-pwa
version: 1.0.0
description: Bangun dan telaah aplikasi FleetOps PWA berdasarkan dokumen proyek dalam paket ini.
---

# Instruksi untuk AI pembangun proyek

Gunakan skill ini hanya pada repo FleetOps atau saat diminta membangun fiturnya. Baca `00-README.md`, `PRD.md`, `ERD.md`, `DATABASE-DICTIONARY.md`, `NORMALIZATION-CONSTRAINTS.md`, `API-CONTRACT.md`, `AUTH-RBAC.md` dan dokumen fitur terkait **sebelum** menulis modul. Jangan menganggap berkas ini sebagai kode aplikasi.

## Cara bekerja

1. Ringkas fitur yang diminta sebagai `FR`/acceptance criterion dan sebutkan file kontrak yang relevan.
2. Kerjakan satu vertical slice: migrasi/constraint → service dan transaksi → endpoint DTO/guard → UI → pengujian skenario; pertahankan tenant isolation.
3. Setiap perubahan tabel harus memperbarui ERD, kamus data, migrasi, API, tes, dan traceability; gunakan `MIGRATION-PLAN.md`.
4. Pakai role dari `AUTH-RBAC.md`, lalu verifikasi `organization_id`, membership aktif, pemilik tugas/trip dan state objek. Penyaringan di UI bukan otorisasi.
5. Untuk GPS, ikuti `PWA-GPS-OFFLINE.md`; dedupe `sample_id`, simpan captured/received time, tandai stale, cegah spoofing sebagai klaim akurasi sempurna.
6. Untuk PDF/WA, ikuti `REPORT-WA-PDF.md`; klaim run unik, snapshot metrik, log delivery per penerima, dan tangani status `uncertain` tanpa retry otomatis.
7. Jalankan tes yang membuktikan invariant dan race condition; laporkan yang lulus, belum diuji, dan asumsi baru secara eksplisit.

## Larangan berhalusinasi

Jangan mengarang dukungan background GPS pada PWA, izin Meta/template yang belum disetujui, angka SLA dari demo, atau hasil pengiriman WA yang belum dikonfirmasi webhook. Jangan menyimpan lokasi tanpa consent. Bila dokumen kurang menentukan perilaku, tulis asumsi dan keputusan di `DECISIONS-SOURCES.md`, lalu selaraskan kontrak sebelum implementasi.
