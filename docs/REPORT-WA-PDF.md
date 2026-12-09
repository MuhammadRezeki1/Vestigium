# Laporan PDF dan WhatsApp otomatis

## Konfigurasi

Admin/Operator membuat jadwal `local_time` (mis. 09:00), `timezone` IANA (mis. Asia/Jakarta), hari ISO Senin=1 sampai Minggu=7, penerima membership berizin, aktif/nonaktif. Tampilkan `nextRunAt` dalam zona pengguna. MVP `period_policy=previous_calendar_day`: laporan Senin 09:00 berisi Minggu 00:00–24:00 lokal. Periode internal disimpan `[period_start_at,period_end_at)` UTC. Mode “sejak laporan terakhir” harus menjadi perubahan spesifikasi tersendiri, tidak disamakan dengan kemarin.

## Template WhatsApp untuk diajukan ke Meta

Jenis: template dengan `HEADER` dokumen (PDF), body berikut, footer identitas organisasi. Variabel aktual harus disesuaikan contoh dan persetujuan template di WhatsApp Manager; kategori akhir ditentukan Meta. File contoh `Laporan_Armada_YYYY-MM-DD.pdf`.

> Yth. Tim Operasional,  
> Berikut laporan pemantauan armada {{1}} tanggal {{2}} untuk periode 00.00–23.59 {{3}}.  
> Kendaraan beroperasi: {{4}} dari {{5}}. Tugas selesai: {{6}}. Tugas terlambat: {{7}}. Jarak terekam: {{8}} km. Perlu perhatian: {{9}}.  
> Rincian aktivitas, bukti, dan kelengkapan data terdapat dalam PDF terlampir. Laporan dibuat otomatis pada {{10}}.  
> Hormat kami, Sistem FleetOps {{1}}.

Jangan menambahkan URL peta publik atau nomor pengemudi ke body WA. Jangan kirim ke nomor tanpa persetujuan. Rujukan: https://whatsappbusiness.com/policy/ dan template media https://whatsappbusiness.com/blog/manage-message-templates-whatsapp-business-api/ .

## Isi PDF

1. **Header**: organisasi, judul, nomor run, tanggal lokal, rentang `[start,end)`, waktu dibuat, label “otomatis”.
2. **Ringkasan**: kendaraan terdaftar/beroperasi, tugas dibuat/selesai/terlambat/gagal, trip dimulai, jarak *terekam*, jumlah insiden terbuka, jumlah kendaraan stale. Definisi konsisten dengan `DATABASE-DICTIONARY.md`.
3. **Grafik**: status tugas dan kendaraan per kategori; grafik kecil sederhana agar PDF tetap terbaca cetak.
4. **Tabel tugas**: reference_no, customer, driver/vehicle, stop count selesai/total, status, deadline stop jika ada, catatan anomali.
5. **Tabel kendaraan**: code, trip count, jarak terekam, waktu GPS terakhir, coverage/label kualitas data.
6. **Perlu perhatian**: tugas belum selesai, gagal, masalah GPS, insiden; jangan klaim keterlambatan bila tidak ada deadline.
7. **Metodologi**: jarak dihitung dari GPS valid yang diterima, bukan odometer; data tidak tersedia ditulis “tidak tersedia”, bukan 0; PWA foreground dapat menghasilkan gap.
8. **Footer**: timestamp dan pagination; detail rute melalui dashboard berizin, bukan tautan publik.

## Pipeline dan status

```mermaid
flowchart TD
    A["Due schedule"] --> B["Klaim report_run unik"]
    B --> C["Agregasi dan snapshot"]
    C --> D["Render PDF privat"]
    D --> E["Kirim template PDF per recipient"]
    E --> F["Webhook status dan retry"]
```

1. Worker cek menit terjadwal dengan zona IANA; `scheduled_for` adalah instant UTC dari jam lokal (`zonedTimeToUtc`), bukan tengah malam; claim DB unik `(schedule_id,scheduled_for)` dengan catch-up window 6 jam. Setelah commit, scheduler memasukkan `runId` ke BullMQ (`report-generation`, concurrency 1). Sweeper mengantre ulang run `queued` atau `generating` yang lease DB-nya kedaluwarsa; worker baru memproses hanya setelah mengambil lease atomik tiga menit dengan heartbeat. Jangan hanya menaruh cron in-memory per jadwal yang hilang saat deploy.
2. Agregasi snapshot yang sama dipakai untuk WA dan PDF. `renderReportPdf()` memakai Chromium Playwright `page.pdf()` dari template HTML/CSS; PDF disimpan privat melalui `OBJECT_STORAGE_PROVIDER=s3` (MinIO/S3) atau `local` (disk privat untuk demo/CI) dan diunduh melalui endpoint terotorisasi. `report_run.status` `queued→generating→generated→completed/partial_failed/failed`; run tetap `generated` selama ada delivery `submitted/sent/uncertain`.
3. Upload media privat ke Cloud API atau gunakan mekanisme media yang sesuai template, kirim tiap recipient dengan `report_deliveries` unik. Buat `report_delivery_attempts` sebelum memanggil provider; simpan `wa_message_id` dan status pada attempt serta snapshot delivery. Status delivery `pending→submitted→sent→delivered/read` atau `failed/uncertain`. Adapter `mock` mencatat payload berlabel simulasi dan hanya menulis `submitted`; ia tidak pernah menulis `delivered`. Adapter `meta` memakai `/media` lalu `/messages`; respons hilang/timeout menjadi `uncertain` dan tidak di-retry otomatis.
4. Webhook status memverifikasi `X-Hub-Signature-256` HMAC-SHA256 atas raw body dengan `WHATSAPP_APP_SECRET`; tanpa signature valid dibalas 401. Event duplikat/tidak berurutan di-update idempotent tanpa mundur dari delivered ke submitted; delivered/read boleh memperbaiki failed, dan run difinalisasi hanya saat tidak ada lagi delivery menunggu.
5. **Keterbatasan exactly once:** bila API menerima pesan tetapi respons jaringan hilang sebelum `wa_message_id` dicatat, jangan retry membabi buta. Tandai `uncertain`, cek status/rekonsiliasi provider atau tindakan operator; DB uniqueness tidak menjamin pesan eksternal sekali saja.
6. Retry pasti gagal memakai backoff dan batas percobaan; error invalid template/nomor/opt-out tidak diulang otomatis. Admin melihat dashboard log dan dapat menguji template ke penerima opt-in.

File PDF/thumbnail tidak disimpan di Git atau URL publik permanen. Berikan unduh melalui endpoint terotorisasi. WA dan PDF memuat data agregat seperlunya. Rujukan render https://playwright.dev/docs/api/class-page#page-pdf dan status media https://www.postman.com/meta/whatsapp-business-platform/overview .

Saat pemroses mati setelah attempt pengiriman berstatus `started` dan sebelum respons provider tersimpan, pemulihan mengubah attempt serta delivery menjadi `uncertain`. Pemroses tidak mengirim ulang otomatis. Snapshot dan PDF yang sudah tersimpan dipakai kembali saat job BullMQ diulang.

Endpoint uji manual mengambil lease DB 10 menit saat membuat run. Bila pemrosesan API gagal, run kembali `queued` agar worker dapat memulihkannya; proses uji yang selesai melepaskan lease setelah status delivery tersimpan.

## Algoritme scheduler yang dapat diulang

Pada setiap tick (mis. setiap menit), worker membaca jadwal aktif dan menghitung occurrence lokal sejak cursor terakhir yang disimpan, maksimal catch-up window konfigurabel. Kunci occurrence disimpan sebagai UTC `scheduled_for` (instant unik); kalkulasi zona IANA menghasilkan tanggal/hari lokal. Jangan menghitung `nextRunAt` dengan menambah 24 jam UTC. Untuk waktu lokal yang hilang akibat daylight saving time, kebijakan awal: geser ke waktu valid pertama sesudah gap; untuk waktu berulang, pilih occurrence lebih awal, tepat satu run per tanggal lokal. Dokumentasikan aturan ini di UI jadwal; uji pada timezone DST walau demo di Asia/Jakarta. Jam server harus tersinkronisasi.

Jadwal yang diedit sesudah occurrence diclaim tidak mengubah snapshot run lama. `report_runs` menyimpan `scheduled_for`, `period_start_at`, `period_end_at`; sebelum render, salin penerima aktif/opt-in ke delivery sehingga perubahan nomor berikutnya tidak memengaruhi pengiriman lama. Jika opt-out terjadi **sebelum panggilan provider**, skip delivery walaupun snapshot ada dan tandai alasan (perlu status `failed` dengan error `RECIPIENT_OPTED_OUT`, tanpa retry). Perubahan periode laporan menjadi migration/spec baru.

## Snapshot JSON dan definisi PDF yang bisa direproduksi

`summary_snapshot` versi pertama memuat `schemaVersion:1`, `organizationId`, `timezone`, `periodStartAt`, `periodEndAt`, `generatedAt`, `metrics`, `jobs[]`, `vehicles[]`, `exceptions[]`, `dataQuality`. Nilai hitungan berasal dari query satu snapshot transaksi read-only/repeatable read atau cut-off konsisten; PDF dan body WA di-render dari JSON ini, bukan menjalankan query ulang. Menampilkan `0` hanya untuk nilai yang benar-benar terukur; `null` → `Tidak tersedia`.

| Bagian PDF | Kolom minimal | Catatan perhitungan |
| --- | --- | --- |
| Sampul/metadata | Nama org, run ID, tanggal periode, timezone, generatedAt | Label DATA SIMULASI bila data simulasi; sufiks seed pada nama organisasi dihilangkan hanya saat presentasi PDF/WA, snapshot tetap utuh. |
| Snapshot lama | Field detail tugas/armada/pengecualian atau hitungan gagal yang belum tersedia | Tampilkan “Tidak tersedia pada snapshot lama”; jangan mengubahnya menjadi nol atau mengarang rincian. |
| Eksekutif | job dibuat, selesai, terlambat terbuka, active vehicles, trips dimulai, insiden | Definisi di kamus data; status pada cut-off. |
| Tugas | referensi, customer, stop selesai/total, driver, kendaraan, deadline, status | Pagination bila tabel panjang. |
| Armada | code, interval trip, GPS terakhir, jarak terekam, coverage | Jarak GPS bukan odometer; stale per cut-off. |
| Pengecualian | overdue/failed stop, insiden belum resolved, GPS unknown/stale | Jangan mengarang alasan keterlambatan. |
| Metodologi | periode `[start,end)`, threshold, titik disaring, gap, sumber data | Nilai N/A dan batas PWA foreground. |

Contoh ringkasan formal WhatsApp untuk **template yang masih perlu disetujui**:

> Yth. Tim Operasional {{1}}, laporan armada untuk {{2}} ({{3}}) telah tersedia. Tugas selesai {{4}}, tugas perlu perhatian {{5}}, kendaraan beroperasi {{6}}, jarak GPS terekam {{7}} km. Rincian dan catatan kelengkapan data terlampir pada PDF. Laporan otomatis dibuat {{8}}. — FleetOps

Header dokumen menggunakan PDF yang diunggah sesuai mekanisme media template Meta, bukan tautan bucket publik. Jika template belum disetujui, `WA_PROVIDER=mock` mencatat payload dan tidak mengirim ke nomor nyata. Kategori/template final, batas variabel, persetujuan, serta media harus diverifikasi pada akun Meta yang dipakai saat implementasi. Status webhook `sent/delivered/read` bukan sinonim respons submit API.

Alternatif demo nyata `WA_PROVIDER=waha` memakai WAHA Core/GOWS open source. API/worker memeriksa sesi `WORKING`, mengirim PDF privat sebagai base64 ke `/api/sendFile` melalui jaringan privat Railway, lalu menyimpan ID respons sebagai `submitted`. Sesi WhatsApp dipasangkan dengan QR oleh pemilik akun; data sesi persisten di volume privat. Webhook `message.ack` ber-HMAC SHA-512 memetakan `SERVER → sent`, `DEVICE → delivered`, `READ/PLAYED → read`, `ERROR → failed`. Respons submit tidak dianggap terkirim. Nomor penerima memerlukan persetujuan dan jadwal demo dengan nomor fiktif harus dinonaktifkan sebelum provider nyata diaktifkan. Karena WAHA memakai protokol WhatsApp Web, gunakan hanya untuk pengujian terkendali dan tinjau kebijakan akun sebelum operasional rutin.

QR pairing tersedia langsung di menu Koneksi AI & WhatsApp Admin FleetOps melalui API server yang memanggil WAHA pada jaringan privat. Hanya Admin organisasi yang diikat oleh `WAHA_MANAGER_ORG_ID` boleh meminta status, memulai ulang, dan membaca QR. Dashboard WAHA tetap dapat dipakai untuk diagnosis layanan, tetapi bukan langkah pairing utama pengguna FleetOps.

Saat sesi `WORKING`, menu Admin menampilkan nomor pengirim dari metadata sesi WAHA. Key WAHA tidak ditampilkan. Caption WAHA memakai format tebal WhatsApp untuk judul, periode, ringkasan, tugas selesai, insiden terbuka, perhatian, dan kualitas GPS; angka dan detail diambil dari `summary_snapshot` yang juga dipakai merender PDF. Tugas yang selesai dalam periode disertakan pada tabel PDF walau tanggal rencananya lebih awal; metrik tugas dibuat tetap dihitung dari waktu pembuatan yang sebenarnya. Pada run manual hari berjalan, deadline hanya dianggap terlambat bila sudah lewat saat snapshot dibuat. Adapter menyalakan presence `typing` secara singkat sebelum `/api/sendFile` dan mematikannya setelah submit; presence opsional dan bukan bukti pesan terkirim. Tidak ada klaim untuk menghindari deteksi otomatis platform.

Kartu PDF "Tugas Selesai" menampilkan jumlah selesai dan jumlah tugas baru sebagai dua metrik terpisah. Penyelesaian tugas yang dibuat atau direncanakan pada hari lain tidak dijadikan rasio terhadap tugas baru hari ini. Label waktu pembuatan PDF netral sehingga berlaku untuk run otomatis dan manual.

Pengiriman manual dari halaman Laporan memilih tepat satu penerima yang telah opt-in. Periode default `today` memuat hari lokal berjalan hingga snapshot dibuat agar operator dapat menguji tugas/insiden terkini; `previous_day` tersedia untuk pemeriksaan periode harian reguler. Jadwal otomatis tetap memakai hari kalender sebelumnya dalam zona IANA. PDF dan caption selalu berasal dari snapshot run yang sama; `submitted` tetap belum berarti `delivered`.

ACK WAHA dapat tiba sebelum ID respons `/api/sendFile` tersimpan pada delivery. Sesudah submit manual, API mencoba membaca status pesan berdasarkan ID tanpa mengunduh media. Tombol **Perbarui WA** pada riwayat mengulang pembacaan status itu untuk delivery yang masih ambigu, dengan verifikasi tenant, ID pesan, `fromMe`, dan transisi status monoton dalam transaksi. Pembacaan status tidak mengirim pesan ulang.

## Penanganan kegagalan yang eksplisit

| Tahap | Kegagalan | Tindakan |
| --- | --- | --- |
| Klaim run | DB/Redis tidak tersedia | Tick berikut melakukan catch-up dalam window; alert backlog. |
| Agregasi | Query gagal | `run.failed`, simpan error aman; retry render boleh tanpa delivery jika belum dibuat. |
| Render/upload PDF | File gagal/bucket tidak tersedia | Run failed, tidak kirim WA tanpa dokumen. |
| Submit WA | 4xx nomor/template/opt-out | failed permanen, minta operator perbaiki. |
| Submit WA | 429/5xx yang pasti tidak diterima | retry eksponensial + jitter, batas 3 kali awal. |
| Submit WA | Timeout/response hilang | uncertain; blok auto retry, rekonsiliasi manual/provider. |
| Webhook | Duplikat/out of order | Cocokkan `wa_message_id`, abaikan regress; simpan audit. |

Run `completed` hanya bila semua delivery tercatat minimal `submitted`? Untuk metrik lebih jujur, definisikan `completed` bila semua delivery telah mencapai status final `delivered/read` atau kegagalan final yang ditangani; `partial_failed` bila campuran keberhasilan final dan failed, `failed` bila semua failed atau PDF gagal. Karena webhook dapat terlambat, run `generated` tetap sampai delivery final atau timeout rekonsiliasi; dashboard menampilkan submitted/pending secara terpisah. Jangan mengganti `generated` menjadi `completed` segera setelah API mengembalikan message ID.
