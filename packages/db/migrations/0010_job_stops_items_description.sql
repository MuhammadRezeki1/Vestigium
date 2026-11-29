-- 0010_job_stops_items_description.sql
-- Menambahkan deskripsi barang / muatan pada setiap titik singgah (pickup & dropoff)
-- agar dispatcher dapat menentukan komoditas muatan dan driver dapat melihatnya secara jelas.

ALTER TABLE job_stops
  ADD COLUMN items_description text NULL;

ALTER TABLE job_stops
  ADD CONSTRAINT job_stops_items_description_length CHECK (
    items_description IS NULL
    OR char_length(btrim(items_description)) BETWEEN 1 AND 500
  );

COMMENT ON COLUMN job_stops.items_description IS
  'Deskripsi komoditas muatan atau barang yang diambil/diantar pada stop terkait (maks 500 karakter).';
