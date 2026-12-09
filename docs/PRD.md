# PRD — FleetOps PWA: Operasi Armada dan Pelaporan

**Versi:** 1.0, 14 November 2026. **Pemilik produk:** portofolio kandidat backend/full-stack. **Target:** demo yang dapat diuji untuk perusahaan logistik/layanan lapangan skala kecil–menengah. **Bukan:** klaim produk komersial siap produksi atau integrasi WhatsApp yang sudah disetujui.

## 1. Latar masalah dan tujuan

Koordinasi tugas kendaraan biasanya tersebar di spreadsheet dan chat. Operator sulit melihat siapa menangani tujuan mana, apakah perjalanan masih berjalan, kapan GPS terakhir diterima, serta bukti pekerjaan. Manajer perlu ringkasan pagi yang konsisten dan bisa ditelusuri ke sumber. Produk menyatukan tugas, penugasan, trip, bukti stop, insiden, inspeksi, dan laporan. Sasaran portofolio ialah memperlihatkan desain transaksi, geospasial, keamanan organisasi dan integrasi asynchronous secara nyata.

## 2. Persona dan pekerjaan utama

| Persona | Keputusan yang diambil | Kebutuhan layar | Batas |
| --- | --- | --- | --- |
| Admin | Siapa anggota dan penerima laporan? | Users, roles, armada, pengaturan laporan. | Hanya organisasi aktifnya. |
| Operator/dispatcher | Tugas mana belum ditangani atau bermasalah? | Antrean, peta marker + umur GPS, trip, insiden. | Dapat membuat/menugaskan tugas; tidak mengelola admin. |
| Driver | Tugas apa dan bukti apa yang harus dikirim? | PWA mobile: daftar tugas, start, check-in, foto, end. | Hanya assignment miliknya. |
| Viewer/manajer | Bagaimana kinerja dan pengecualian? | Ringkasan, laporan PDF, riwayat, peta baca saja. | Tidak mengubah operasi. |

## 3. Ruang lingkup dan prioritas

| ID | Kebutuhan terukur | Prioritas | Batas perilaku |
| --- | --- | --- | --- |
| FR-01 | Login email/sandi, sesi aman, membership organisasi, empat role. | P0 | Satu sesi memilih satu organisasi; switching harus revalidasi. |
| FR-02 | CRUD kendaraan, pelanggan, job dan stop berurutan disertai deskripsi barang/muatan dari pickup. | P0 | Form job baru mulai tanpa titik; alamat PT baru dicari melalui backend dan hasilnya menjadi pickup #1 setelah operator memeriksa peta, dengan koreksi klik peta saat pencarian tidak cocok. Lokasi pelanggan yang sama dapat dipilih sebagai dropoff. Rute harus dimulai pickup dan memiliki dropoff; CRUD stop tersimpan hanya sebelum trip dan tanpa event. Pelanggan yang telah dipakai job tidak dapat dihapus. Nomor referensi unik/org; operator dapat memilih preset atau mengetik kustom barang pada pickup. Muatan dropoff mengikuti pickup terdekat sebelumnya secara otomatis dan tidak dapat disetel tersendiri. |
| FR-02A | Operator mendaftarkan armada lengkap lewat halaman khusus, termasuk foto privat dan titik pool awal pilihan peta. | P0 | Setelah simpan, kendaraan langsung `available` pada organisasi sesi dan tampil di daftar/detail. Profil opsional menjaga armada lama. Nama dan koordinat pool tersimpan di server; Admin/Operator/Viewer organisasi melihat titik yang sama, Driver hanya pada tugas armada yang ditugaskan kepadanya. Titik pool diberi label statis, bukan GPS. Foto utama tampil di daftar; foto disimpan ulang tanpa EXIF. Tidak ada approval. |
| FR-03 | Operator assign/reassign driver + kendaraan; driver accept/reject. | P0 | Hanya kendaraan `available` dapat dialokasikan; satu assignment aktif/job, satu trip terbuka/driver/kendaraan. |
| FR-04 | Driver start/end trip; PWA kirim GPS foreground dan antrean offline. | P0 | Tampilkan umur, akurasi dan gap; tidak menjanjikan background tracking. |
| FR-05 | Arrival dan completion/failure per stop dengan alasan dan bukti foto. | P0 | Event idempotent; foto privat; failure dapat dicoba ulang. Arrival diverifikasi API dari titik GPS trip yang telah diterima server (segar, akurat, dalam radius stop). |
| FR-06 | Dashboard peta + status job, trip, insiden dan data stale. | P0 | Marker selalu bertimestamp dan status kepercayaan. |
| FR-07 | Jadwal hari ISO, jam lokal, IANA timezone, penerima; PDF + WA template. | P1 | Hasil periode kalender sebelumnya; sender provider bisa mock. |
| FR-08 | Insiden manual/otomatis, ack, resolve, history. | P1 | Driver memiliki sidebar daftar dan halaman detail insiden miliknya; operator memiliki halaman detail penuh dengan armada dari assignment saat laporan, lampiran, dan audit. Perubahan state punya event audit. Driver memilih tipe kendala dari daftar preset atau mengetik label sendiri (`type_detail`, wajib bila tipe manual); nilai divalidasi di FE, kontrak API, dan backend. |
| FR-09 | Geofence polygon dan event enter/exit dari titik GPS diterima. | P2 | Dedupe dan toleransi jitter; bukan sumber lokasi baru. |
| FR-10 | Form inspeksi dan rencana perawatan berbasis tanggal/odometer manual. | P2 | Tidak mengklaim diagnostik kendaraan otomatis. |

## 4. Alur pengguna ujung ke ujung

1. Admin membuat organisasi demo, anggota aktif, kendaraan dan izin penerima WA.
2. Operator membuat job dengan stop berurutan dan waktu tujuan; menjadwalkan lalu assign driver dan kendaraan tersedia.
3. Driver menerima dan mulai trip di PWA. Setelah izin geolocation, aplikasi mengirim titik berkala saat aktif. Jika offline, titik disimpan lokal dan dikirim ulang dengan `sample_id` sama.
4. Driver tiba di stop, menyelesaikan dengan bukti atau mencatat failure dengan alasan. Operator melihat perubahan dan membuka/menyelesaikan insiden.
5. Worker mengevaluasi jadwal. Untuk hari terpilih pada pukul lokal, worker membuat satu run per occurrence, menghitung periode kemarin, menghasilkan snapshot/PDF, lalu satu delivery per penerima opt-in. Dashboard menampilkan status provider, termasuk `uncertain`.

## 5. Definisi keberhasilan dan acceptance demo

- **A1**: dua admin org berbeda tidak dapat melihat/mengubah ID job, trip, report dan berkas org lain, bahkan dengan URL diketahui (404/403 sesuai kontrak).
- **A2**: dua permintaan assign serentak untuk satu job menghasilkan tepat satu assignment aktif; request kalah memberi 409.
- **A3**: start trip ganda/dua kendaraan yang sama ditolak oleh partial unique index; driver lain tidak dapat mengirim titik ke trip.
- **A4**: upload ulang sample/event ID yang sama tidak menambah baris atau side effect.
- **A5**: saat PWA ditutup atau izin ditolak, UI mengatakan GPS tidak tersedia/stale; data lama tidak tampak live.
- **A6**: jadwal Senin 09.00 Asia/Jakarta menghasilkan periode Minggu 00.00–Senin 00.00 lokal, disimpan UTC; PDF dan WA memakai snapshot sama.
- **A7**: eksekusi worker dua kali untuk occurrence sama menghasilkan satu `report_run`; satu record delivery/penerima. Provider `uncertain` tidak dikirim otomatis lagi.
- **A8**: laporan PDF bisa diunduh hanya setelah auth dan cek organisasi, dengan label coverage/ketidaklengkapan data.

## 6. KPI produk dan definisi pengukuran

| KPI | Rumus | Interpretasi |
| --- | --- | --- |
| Completion rate | job completed / job due dalam periode, per org | N/A bila penyebut 0; bukan semua job yang baru dibuat. |
| On-time stop rate | completed dengan waktu event <= `window_end_at` / completed stop dengan deadline | Jangan menghitung stop tanpa deadline. |
| GPS freshness | trip aktif dengan latest `received_at` <= threshold / trip aktif | Belum pernah kirim masuk kelompok unknown, bukan fresh. |
| Evidence coverage | final stop event dengan proof / final stop event yang mewajibkan proof | Simpan kebijakan proof per tipe, jangan ubah histori. |
| Report delivery | delivered / recipient opt-in target occurrence | Submitted bukan delivered. |

## 7. NFR dan batas operasional

- HTTPS wajib di luar localhost; cookie HttpOnly/Secure/SameSite; password hash adaptif; per-route rate limit; audit aksi penting.
- Semua waktu kejadian `timestamptz` UTC; jadwal menyimpan zona IANA dan jam lokal. Navigasi pengguna menampilkan zona eksplisit.
- Poin GPS immutable; index `(trip_id,captured_at)`; retensi lokasi konfigurabel dan diterapkan via job maintenance setelah kebutuhan bisnis diputuskan.
- Upload foto PDF ke storage privat, akses lewat endpoint yang memverifikasi scope. Log tidak mengandung token, nomor lengkap atau koordinat rinci tanpa kebutuhan.
- UI mobile memuat status offline, antrean pending dan tombol izin; keyboard dan kontras digunakan untuk tugas inti.
- Target performa awal untuk demo: halaman dashboard 20 kendaraan <3 detik pada mesin pengujian yang didokumentasikan; ingest 100 titik berurutan tanpa duplikasi. Ini kriteria uji demo, bukan SLA produksi.

## 8. Di luar ruang lingkup MVP

Pelacakan saat aplikasi ditutup, route optimization, integrasi perangkat GPS/OBD, penentuan lokasi anti-spoof, tarif/billing, ETA trafik, chat driver, pembayaran dan pelacakan pelanggan publik. P2 dapat dikerjakan setelah P0/P1 stabil. Setiap tambahan harus punya FR, tabel/API/izin/tes baru.

## Ekstensi demo: WhatsApp nyata dan asisten AI

Admin organisasi pemilik koneksi dapat memasangkan sesi WAHA Core/GOWS melalui QR pada menu Koneksi AI & WhatsApp untuk uji pengiriman PDF laporan ke penerima yang sudah menyetujui. Admin organisasi lain tidak dapat membaca QR atau mengubah sesi bersama. Status `submitted` berasal dari respons API, sedangkan `sent/delivered/read` hanya dari acknowledgement yang terverifikasi. Jadwal dengan nomor demo fiktif dinonaktifkan sebelum provider nyata dipakai.

Admin dapat menyimpan API key 9Router, OpenRouter, OpenAI, Anthropic, atau DeepSeek per organisasi dan memilih satu provider aktif. Admin/Operator dapat meminta asisten menjelaskan KPI agregat terkini serta menganalisis metrik snapshot laporan. Jawaban AI adalah saran yang perlu diverifikasi manusia; layanan tidak menerima PDF, nama, nomor, atau koordinat dari FleetOps. Key dan rincian biaya provider dikelola pemilik organisasi.
