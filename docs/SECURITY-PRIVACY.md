# Keamanan dan privasi desain

## Data yang sensitif

Titik lokasi historis, nama/nomor kontak, identitas driver, foto bukti, dan PDF operasional. Pengguna melihat hanya data organisasi dan role-nya; driver hanya tugas/riwayat miliknya. Penerima WA internal harus aktif dan memberi izin. Tampilkan data pribadi seperlunya di pesan WhatsApp.

Foto armada dan nomor rangka/mesin juga data privat organisasi. Endpoint foto memeriksa sesi, role, organisasi, vehicle dan photo ID; URL storage tidak diekspos. Nomor rangka/mesin hanya pada detail Admin/Operator. Upload foto memeriksa signature, decode, animasi, dimensi dan ukuran, lalu menulis ulang WebP tanpa EXIF. Aksi create/foto dicatat di `vehicle_events` dengan actor dan waktu, tanpa isi file atau rahasia.

Titik pool awal adalah data lokasi organisasi. API armada membatasinya ke Admin/Operator/Viewer organisasi sesi; Driver hanya menerima titik pool kendaraan pada assignment job miliknya. Tautan Google Maps dibentuk dari koordinat yang sudah disimpan dan baru dibuka saat pengguna memilihnya. Titik pool tidak boleh ditampilkan sebagai posisi GPS terkini.

## Kontrol teknis

- HTTPS/HSTS di publik; sesi cookie HttpOnly/Secure/SameSite, CSRF token mutasi, rate limit login dan GPS; rotasi session setelah login.
- Tiket WebSocket untuk origin API terpisah dihasilkan hanya dari sesi cookie sah, disimpan di Redis selama 60 detik, dikonsumsi atomik sekali, dan tidak di-cache atau dicatat. Gateway tetap memeriksa sesi serta membership DB saat koneksi.
- Query tenant selalu scoping `organization_id`; FK gabungan mencegah referensi lintas tenant. Uji IDOR pada URL, export PDF, file dan room WebSocket.
- Password Argon2id; rahasia via environment/secret manager. Tidak log header Authorization, cookie, password, token WA atau URL upload bertanda tangan.
- Foto/PDF di bucket privat; akses melalui URL singkat setelah cek role/tenant, validasi MIME dengan file sniffing, batas ukuran, checksum, sanitasi nama file, dan proses antimalware bila diperlukan.
- Lampiran insiden hanya JPEG/PNG/WebP/MP4/WebM, magic byte harus sesuai deklarasi, batas ukuran dan checksum diverifikasi, upload intent terikat tenant + actor + job/vehicle dan kedaluwarsa setelah 30 menit. CORS/CSRF dijalankan sebelum parser byte mentah agar mutasi lintas-origin ditolak sebelum payload besar dibaca; status upload dikunci saat penyimpanan untuk mencegah retry paralel mengganti objek. Unduhan harus cek organisasi/pelapor, memakai nama file buatan server, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, dan `Cache-Control: private, no-store`.
- Teks laporan disimpan sebagai teks biasa dan dirender dengan escaping React. Setiap nilai tak tepercaya yang dimasukkan ke popup HTML MapLibre wajib di-escape; jangan memakai `dangerouslySetInnerHTML` untuk konten user. Web memakai CSP nonce, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, dan allowlist koneksi yang diperlukan.
- Webhook WhatsApp validasi verifikasi dan signature sesuai dokumentasi Meta; idempotent event; jangan percaya status dari client.
- Tetapkan periode retensi GPS, bukti, PDF dan log; dukung penghapusan sesuai kebijakan organisasi dan kebutuhan audit. Hindari menyimpan lokasi ketika perjalanan tidak aktif.
- Indeks dan backup terenkripsi sesuai penyedia hosting; uji pemulihan. Log audit tanpa membocorkan koordinat rinci.

## Pengujian penyalahgunaan

Driver mengubah `tripId` dan `vehicleId`, operator organisasi lain mengakses report id, URL PDF diteruskan setelah kedaluwarsa, percobaan upload file palsu, webhook ditiru, reassign saat trip aktif, dan retry pengiriman WA ambigu. Semua harus menghasilkan penolakan atau alur rekonsiliasi yang terlihat.

Dokumen ini adalah rancangan teknis, bukan penetapan kewajiban hukum. Sebelum produksi, tetapkan pemberitahuan pemrosesan lokasi, persetujuan, retensi, dan pengendali data sesuai yurisdiksi serta kebijakan perusahaan.

## Data sensitif dan kontrol

| Data | Risiko | Kontrol minimum |
| --- | --- | --- |
| Titik GPS | Profil gerak pribadi | Consent saat start, scope role+org, retensi, audit akses bulk. |
| Foto proof | Wajah/alamat/nomor | Bucket privat, MIME/size/checksum, scan konten jika produksi, signed URL singkat. |
| Nomor WA | Spam/kebocoran | E.164, persetujuan untuk nomor tertentu, opt-out, masking log. |
| Session/secret | Pengambilalihan akun | Argon2id, HttpOnly/Secure/SameSite, CSRF/origin, rotate secret. |
| PDF laporan | Operasi armada terekspos | Per-org auth, storage privat, download berizin, hindari URL publik. |

Threat tests: IDOR lintas tenant pada setiap endpoint dan file; SQL injection pada filter/sort; stored/reflected XSS berisi `<script>` atau atribut event; SVG/HTML disamarkan sebagai gambar; MIME palsu, signature mismatch, checksum salah, ukuran berlebih, upload intent milik actor/tenant lain, unduhan file lintas pelapor; forged WebSocket room; GPS dari driver lain; webhook tanpa signature; replay event offline; ZIP/PDF payload berbahaya; rate limit login, GPS dan upload. Aplikasi portofolio memeriksa signature media, tetapi produksi tetap perlu antivirus/content scanning dan kebijakan retensi objek. Simpan raw webhook seperlunya dan redaksi nomor; jangan menyimpan access token dalam log. Tentukan dasar hukum, pemberitahuan privasi, retensi dan hak subjek data bersama organisasi sebelum deployment nyata di yurisdiksi terkait; spesifikasi portofolio ini bukan nasihat hukum.
