-- Muatan dropoff mengikuti pickup terdekat sebelumnya dalam urutan job.
-- Samakan data lama agar seluruh pembaca (operator, driver, peta, laporan)
-- menerima nilai yang sama dari job_stops.
WITH cargo AS (
  SELECT dropoff.id, dropoff.organization_id,
    (SELECT pickup.items_description
       FROM job_stops pickup
      WHERE pickup.organization_id = dropoff.organization_id
        AND pickup.job_id = dropoff.job_id
        AND pickup.stop_type = 'pickup'
        AND pickup.sequence_no < dropoff.sequence_no
      ORDER BY pickup.sequence_no DESC
      LIMIT 1) AS description
  FROM job_stops dropoff
  WHERE dropoff.stop_type = 'dropoff'
)
UPDATE job_stops target
   SET items_description = cargo.description,
       updated_at = now()
  FROM cargo
 WHERE target.id = cargo.id
   AND target.organization_id = cargo.organization_id
   AND target.items_description IS DISTINCT FROM cargo.description;

COMMENT ON COLUMN job_stops.items_description IS
  'Deskripsi muatan pickup; pada dropoff disalin otomatis dari pickup terdekat sebelumnya oleh API.';
