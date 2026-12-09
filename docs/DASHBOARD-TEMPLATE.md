# Template dashboard dan spesifikasi UI

## Sumber visual

Pakai **shadcn/ui `dashboard-01`**, sumber https://ui.shadcn.com/blocks/dashboard, preview https://ui.shadcn.com/view/new-york-v4/dashboard-01. Blok resmi menyertakan sidebar, chart, summary cards, dan data table. Repositori https://github.com/shadcn-ui/ui berlisensi MIT. Setelah membuat proyek Next.js dan menyiapkan shadcn, jalankan `npx shadcn add dashboard-01` di `apps/web`. Komponen hasil instalasi adalah kode awal yang dimodifikasi langsung.

## Adaptasi blok

| Komponen `dashboard-01` | Ganti dengan |
| --- | --- |
| `app-sidebar` | Kelompok Pemantauan, Operasional, Analisis & Laporan, Administrasi menurut role; sidebar desktop penuh 20rem. Portal Driver dikelompokkan menurut Ringkasan, Pekerjaan, Kendala, Akun. |
| `section-cards` | Tugas hari ini, selesai, terlambat, kendaraan stale, insiden belum selesai. |
| `chart-area-interactive` | Tugas selesai per hari dan alasan gagal; label rentang tanggal. |
| `data-table` | Tugas perlu tindakan, status, deadline, kendaraan/pengemudi. |
| `site-header` | Org aktif, koneksi live/putus, timezone, akun. |

## Halaman operator

1. **Ringkasan (`/dashboard`)**: kartu KPI, grafik 7/30 hari, tugas terlambat, insiden. Tiap angka dapat diklik menuju daftar yang difilter.
2. **Peta (`/map`)**: peta MapLibre sekitar 70% lebar; panel kendaraan dan semua stop job aktif 30%; cari/filter; marker kendaraan dengan status GPS serta cap waktu diterima, marker stop dengan detail job/pelanggan/pengemudi/armada. Warna stop sama dengan driver: pickup biru, dropoff jingga, tiba ungu, selesai hijau, gagal merah; selalu sediakan teks/ikon, bukan warna saja.
3. **Tugas (`/jobs`)**: tabel dengan filter status/tanggal/pelanggan; form baru tanpa titik default, buat pickup pertama lalu dropoff, pilih atau tambah pelanggan berlokasi, assign/reassign hanya kendaraan available; detail berupa timeline stop dan trip.
4. **Kendaraan (`/vehicles`)**: identitas kendaraan, penugasan berjalan, status inspeksi/servis dan riwayat.
5. **Insiden (`/incidents`, `/incidents/[id]`)**: daftar prioritas dan halaman detail penuh untuk armada, penugasan, lampiran, audit, serta aksi acknowledge/resolve dan catatan. Driver memakai sidebar `/my-incidents` dan detail `/my-incidents/[id]` untuk laporan miliknya.
6. **Laporan (`/reports`)**: jadwal hari dan jam, IANA timezone, daftar penerima opt-in, preview PDF/WA, next run, log delivery, unduh PDF via URL bertanda tangan sementara.
7. **Pengguna & Akses (`/settings`)**: daftar anggota dan izin menerima laporan WhatsApp; tambah pengguna berada di halaman `/users/new`. **Koneksi AI & WhatsApp (`/integrations`)**: Admin mengatur provider dan memindai QR WAHA; QR disembunyikan setelah `WORKING`. Hanya aksi yang menyimpan, mengubah, menghapus, atau mengirim laporan, perubahan status pekerjaan, serta keluar dari akun yang meminta konfirmasi Ya/Tidak lewat dialog bersama di tengah layar. Tombol navigasi, filter, segarkan, buka/tutup panel, dan tutup notifikasi bekerja langsung. Form submit dilindungi secara umum; aksi mutasi tanpa submit memakai `data-confirm-action`. Dialog lama berbasis `useConfirm` tetap menangani aksi khusus tanpa konfirmasi ganda. Halaman login dan tombol di dalam dialog tidak meminta konfirmasi ulang.

Nomor anggota diedit langsung pada baris Pengguna & Akses oleh Admin. Setelah simpan nomor, Admin mencatat ulang izin penerima yang telah menyetujui. Integrasi menampilkan nomor pengirim WAHA saat `WORKING` serta nama provider dan ID model AI aktif tanpa mengungkap API key. Halaman Laporan menyediakan pilihan satu penerima untuk kirim PDF dan ringkasan WA manual periode hari ini.

Provider AI yang disimpan diberi label "aktif"; label berhasil diuji hanya muncul setelah endpoint uji berhasil pada sesi browser itu. Riwayat laporan menampilkan status WA secara terpisah (`diajukan`, `dikirim`, `diterima`, `dibaca`, `gagal`, atau `perlu rekonsiliasi`) agar operator tidak menyamakan submit API dengan penerimaan di ponsel.

## Halaman pengemudi

`/my-jobs` menampilkan tugas miliknya saja. Detail memberi aksi terima/tolak, mulai trip, tiba, selesai/gagal, unggah bukti, akhiri trip. `/trip` menampilkan status izin GPS, koneksi, terakhir berhasil dikirim, jumlah titik tertunda, dan tombol selesai. Saat tab tersembunyi tampilkan pesan bahwa pembaruan lokasi dapat terhenti; jangan munculkan label live jika sudah stale.

## Empty, loading, dan error state

- Kosong: “Belum ada tugas untuk hari ini”; CTA sesuai role.
- GPS ditolak: banner izin lokasi dan tombol coba lagi; tugas serta marker stop tetap terlihat, sementara verifikasi kedatangan tetap memerlukan GPS segar yang diterima server.
- Offline: banner serta jumlah perubahan/bukti yang antre; tampilkan status sinkronisasi.
- PDF gagal: tampilkan run id, waktu, error aman, aksi retry role operator.
- Screen reader: label status, focus visible, tabel berjudul, dialog punya fokus yang kembali ke pemicu.

## Data dan peta

Peta menggunakan provider tile yang izinnya sesuai; tampilkan atribusi dan batasi zoom sesuai `maxzoom` provider (OSM standar maksimal zoom 19). Tangani kegagalan tile sebagai status peta/offline yang terlihat, bukan error UI tak tertangani. Jangan memakai `demotiles.maplibre.org` sebagai sumber produksi; server tile OSM publik tetap best effort dan bukan tile provider produksi. Foto bukti memakai thumbnail privat; data contoh dalam template resmi harus diganti dataset demo yang jelas ditandai.

## Wireframe perilaku per bagian (teks sebagai kontrak UI)

**Desktop 1440px:** sidebar 240px; header tinggi sekitar 64px; konten maksimum lebar 1600px. Ringkasan: empat kartu di baris pertama, grafik 2/3 dan panel perhatian 1/3, tabel full width. Peta: toolbar filter di atas, peta 2/3 dan list kendaraan 1/3. **Tablet:** sidebar menjadi drawer, panel peta dapat dilipat. **Mobile driver:** navigasi bawah/atas sederhana, tombol primary minimal 44px, jangan menampilkan tabel operator yang diperkecil.

| Layar | Komponen inti | State dan tindakan |
| --- | --- | --- |
| `/dashboard` | KPI, grafik status tugas, daftar attention | Empty, loading skeleton, error retry; klik angka buka daftar terfilter. |
| `/map` | MapLibre, legenda, search/filter, panel kendaraan | Fresh/stale/never seen; klik marker membuka trip/job. |
| `/jobs` | Data table + filter + create dialog/wizard | Draft → scheduled; konflik versi ditampilkan. |
| `/jobs/[id]` | Timeline stop, assignment, proof, incident | Driver info dibatasi role; audit event. |
| `/reports` | Schedule editor, nextRun, run table, preview | Set hari 1–7, jam HH:mm, zona, opt-in; PDF via endpoint. |
| `/my-jobs/[id]` | Stepper stop, actions besar, upload | Cegah tindakan saat offline yang tak bisa disinkronisasi aman; tampil pending. |
| `/trip` | GPS permission, umur lokasi, offline queue | Trip active/ended, batch retry, label foreground. |

**Definisi chart:** bar chart tujuh hari menunjukkan job selesai menurut `completed_at` lokal; stacked bar status job pada cut-off menurut status; line coverage GPS hanya jika ada data cukup. Label wajib menunjukkan periode, timezone, penyebut, dan arti `N/A`. Chart tidak menyimpulkan penyebab keterlambatan dari koordinat semata. Lihat `DATABASE-DICTIONARY.md` untuk rumus.

## Token desain dan aksesibilitas

Implementasi ringkasan memakai grafik area tujuh hari dari event job dibuat, job selesai, dan insiden dilaporkan dalam tanggal lokal organisasi. Hari kosong bernilai nol. Snapshot diperbarui setiap 20 detik selama halaman terbuka, dengan waktu pembaruan dan timezone terlihat. Animasi Recharts mengikuti preferensi reduced motion. Peta armada menggambar garis kontras tersendiri untuk setiap pasangan stop berurutan dalam satu job menurut `sequenceNo`; stop tanpa koordinat memutus garis. Garis ini lurus, bukan rute jalan. Peta membaca ulang snapshot paling lama setiap 10 detik saat tab aktif, langsung saat tab kembali terlihat, dan segera ketika job/stop diubah pada tab lain dalam browser yang sama. Pembaruan tidak mengubah viewport yang sedang dipilih pengguna. Detail job memakai dua tab, rincian dan peta lebar penuh; Viewer hanya membaca. Halaman laporan Viewer hanya menampilkan riwayat dan PDF.

Gunakan token CSS shadcn, kontras teks minimal WCAG yang relevan, fokus keyboard terlihat. Status tidak disampaikan lewat warna saja: teks “Aktif 2 menit lalu”, “Stale 18 menit”, “Belum ada GPS”, beserta ikon. Tabel menggunakan column hide/scroll yang sadar prioritas pada tablet; caption/heading, `aria-live` terbatas untuk notifikasi penting. Dialog edit jadwal menunjukkan `nextRunAt` dalam zona jadwal dan zona browser bila berbeda.

## Instalasi template dan lisensi

Sumber resmi: https://ui.shadcn.com/blocks/dashboard dan preview `dashboard-01`. Dari `apps/web`, inisialisasi shadcn sesuai versi resmi lalu `npx shadcn add dashboard-01`. Audit diff hasil generator, hapus dummy data, sesuaikan route. Peta MapLibre adalah penambahan sendiri. Ikon/chart/data table mengikuti dependensi yang dibawa block saat instalasi; lockfile proyek menjadi sumber versi final, hindari menebak versi paket pada dokumen. Patuhi lisensi pustaka dan ketentuan tile provider dalam deploy.
