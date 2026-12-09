# Autentikasi dan otorisasi

## Model

WebSocket pada origin API yang terpisah menerima tiket acak sekali pakai dari `GET /auth/ws-ticket` (TTL 60 detik) yang terikat ke sesi cookie. Gateway mengonsumsi tiket secara atomik lalu memuat ulang sesi dan membership sebelum masuk room; tiket tidak memberikan izin organisasi sendiri.

Gunakan RBAC dengan empat role tetap, lalu pemeriksaan atribut resource (`organization_id`, `driver_membership_id`, assignment aktif, status). Sesi server disimpan pada Redis dengan cookie `HttpOnly`, `Secure` untuk HTTPS, `SameSite=Lax`, expiry terukur; setiap request memuat membership terbaru dari DB/cache pendek agar perubahan role berlaku. Endpoint tulis dengan cookie memakai double-submit CSRF (`X-CSRF-Token` = cookie `fleetops_csrf`) dan validasi Origin/Referer terhadap allowlist; request Bearer API dan webhook dikecualikan dari CSRF. Login dibatasi (default 10 percobaan/15 menit per IP+email) dan GPS dibatasi per membership (default 120 batch/menit) memakai Redis dengan header `Retry-After`. Password di-hash dengan Argon2id, tidak pernah dibagikan ke web client; tidak ada sandi bypass demo di kode login. Pembuatan anggota hanya Admin dan wajib menyertakan nama, email baru, password 8-128 karakter, role valid, dan nomor E.164 bila ada. Email yang sudah terdaftar menghasilkan 409 tanpa mengubah sandi atau membership lama; pembuatan user dan membership satu transaksi.

Saat login tanpa organisasi aktif, server memilih membership aktif menurut prioritas role Admin, Operator, Driver, Viewer; jika sama, urutkan waktu pembuatan dan ID. Pilihan ini hanya menentukan konteks awal, bukan memberi izin tambahan; permintaan tetap dibatasi membership organisasi aktif. Endpoint pergantian organisasi dapat memilih membership lain milik user.

## Matriks izin

| Aksi | Admin | Operator | Driver | Viewer |
| --- | :---: | :---: | :---: | :---: |
| Lihat ringkasan/peta/tugas seluruh organisasi | Ya | Ya | Tidak | Ya |
| Lihat tugas/trip sendiri | Ya | Ya | Ya | Ya untuk org |
| Kelola user/role | Ya | Tidak | Tidak | Tidak |
| Ubah nomor user dan catat ulang izin WA | Ya | Tidak | Tidak | Tidak |
| Kelola kendaraan/pelanggan/tugas | Ya | Ya | Tidak | Tidak |
| Assign/reassign | Ya | Ya | Tidak | Tidak |
| Terima/tolak tugas sendiri | Tidak | Tidak | Ya | Tidak |
| Start/end trip sendiri, kirim GPS | Tidak | Tidak | Ya | Tidak |
| Tulis event stop/bukti sendiri | Tidak | Tidak | Ya | Tidak |
| Triage insiden dan perawatan | Ya | Ya | Laporkan masalah sendiri | Lihat |
| Atur laporan/penerima/test/retry | Ya | Ya | Tidak | Tidak |
| Lihat laporan PDF organisasi | Ya | Ya | Tidak | Ya |
| Kelola API key/provider AI | Ya | Tidak | Tidak | Tidak |
| Lihat status/QR dan mulai ulang sesi WAHA | Ya, hanya organisasi pemilik koneksi | Tidak | Tidak | Tidak |
| Tanya asisten/analisis laporan AI organisasi | Ya | Ya | Tidak | Tidak |

Key AI hanya didekripsi di API server dengan `AI_ENCRYPTION_KEY` dari secret manager, dibatasi organisasi sesi, tidak dikembalikan ke browser atau log. Asisten menerima KPI agregat; analisis laporan menerima metrik dan kualitas data snapshot saja. Permintaan AI dibatasi melalui Redis per membership.

Pendaftaran armada beserta titik pool, unggah/hapus/ganti foto utama memerlukan Admin atau Operator dalam organisasi sesi. Viewer boleh membaca profil, titik pool, dan foto armada dalam organisasinya, tetapi nomor rangka dan mesin tidak dikirim kepadanya. Driver tidak mendapat endpoint armada organisasi; titik pool hanya muncul dalam respons job yang memiliki assignment milik membership Driver tersebut. Semua `vehicleId`/`photoId` divalidasi terhadap `organization_id` sesi; ID tenant lain menghasilkan 404.

Setiap perizinan “Ya” tetap dibatasi organisasi. Admin organisasi A tidak bisa melihat B. Driver `GET /jobs/:id`, `GET /incidents/report-context`, `GET /trips/current`, `POST /trips/:id/gps-points`, dan upload bukti wajib membuktikan assignment miliknya pada organisasi aktif, bukan sekadar role driver. WebSocket room dan signed file URL diperiksa server juga. Viewer tidak boleh mendapat endpoint write meski tombol disembunyikan di frontend.

## Penerima WA

Sesi WAHA adalah satu koneksi pengirim bersama pada deployment demo. `WAHA_MANAGER_ORG_ID` di server mengikat pengelolaannya ke satu organisasi. Role Admin saja belum cukup: API memeriksa membership organisasi aktif pada setiap permintaan status, QR, dan mulai ulang. `WAHA_API_KEY` hanya berada di API/worker Railway; QR tidak masuk cache atau log. Operator, Driver, Viewer, dan Admin organisasi lain ditolak.

`report_recipients` hanya membership aktif pada organisasi yang sama, mempunyai `users.phone_e164`, dan `opted_in_at` terisi. Jika opt-out, isi `opted_out_at` dan hentikan pengiriman berikutnya; log delivery lampau tetap ada. Persetujuan terikat ke `phone_e164_consented`, dan nomor yang berubah memerlukan persetujuan baru. Perubahan nomor mengakhiri izin lama dalam transaksi yang sama; catatan izin baru ditolak bila nomor tidak sama dengan profil user atau user tidak ada pada jadwal. Nomor penerima tidak bebas dimasukkan oleh operator pada MVP. Pengujian manual mengirim hanya ke satu membership terpilih, setelah cek ulang izin tepat sebelum submit.

## Pseudocode guard

```text
require authenticated session
membership = loadActiveMembership(session.userId, session.organizationId)
require role has permission(action)
resource = loadByIdAndOrganization(resourceId, membership.organizationId)
if action belongs to driver:
  require resource.assignment.driverMembershipId == membership.id
require state transition valid
```

Penggantian organisasi dilakukan lewat endpoint yang memverifikasi membership aktif, menghapus session lama, dan membuat session ID + CSRF token baru. Jangan memercayai `organizationId` dan `role` dari request body atau localStorage. Cookie sesi lama yang dicoba ulang setelah switch harus menerima 401.

## Pemeriksaan scope per request

Role adalah izin kasar; ownership dan state adalah syarat tambahan. `Driver` boleh membaca job jika ada assignment miliknya (historis untuk job itu) sesuai kebijakan histori terbatas; hanya assignment aktif yang mengizinkan event baru. Operator boleh menutup trip dengan `aborted` dan alasan audit, tetapi tidak menyamar menjadi driver untuk GPS. Admin mengelola role anggota lain; perubahan role sendiri yang akan menyisakan org tanpa admin ditolak. Sesi dicabut saat user nonaktif, membership suspended atau role berubah; Redis session ID dirotasi saat login/switch org.

| Resource | Filter wajib pada query | Syarat tulis tambahan |
| --- | --- | --- |
| Job/stop | `organization_id=session.org` | Role operator/admin; draft untuk edit, driver active assignment untuk event. |
| Customer dan geocoding | `organization_id=session.org` untuk semua baca/tulis/hapus; geocoding hanya role admin/operator | Hapus customer hanya bila belum dipakai job; koordinat hasil pencarian tetap harus diperiksa operator sebelum disimpan. |
| Insiden detail | `organization_id=session.org`; driver tambahan `reported_by_membership_id=session.membership` | Tindakan status hanya admin/operator; lampiran diperiksa ulang saat unduh. Armada insiden job diambil dari assignment yang sudah ada pada waktu pelaporan. |
| Peta armada/stop | Kendaraan, job, stop, pelanggan, assignment dan trip dibatasi `organization_id=session.org` | Admin/Operator/Viewer hanya baca; Driver tidak dapat snapshot seluruh organisasi. |
| Trip/GPS | trip.org dan assignment.org | Driver membership tepat sama, trip open. |
| Proof | event → stop → job dalam org | Driver owner atau operator dengan jalur koreksi/audit. |
| Report/PDF | run/schedule.org | Hanya role laporan; download berizin. |
| WebSocket | room.org dari server session | Recheck membership pada connect dan perubahan role. |

Matriks izin di atas adalah default produk; jangan memakai ABAC policy engine generik untuk MVP. Pemeriksaan atribut terbatas ini sudah merupakan policy kontekstual di dalam RBAC. Jika kelak ada banyak cabang, kontrak, shift dan delegasi dinamis, evaluasi ABAC setelah kebutuhan dan audit rule tercatat.
