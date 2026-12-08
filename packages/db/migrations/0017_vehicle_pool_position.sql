-- An optional, explicitly selected initial pool point. Legacy text-only locations remain valid.
ALTER TABLE vehicles
  ADD COLUMN pool_position geography(Point, 4326) NULL,
  ADD CONSTRAINT vehicles_pool_position_requires_label_ck
  CHECK (pool_position IS NULL OR (pool_location IS NOT NULL AND length(btrim(pool_location)) > 0));
