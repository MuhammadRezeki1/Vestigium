# PWA, GPS dan data offline

## Keterbatasan yang wajib muncul di UI dan README aplikasi

PWA dapat dipasang dari web, tetapi browser geolocation dengan `watchPosition` membutuhkan HTTPS dan izin pengguna. Chrome menghentikan/menjeda geolocation saat halaman di background; layar terkunci, aplikasi diminimalkan/ditutup, atau perangkat dihemat baterainya tidak dapat dijanjikan merekam terus. Service worker/background sync hanya membantu mengirim **titik yang telah diperoleh**, bukan mengambil GPS baru ketika halaman tertutup. Rujukan: https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition dan https://developer.chrome.com/blog/one-time-permissions/ .

## Urutan pada aplikasi pengemudi

1. User menerima assignment dan menekan Mulai; beri penjelasan izin lokasi, baru minta permission.
2. Buat trip di API; aktifkan `watchPosition` pada client component. Tiap callback simpan UUID `sampleId`, `capturedAt`, latitude, longitude, accuracy di IndexedDB; kebijakan sampling dapat membatasi kirim, tanpa menghapus titik penting.
3. Kirim batch lewat HTTPS; ack per `sampleId` menghapus antrean lokal. Saat offline, simpan lalu flush pada `online` event dan saat PWA dibuka kembali; jangan mengandalkan sync event sebagai satu-satunya mekanisme.
4. Saat `visibilitychange` hidden, UI/DB menunggu data; saat kembali visible, lanjut meminta lokasi dan sinkronisasi. Jangan menyisipkan titik interpolasi sebagai GPS mentah.
5. Driver menekan Selesai; hentikan `watchPosition`, flush antrean yang tersedia, akhiri trip. Jika masih offline, aksi end disimpan dengan idempotency key dan disinkronkan saat online; tampilkan bahwa server belum mengonfirmasi.

## Validasi server dan label kualitas

- GPS `captured_at` dari klien dapat keliru; simpan `received_at` dari server. Tolak koordinat di luar rentang, akurasi negatif, sample dari trip/driver lain, dan future timestamp di luar toleransi config.
- `sample_id` unik per trip, jadikan retry idempotent; sampel valid yang terlambat dapat masuk riwayat sesuai `captured_at` tetapi marker live hanya bergerak maju menurut titik yang layak/diterima.
- Kelompokkan `online` (point baru), `stale` (trip aktif tetapi belum ada point dalam threshold), `no_gps_yet`, dan `trip_ended`. Threshold demo awal 2 menit, dapat diubah organisasi setelah diuji nyata.
- Hitung jarak dari segmen titik yang valid, bukan odometer aktual. Segmen dengan kecepatan tidak masuk akal/akurasi buruk ditandai atau dikeluarkan dari metrik, tetapi titik mentah tetap dapat diaudit menurut kebijakan retensi.
- Geofence server hanya berdasarkan posisi yang diterima; perlu mitigasi false enter/exit akibat GPS melompat (misalnya dua titik konsisten sebelum event).

## Offline lain

Form stop event dan bukti dapat antre di IndexedDB dengan client event UUID. Upload foto yang besar harus terlihat statusnya dan dapat dicoba ulang. Penyimpanan browser bisa dibersihkan oleh pengguna/perangkat: beri indikator “belum tersinkron” dan jangan klaim data aman sampai API mengakui. Rujukan IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API .

## Rincian antrean lokal dan sinkronisasi

IndexedDB menyimpan `sampleId`, tripId, capturedAt, coordinates, accuracy, status pending/in_flight/acked/rejected, retryCount, nextAttemptAt, createdAt. Antrean dikirim urut `capturedAt`; saat reload, `in_flight` yang tidak mendapat ack kembali `pending` dengan ID sama dan exponential backoff maksimum 5 menit + jitter. Hapus hanya item `accepted`/`duplicate`; `rejected` disimpan sebagai “perlu perhatian” dan tidak di-retry tanpa perubahan data. Lakukan flush di event `online`, resume visibility, dan saat aplikasi dibuka. `pending_actions` menyimpan end-trip offline; UI menampilkan “Menunggu sinkronisasi” dan aksi direplay dengan idempotency sampai server mengakui. Antrian lokal adalah best effort: storage browser dapat hilang.

End-trip offline adalah aksi pending; UI menulis “Menunggu sinkronisasi” dan melarang memulai trip baru di device ini sampai server mengakui atau operator menyelesaikan konflik. Server menerima GPS tertunda yang capturedAt dalam rentang trip + toleransi setelah endedAt sesuai kebijakan; simpan `receivedAt` sebenarnya. Jangan mengganti status trip server dari client lokal semata.

## State UI dan privasi

Permission `prompt/denied/granted` diperiksa dengan fallback bila Permissions API tidak tersedia. Jelaskan alasan meminta lokasi sebelum prompt; sediakan tombol berhenti sharing yang sekaligus menutup/menjeda trip sesuai workflow. Dashboard memperlihatkan lat/lng hanya bagi role berwenang, menampilkan lingkaran akurasi jika berguna. Status `fresh` memakai receivedAt <= `GPS_STALE_SECONDS` dan trip open; `never_seen` jika belum ada titik. Data `capturedAt` yang terlambat tidak memundurkan marker. Tidak melakukan tracking tersembunyi sebelum user menekan Mulai.
