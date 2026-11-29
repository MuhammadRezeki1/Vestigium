# Aturan asisten pengembang FleetOps

Semua file spesifikasi dan dokumentasi teknis berada di dalam folder `docs/`.
Baca `docs/00-README.md` dan dokumen yang terkait sebelum mengubah kode:
- `docs/DATABASE-DICTIONARY.md` adalah sumber nama tabel/kolom/status.
- `docs/API-CONTRACT.md` sumber endpoint.
- `docs/AUTH-RBAC.md` sumber izin.
Perubahan aturan bisnis harus memperbarui dokumen di folder `docs/` (PRD, ERD, kamus data, API, workflow, dan uji yang terdampak pada pekerjaan yang sama). Update dokumentasi selalu dilakukan langsung pada file di folder `docs/`.

## Aturan tetap

1. Jangan mengklaim GPS PWA berjalan terus ketika background, terkunci atau ditutup. Marker tampilkan `receivedAt` dan status stale.
2. Jangan percayai `organizationId`, role, `vehicleId` atau `driverMembershipId` dari klien untuk otorisasi. Gunakan membership sesi dan ownership DB; filter semua query, WebSocket, PDF dan berkas.
3. Gunakan SQL migration yang diberi nama, FK gabungan tenant, transaksi untuk perubahan state, partial unique index untuk satu assignment/job dan trip aktif.
4. `gps_points` immutable, `sampleId` unik per trip; retry tidak menggandakan row. Koordinat untuk PostGIS adalah longitude lalu latitude. Simpan waktu klien dan waktu server terpisah.
5. Status current dan event audit ditulis satu transaksi. Jangan menghapus assignment/stop event historis ketika reassign/gagal.
6. Jadwal memakai timezone IANA/hari ISO; laporan “hari sebelumnya” memakai batas lokal lalu dikonversi UTC. WA dan PDF dibuat dari satu snapshot. Bedakan submitted dari delivered, rekonsiliasi respons tak pasti sebelum retry.
7. Jangan masukkan token, nomor nyata, koordinat pengguna, foto bukti, PDF privat atau `.env` ke commit/seed. Data demo berlabel DEMO.
8. Pakai template UI resmi `dashboard-01` di `apps/web`; komponen peta MapLibre dibuat tersendiri dan `client-only`. Jangan mempertahankan `data.json` contoh sebagai data operasi.
9. Uji domain, akses lintas organisasi, retry, balapan, dan perubahan timezone yang terdampak. Lihat `docs/TESTING-QA.md`.

## Cara bekerja

Implementasikan fase sesuai `docs/BACKLOG-MILESTONES.md`. Sebelum menulis migration/DTO, cocokkan istilah dengan kamus data di `docs/DATABASE-DICTIONARY.md`. Setelah perubahan, jalankan lint/typecheck dan tes relevan, jelaskan hasil serta batasnya. Jika keputusan belum ditentukan di `docs/DECISIONS-SOURCES.md`, tetapkan asumsi yang dapat ditinjau sebelum mengunci kode yang sulit dibalik.
