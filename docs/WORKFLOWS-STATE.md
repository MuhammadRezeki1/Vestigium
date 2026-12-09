# Workflow, transisi dan aturan transaksi

## Pendaftaran armada

Halaman `/vehicles/new` mengirim profil dan foto dalam satu request multipart. API mengambil organisasi dan actor dari sesi, menolak field di luar allowlist, memaksa status awal `available`, dan memasukkan armada serta event audit dalam satu transaksi. Foto diverifikasi dari signature dan decode, dibatasi 5 MB/20 MP/6000 px, lalu dikode ulang WebP tanpa metadata dan disimpan privat. Bila transaksi gagal, object yang sudah ditulis dihapus. Tambah/hapus/ganti foto utama sesudah pendaftaran memerlukan Admin/Operator dan tenant yang sama; pembacaan foto juga memerlukan sesi. Kode armada unik per organisasi ditegakkan DB; konflik menjadi 409. Tanggal masa berlaku hanya data untuk pengingat kelak, tanpa perubahan status otomatis.

Alamat pool dapat dicari melalui geocoder backend atau ditandai manual di peta MapLibre. Form mengirim nama/alamat dan koordinat terpilih; API memvalidasi pasangan koordinat/rentang/nama lalu menyimpan titik PostGIS dalam transaksi pendaftaran. Titik pool dibaca ulang dari DB oleh daftar/detail armada serta assignment job yang telah difilter menurut organisasi dan driver pemilik. Titik ini tidak disalin menjadi posisi GPS dan tidak berubah saat trip berjalan.

## Tugas dan penugasan

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> scheduled: jadwalkan
    scheduled --> in_progress: trip dimulai
    in_progress --> completed: semua stop selesai
    draft --> canceled
    scheduled --> canceled
```

`jobs.status` hanya `draft`, `scheduled`, `in_progress`, `completed`, `canceled`. Tidak ada transisi langsung draft → completed. Penolakan assignment tidak membatalkan job; job tetap scheduled untuk diassign ulang. Assignment: `assigned → accepted → in_progress → completed` atau `assigned → rejected/canceled`, `accepted → canceled` sebelum trip dimulai. Reassign tidak lagi menutup assignment lama secara implisit: `POST /jobs/:id/assignments` menolak 409 selama ada assignment aktif; operator harus `POST /assignments/:id/cancel` dengan alasan 3–500 karakter. Aksi itu mengisi `cancel_reason`, `closed_at`, dan `assignment_events`, tanpa menghapus row historis. Jika trip sudah aktif, operator wajib mengakhiri/abort dengan alasan terlebih dahulu (insiden `type=manual` + `type_detail`), lalu job kembali `scheduled` dan boleh diassign ulang. Setiap perubahan status assignment menulis satu `assignment_events` di transaksi yang sama.

Form job operator mulai kosong. Alamat PT/pelanggan baru dikirim FE ke backend hanya setelah input selesai; backend mencari satu perkiraan lokasi melalui geocoder, lalu FE menampilkan pickup #1 dan operator memeriksa/mengoreksi titik peta sebelum menyimpan master. Bila provider gagal atau hasil tidak cocok, operator memilih titik manual. Pelanggan tersimpan yang berlokasi langsung mengisi pickup #1; titik yang sama dapat ditambahkan sebagai dropoff. Operator memilih pickup pertama dan minimal satu dropoff sebelum menyimpan; nomor stop harus berurutan. Hapus pickup pertama ditolak selama masih ada stop lain agar dropoff tidak berubah menjadi stop pertama. Lokasi master disalin sebagai snapshot stop, tanpa mengubah job historis ketika master berubah. Assignment baru hanya menerima kendaraan `available`; API memeriksa status di dalam transaksi dan mengunci row kendaraan.

Stop pada job tersimpan dapat ditambah, diedit, atau dihapus hanya selama draft/scheduled, sebelum pernah ada trip, dan selama belum ada event stop atau upload bukti yang terikat. Muatan hanya diatur pada pickup; setiap dropoff menyalin muatan pickup terdekat sebelumnya. API menyinkronkan salinan itu setiap kali rute/muatan berubah, sehingga Operator, Driver, peta, dan laporan membaca nilai yang sama. Hapus mempertahankan pickup #1 dan sekurangnya satu dropoff, lalu menomori ulang stop berikutnya dalam transaksi. Perubahan menaikkan `jobs.version`. Master pelanggan yang telah dipakai job ditolak saat DELETE agar snapshot/relasi historis tetap utuh.

## Stop dan trip

- Stop awal `pending`; event `arrived` membuat `arrived`; event `failed` membuat `failed` dengan alasan; pada retry `arrived` boleh lagi; event `completed` membuat `completed`. Satu stop maksimal satu event `completed` yang final, dijaga partial unique index pada event_type completed.
- Event baru divalidasi terhadap job pada trip aktif, kecuali koreksi oleh operator dengan jalur audit yang dibuat kemudian. `client_event_id` mencegah double submit.
- Trip `started_at` saat driver menekan mulai; `ended_at` saat driver mengakhiri. Akhir normal hanya setelah semua stop completed; `aborted` wajib `incidentDescription` minimal 3 karakter, membuat insiden `type=manual` dengan `type_detail` (maks 120 karakter) + event audit, dan mengembalikan job ke `scheduled` agar dapat di-reassign.
- Event stop hanya diterima jika assignment driver `in_progress` dan trip masih open; stop sebelumnya harus sudah `completed`/`failed`. Event `arrived` wajib memakai titik GPS terbaru trip yang sudah diterima server: waktu perangkat dan waktu terima maksimal 60 detik (toleransi jam perangkat 5 detik ke depan), akurasi ≤50 m, dan jarak ke stop ≤100 m. Posisi event diambil dari titik server, bukan koordinat request. `completed`/`failed` mensyaratkan stop sudah `arrived`. Completion dropoff wajib `uploadId` berstatus `verified`; event final, `proof_files`, dan status upload `attached` ditulis satu transaksi.
- Geofence dievaluasi dari titik GPS yang sudah tersimpan. Transisi entered/exited hanya dibuat bila status inside/outside berbeda dari titik sebelumnya pada trip yang sama (mitigasi jitter); event unik per `(geofence_id,gps_point_id,event_type)` dan diterbitkan via WebSocket setelah commit.
- Perjalanan yang diputus koneksi masih aktif di DB; dashboard menandai GPS stale. Menutup trip tidak boleh dilakukan hanya karena titik GPS berhenti.
- Selama halaman trip pengemudi terlihat, daftar stop diambil ulang dari `GET /jobs/:id` tiap 20 detik dan saat halaman kembali terlihat. Ini menyinkronkan status event atau perubahan yang diizinkan sebelum trip; polling berhenti ketika halaman tidak aktif dan tidak mengklaim GPS berjalan di background.

## Insiden

`open → acknowledged → resolved`; operator dapat membuka lagi `resolved → open` dengan alasan. Setiap perubahan dicatat di `incident_events`, termasuk pelaku, waktu, note dan status sebelum/sesudah. Driver melapor lewat halaman `report-incident` dan melihat hanya laporan sendiri pada sidebar `my-incidents` serta detail penuh; operator melihat detail insiden pada halaman tersendiri. Untuk subjek job, armada pada detail berasal dari assignment terakhir yang sudah ada ketika laporan dibuat, bukan assignment baru setelah laporan; jika saat itu belum ada assignment, tampilkan tanpa armada. Tipe kendala dipilih dari daftar preset, sedangkan opsi "Lainnya" menyimpan label bebas pada `type_detail` (wajib 3–120 karakter dan hanya untuk `type=manual`). Validasi aturan ini dijalankan di FE, schema kontrak, dan API sebelum insert, sehingga payload yang melewati UI tetap ditolak. Generator stale GPS membuat satu insiden terbuka per kendaraan dan tipe; kejadian stale berulang tidak membuat spam row baru. Insiden dapat ditutup saat GPS pulih menurut aturan operator, bukan otomatis menghapus histori.

Lampiran insiden memakai upload intent 30 menit yang dicakup tenant, actor, dan job/vehicle; maksimal 5 file per laporan, gambar JPEG/PNG/WebP hingga 10 MB, video MP4/WebM hingga 50 MB, total 100 MB per laporan. Server memeriksa MIME, magic byte, ukuran dan SHA-256; upload terverifikasi dihubungkan ke insiden dalam transaksi yang sama dengan insert dan event audit. Lampiran disimpan privat, diunduh melalui endpoint berizin dengan `nosniff` dan `Content-Disposition: attachment`; URL storage tidak pernah dibuka ke client.

## Penghitungan tepat waktu

Stop terlambat jika `window_end_at` telah lewat dan belum ada event completed dengan `occurred_at <= window_end_at`. Jika tanpa jendela waktu, jangan mengklaim keterlambatan stop; job dapat memakai deadline tersendiri hanya bila kolom itu ditambahkan melalui perubahan spesifikasi. Data GPS kosong tidak berarti stop gagal.

## Konkurensi

Semua transisi ditulis lewat transaksi database: lock job/assignment/trip terkait (`SELECT ... FOR UPDATE`), validasi state dan actor, tulis event, ubah snapshot status, commit, lalu publish WebSocket. Uji dua request `start-trip` dan dua `complete stop` bersamaan. Partial unique index menjadi pagar terakhir terhadap race. Jangan memanggil WhatsApp dalam transaksi database yang terbuka.

## Tabel transisi yang menjadi sumber implementasi

| Entity | Dari | Aksi / ke | Prasyarat dan efek |
| --- | --- | --- | --- |
| Job | draft | schedule → scheduled | Pickup pertama dan minimal satu dropoff valid; version increment. |
| Job | scheduled | start trip → in_progress | Assignment accepted, trip berhasil dibuat. |
| Job | in_progress | final stop completed → completed | Semua stop completed; set `completed_at`. |
| Assignment | assigned | accept → accepted | Hanya driver pemilik aktif. |
| Assignment | assigned | reject → rejected | Reason wajib; job tetap scheduled. |
| Assignment | accepted | start → in_progress | Trip unik; job in_progress. |
| Assignment | in_progress | end normal → completed | Semua stop completed. |
| Assignment | assigned/accepted/in_progress | cancel/abort → canceled | Reason + audit; trip open diakhiri `aborted` sebelum reassign. |
| Stop | pending/failed | arrive → arrived | Trip aktif pada job dan driver owner. |
| Stop | arrived | complete → completed | Proof wajib untuk dropoff; event unik. |
| Stop | arrived | fail → failed | Failure reason wajib, retry diperbolehkan. |
| Incident | open | ack → acknowledged | Actor operator/admin dan event audit. |
| Incident | acknowledged | resolve → resolved | Note wajib, resolved_at set. |
| Incident | resolved | reopen → open | Alasan wajib, resolved_at null, event baru. |

Tugas canceled tidak menerima assignment/trip baru; job completed terminal. Aksi cancel job in_progress belum MVP; gunakan abort trip dan operasi korektif berjejak, lalu spesifikasi perubahan jika ingin cancel. Driver yang menolak assignment tidak otomatis menutup job. Stop yang failed bukan job terminal; operator dapat memutuskan retry atau abort dengan insiden.

## Kontrak peristiwa dan outbox

Setelah transaksi commit, WebSocket/queue event membawa ID, org, tipe, versi/timestamp; konsumen memuat state dari DB bila perlu. Untuk reliabilitas tinggi, tambahkan transactional outbox table di migrasi berikutnya; pada MVP demo, publish setelah commit dengan mekanisme retry dan polling fallback, serta catat kemungkinan event hilang. UI refresh snapshot setelah reconnect. Jangan mengirim event sebelum commit.

## Provider WAHA dan AI

Sesi WAHA harus berstatus `WORKING` setelah pemilik memindai QR sebelum API mengirim dokumen. Respons `/api/sendFile` dengan message ID mengubah delivery ke `submitted`; timeout/5xx/ID hilang menjadi `uncertain` agar tidak diulang tanpa rekonsiliasi. Webhook HMAC `message.ack` mengubah status secara monoton (`submitted -> sent -> delivered -> read`) dan menulis `report_delivery_events` pada transaksi yang sama. `ERROR` boleh menandai `failed` sebelum status delivered/read, tetapi acknowledgement lebih akhir dapat memperbaikinya.

Pada menu Koneksi AI & WhatsApp Admin FleetOps, tombol hubungkan membuat sesi `default` yang belum ada, memulai sesi `STOPPED`, atau restart sesi `FAILED`. Status `SCAN_QR_CODE` menampilkan QR baru secara berkala; pemilik memindainya dari WhatsApp > Perangkat tertaut. Setelah `WORKING`, QR disembunyikan. Hanya Admin organisasi yang ditetapkan pada konfigurasi deployment dapat menjalankan alur ini.

Perubahan nomor anggota oleh Admin mengakhiri persetujuan WA untuk nomor lama dalam transaksi. Pengiriman manual menolak target yang tidak aktif, belum opt-in, atau nomor profilnya berbeda dari nomor izin, lalu hanya membuat satu delivery untuk target tersebut. Run manual default menggunakan snapshot hari lokal berjalan; run otomatis tetap memakai hari sebelumnya.

Konfigurasi AI: Admin membuat/mengganti key terenkripsi, memilih satu provider aktif, dan dapat menguji koneksi. Permintaan asisten/analisis mengambil organisasi dari membership sesi; rate limit per membership dan satu panggilan provider per request. Tidak ada state tugas/armada yang diubah oleh jawaban AI.
