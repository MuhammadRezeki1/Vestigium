# Batas cakupan dan acceptance criteria

Pendaftaran armada operator memakai halaman `/vehicles/new` dan menyimpan profil serta maksimal 6 foto pada server. Alamat pool dapat dicari lewat backend atau titik dipilih manual di peta; pasangan koordinat divalidasi server dan disimpan sebagai PostGIS. Admin/Operator/Viewer organisasi melihat titik pool di detail armada, Driver hanya pada tugas yang ditugaskan kepadanya. Armada langsung `available` setelah commit, foto utama tampil di daftar/detail setelah reload, dan armada lama tanpa profil/foto/titik tetap terbaca. Validasi backend, otorisasi tenant, pembatasan file, serta audit termasuk penerimaan fitur ini; alur approval tidak digunakan.

## Definition of done lintas fitur

Fitur dianggap selesai setelah migrasi dan constraint dibuat, otorisasi server diuji, error dan empty state UI tersedia, audit status tersimpan, serta skenario happy path dan kegagalan penting lulus. Jangan menyebut integrasi WhatsApp selesai jika hanya sandbox atau mock yang diuji.

## P0 — demo inti

| Modul | Kriteria dapat diuji |
| --- | --- |
| Akun/role | Pengemudi tidak dapat membaca tugas organisasi lain meski mengubah ID URL; Viewer gagal POST; role dicabut menghentikan akses berikutnya. |
| Tugas | Nomor referensi unik per organisasi; 2+ stop berurutan; rentang waktu masuk akal; draft dapat diedit; setelah mulai perubahan rute memerlukan tindakan operator yang tercatat. |
| Penugasan | Satu job maksimal satu assignment aktif; reassign menutup assignment lama; pengemudi hanya dapat accept/reject assignment miliknya. |
| Trip/GPS | Hanya pengemudi assigned dapat start; satu trip aktif per driver dan vehicle; `sample_id` yang dikirim ulang tidak menambah titik; marker menampilkan `received_at`. |
| Stop/bukti | Urutan stop terjaga; `arrived` hanya diterima jika titik GPS terbaru milik trip sudah diterima server dalam 60 detik, akurasi ≤50 m, dan jarak ke stop ≤100 m; `failed` wajib alasan, `completed` wajib nama penerima atau alasan pengecualian menurut konfigurasi; file diakses hanya melalui izin server. |
| Dashboard | Filter status dan tanggal, data stale dibedakan, tabel masalah dapat ditelusuri ke sumber. |

## P1 — nilai bisnis

| Modul | Kriteria dapat diuji |
| --- | --- |
| Insiden | Operator dapat assign, acknowledge, resolve; kejadian lama tetap bisa diaudit. |
| Jadwal laporan | Hari ISO 1–7, jam lokal, zona IANA, recipient aktif dan opt-in; next run terlihat. |
| PDF/WA | PDF dan pesan berasal dari satu snapshot agregasi; key unik `(schedule_id, scheduled_for)` dan `(run_id,recipient)`; status submit berbeda dari delivered; retry tercatat. |

## P2 — tambahan

Geofence enter/exit dari titik GPS yang masuk; inspeksi kendaraan; pengingat servis dan work order; ekspor CSV. P2 tidak memblokir demo P0/P1.

## Di luar cakupan

Pelacakan GPS ketika PWA ditutup/ponsel terkunci, pembacaan konsumsi BBM/odometer dari kendaraan, klaim keselamatan mengemudi dari sensor web, penghitungan ETA lalu lintas dan rute optimal tanpa penyedia routing, penagihan pelanggan, dan pengiriman WA ke nomor eksternal yang belum memberi izin.

## Definition of Done per fase

| Fase | Lulus bila | Tidak cukup bila |
| --- | --- | --- |
| P0 identity/master | Login, role, tenant A/B, CRUD master, migrasi constraint lulus. | UI menyembunyikan tombol tetapi API bisa ditulis viewer. |
| P0 dispatch | Job multi-stop, assignment unik, accept/reject, trip unik, konflik 409. | Hanya happy path satu request. |
| P0 GPS/stop | PWA foreground, offline dedupe, stale marker, proof privat, event audit. | Marker terlihat tanpa timestamp/akurasi. |
| P1 reporting | Schedule jam/hari/zone, previous-day snapshot, PDF, mock/real WA adapter, status webhook, uncertain. | Cron demo mengirim dua kali atau submitted dilabel delivered. |
| P1 operation | Insiden ack/resolve dan history, dashboard perhatian. | Insiden hanya label tanpa aksi. |
| P2 enhancement | Geofence dan maintenance dengan tes data/jitter. | Geofence demo dari titik interpolasi palsu. |

Bukti review: screenshot layar utama/driver, log run anonim, hasil tes CI dan README cara jalankan. Status WhatsApp nyata hanya disebut “terintegrasi” setelah akun/template/consent serta webhook benar-benar diuji; mock perlu label simulasi.
