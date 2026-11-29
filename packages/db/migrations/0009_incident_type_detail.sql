-- Insiden: dukungan tipe kendala kustom (input manual) di samping tipe operasional.
--
-- `incidents.type` tetap berupa enum untuk klasifikasi mesin/analitik
-- (overdue_job, stale_gps, vehicle_issue, manual). Ketika pengguna memilih
-- "Lainnya" dan mengetik sendiri tipe kendalanya, label bebas disimpan pada
-- `type_detail` sehingga dispatcher tetap melihat teks asli tanpa merusak CHECK
-- enum yang sudah ada.

ALTER TABLE incidents
  ADD COLUMN type_detail text NULL;

ALTER TABLE incidents
  ADD CONSTRAINT incidents_type_detail_length CHECK (
    type_detail IS NULL
    OR char_length(btrim(type_detail)) BETWEEN 3 AND 120
  );

-- Tipe `manual` wajib punya detail tipe yang eksplisit. NOT VALID dipakai agar
-- baris lama (mis. insiden abort trip yang dibuat sebelum kolom ini ada) tidak
-- menggagalkan migrasi; constraint tetap ditegakkan untuk semua insert/update baru.
ALTER TABLE incidents
  ADD CONSTRAINT incidents_manual_type_detail_required CHECK (
    type <> 'manual' OR type_detail IS NOT NULL
  ) NOT VALID;

COMMENT ON COLUMN incidents.type_detail IS
  'Label tipe kendala yang diinput manual pengguna; wajib bila type = manual, 3-120 karakter.';
