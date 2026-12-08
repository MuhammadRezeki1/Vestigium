# Data Demo dan Skrip Presentasi Portofolio

Data di bawah seluruhnya fiktif. Seed demo harus idempotent menurut `reference_no`, `email`, dan `code` scoped organisasi; dijalankan dengan perintah khusus pada environment demo, bukan saat deploy produksi. Semua lingkungan mewajibkan `DEMO_SEED_PASSWORD` minimal 12 karakter dari secret environment; production menolak seed. Password demo tidak ditanam dalam repo atau dokumen publik.

## Dataset minimum

| Entity | Jumlah | Contoh |
| --- | ---: | --- |
| Organization | 2 | `Nusantara Demo` (Asia/Jakarta), `Tenant Isolasi` (Asia/Makassar). |
| Users/memberships | 5/6 | admin, operator, dua driver, viewer pada org A; satu admin org B (boleh user yang sama menjadi anggota dua org untuk uji switch). |
| Vehicles | 3 + 1 | `VAN-01`, `VAN-02`, `BIKE-01` org A; `VAN-B1` org B. |
| Customers | 2 + 1 | Pelanggan fiktif tanpa kontak sungguhan, dengan alamat dan lokasi DEMO yang dapat dipilih sebagai pickup. |
| Jobs | 4 + 1 | pending assign, in_progress, completed, failed stop; satu milik org B. |
| Stops | 2 per job aktif | Pickup dan dropoff; deadline pada satu stop. |
| Trips/GPS | 2 trip, 10–30 titik/trip | Satu fresh, satu stale dengan gap eksplisit. |
| Reports | 1 schedule, 2 recipients | Senin–Jumat 09.00 Asia/Jakarta, mock delivery. |

## Skenario demo 8–12 menit

1. Login operator: antrean menunjukkan job belum assign, peta memperlihatkan marker fresh dan stale dengan timestamp. Buka job dua stop dan assign ke driver/vehicle.
2. Login driver pada PWA: tampilkan tugas, accept, start trip, berikan izin lokasi (atau tombol simulator yang jelas berlabel `Data Simulasi`). Simulasikan offline; antre titik dengan UUID tetap; online kembali; cek tidak ada duplikat.
3. Arrive stop 1, upload foto fiktif, complete. Stop 2 gagal dengan alasan; operator menerima insiden yang perlu ack. Perlihatkan riwayat event dan permission driver lain yang ditolak.
4. Buat schedule laporan 09.00 pada hari terpilih dan jalankan `run-now` **khusus lingkungan demo** sebagai occurrence manual yang diberi label, tanpa mengubah production cron. Buka PDF, lihat rentang waktu, angka, catatan coverage. Provider mock mencatat payload WA tanpa mengirim pesan sungguhan.
5. Login admin tenant B dan coba URL job tenant A: server menolak tanpa menampilkan data. Tunjukkan tes constraint/isolasi.

## Expected result dan reset

Job completed hanya bila semua stop completed; satu stop failed membuat job tetap in_progress/perlu tindakan. Status mock delivery harus diberi label `simulated`, jangan mengaku delivered ke WhatsApp nyata. Reset seed melakukan truncate pada database demo yang dipastikan lewat `APP_ENV=demo` dan verifikasi nama database; reset tidak boleh tersedia pada API publik.
