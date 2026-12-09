# Satu alur uji manual untuk empat role

Gunakan [FleetOps produksi](https://vestigium-fleetops.vercel.app). Jalankan semua langkah pada hari lokal **Asia/Jakarta** yang sama agar tugas selesai dan insiden masuk ke laporan manual hari ini. Catat nomor referensi tugas dan waktu setiap langkah. Akun uji yang sudah ada:

| Role | Akun | Tanggung jawab dalam alur |
| --- | --- | --- |
| Admin | `admin@nusantara.demo` | Periksa koneksi WhatsApp dan persetujuan penerima. |
| Operator | `operator@nusantara.demo` | Buat tugas, alokasikan armada, tangani insiden, kirim laporan. |
| Driver | `driver@nusantara.demo` (Driver Utama) | Terima tugas, jalankan trip, lapor insiden, selesaikan stop. |
| Viewer | `viewer@nusantara.demo` | Pantau perubahan dan baca PDF tanpa aksi tulis. |

Gunakan sandi akun yang telah diberikan melalui saluran aman; sandi tidak ditulis di dokumen ini. Gunakan profil browser terpisah atau keluar sebelum masuk sebagai role lain. Jangan memakai alamat rumah, nomor pribadi, atau foto orang lain sebagai data uji.

## Persiapan

1. Sediakan ponsel untuk akun Driver dan aktifkan izin lokasi pada browser HTTPS. Ponsel harus berada di lokasi publik yang aman. Pilih dua titik nyata yang dapat dijangkau, sekitar 30–80 meter terpisah; GPS Driver harus berada dalam radius **100 meter** dari titik yang akan ditandai tiba dan akurasi harus **50 meter atau lebih baik**. Jika ingin menyelesaikan tanpa berjalan, pilih kedua titik masih dalam radius 100 meter dari posisi ponsel. Gunakan foto benda/label bertuliskan `SIMULASI` sebagai bukti dropoff.
2. Pastikan Driver Utama dan armada yang akan dipilih tidak sedang menjalankan tugas lain. Pada pemeriksaan awal, Driver Utama belum memiliki tugas dan `BIKE-01` berstatus available. Bila status berubah, pilih driver dan armada lain yang tersedia.
3. Catat referensi unik, misalnya `SIM-20261209-01` (sesuaikan tanggal dan nomor agar belum pernah digunakan). Judul: `SIMULASI QA pengiriman satu paket`. Muatan: `1 paket kosong bertanda SIMULASI`.

## Langkah dan hasil yang diharapkan

| Urutan | Role dan menu | Aksi manual | Hasil yang harus diperiksa |
| --- | --- | --- | --- |
| 1 | Admin → **Koneksi AI & WhatsApp** | Pastikan status WhatsApp `WORKING` dan nomor pengirim terlihat. Di **Pengguna & Akses**, periksa Siti Rahma masih menjadi penerima yang setuju dengan empat digit akhir `4300`. | Status koneksi dan identitas pengirim terlihat; nomor Siti cocok dan izin aktif. Bila belum aktif, perbaiki sebelum langkah pengiriman. Jangan membuat ulang izin tanpa persetujuan penerima. |
| 2 | Operator → **Tugas & Job** → **Buat Penugasan Rute Baru** | Isi referensi/judul di atas, tanggal hari ini, lalu tambah **+Pickup** dan **+Dropoff**. Pilih posisi masing-masing pada peta dekat lokasi ponsel Driver; isi alamat/label lokasi yang benar. Alokasikan **Driver Utama** dan **BIKE-01** jika masih tersedia. Klik **Simpan & Jadwalkan Tugas**. | Tugas berstatus `scheduled`, dua stop berurutan, assignment menampilkan driver dan armada yang dipilih. Bila alokasi gagal karena konflik, jangan buat duplikat tugas; buka detail tugas dan pilih resource yang tersedia. |
| 3 | Viewer → **Tugas & Job** dan **Peta Armada** | Temukan referensi yang baru dibuat. Lihat pickup #1, dropoff #2, dan garis penghubung. Buka detail tugas. | Viewer dapat membaca, tetapi tidak melihat tombol tambah/edit/hapus/assign. Peta menunjukkan garis lurus per tugas; pembaruan dari tab lain muncul segera atau dari perangkat lain sekitar 10 detik saat halaman aktif. |
| 4 | Driver pada ponsel → **Tugas Saya** | Buka tugas tersebut, klik **Terima Tugas**, lalu **Mulai Perjalanan**. Di **Trip Aktif**, izinkan lokasi dan tunggu GPS diterima server. | Assignment menjadi `in_progress`; waktu GPS dan akurasi terlihat. GPS dapat berhenti diperbarui jika aplikasi di latar belakang atau layar terkunci, jadi biarkan halaman aktif. |
| 5 | Driver → **Trip Aktif** | Saat berada dalam radius pickup #1, klik **Saya Tiba di Lokasi**, konfirmasi, lalu **Selesaikan Stop**. Foto pickup opsional. | Stop #1 menjadi `completed`, dan stop #2 menjadi tujuan berikutnya. Jika muncul `GPS_REQUIRED`, `GPS_STALE`, `GPS_INACCURATE`, atau `OUTSIDE_STOP_RADIUS`, tunggu titik GPS baru atau pindah ke lokasi yang tepat; jangan mengubah data GPS untuk melewati validasi. |
| 6 | Driver → **Laporkan Kendala** dari trip | Pilih tugas yang sama, tipe **Lainnya**, detail `Antrean bongkar muat`, keparahan **Rendah**. Deskripsi: `SIMULASI: antrean bongkar muat sekitar lima menit; barang aman dan perjalanan dilanjutkan.` Kirim laporan. | Insiden baru berstatus `open` muncul di **Insiden Saya** dan pada akun Operator. |
| 7 | Operator → **Insiden** | Buka insiden referensi tugas, tulis catatan `SIMULASI: operator menerima laporan dan mengonfirmasi barang aman`, klik **Terima insiden**. Setelah Driver lanjut, isi catatan penyelesaian dan klik **Selesaikan insiden**. | Status berubah `open → acknowledged → resolved`; riwayat tindakan memuat pelaku, waktu, dan catatan. |
| 8 | Driver → **Trip Aktif** | Di dropoff #2, tunggu GPS valid, klik **Saya Tiba di Lokasi** lalu **Selesaikan Stop**. Unggah foto bukti `SIMULASI` (JPEG/PNG/WebP maksimal 10 MB), isi nama penerima fiktif yang jelas, konfirmasi. Setelah semua stop selesai, klik **Akhiri Perjalanan** → **Selesai Normal**. | Stop #2 dan tugas menjadi `completed`; trip berakhir normal. Foto bukti tetap privat. |
| 9 | Operator → **Tugas & Job**, **Ringkasan**, **Laporan** | Pastikan referensi berstatus `completed`, lalu pada jadwal **Laporan Harian Pagi** pilih hanya **Siti Rahma** dengan akhiran nomor `4300` dan klik **Kirim PDF + WA** sekali. Konfirmasi pengiriman nyata. Di riwayat, buka PDF dan periksa tanggal hari ini, tugas selesai, dan insiden. | Satu run dan satu delivery untuk penerima terpilih. Ringkasan WA dan PDF berasal dari snapshot yang sama. Status `submitted` berarti diajukan ke provider, belum berarti diterima; gunakan **Perbarui WA** untuk memeriksa status tanpa mengirim ulang. |
| 10 | Viewer → **Ringkasan**, **Tugas & Job**, **Insiden**, **Laporan** | Pastikan tugas selesai, insiden resolved, dan PDF run baru dapat dibuka. | Angka/rincian cocok dengan Operator; Viewer tidak dapat mengubah tugas, menindak insiden, atau mengirim laporan. Tugas yang sudah selesai tidak lagi muncul sebagai rute aktif di peta. |

## Catatan uji

- Pengiriman pada langkah 9 memakai WhatsApp nyata ke satu penerima yang sudah menyetujui. Jika status provider tidak pasti, **jangan tekan kirim ulang** sebelum rekonsiliasi status.
- Jangan mengandalkan tombol titik GPS simulasi pada halaman trip: koordinat yang dibuat acak dan dapat berada di luar radius stop. Validasi kedatangan tetap memakai titik terbaru yang diterima server, akurasi maksimal 50 meter, dan radius maksimal 100 meter.
- Koneksi AI dapat diuji terpisah oleh Admin di **Koneksi AI & WhatsApp**. HTTP 401 dari provider AI tidak mengubah hasil uji tugas, insiden, dan laporan.
- Bila alur terhenti, catat referensi tugas, role, menu, waktu, dan pesan kesalahan yang muncul; jangan sertakan sandi, API key, atau foto privat dalam laporan bug.
