-- Optional customer location used to seed an explicitly selected pickup stop.
ALTER TABLE customers
  ADD COLUMN address text NULL,
  ADD COLUMN location geography(Point, 4326) NULL;

ALTER TABLE customers
  ADD CONSTRAINT customers_location_requires_address_chk
  CHECK (location IS NULL OR (address IS NOT NULL AND length(btrim(address)) > 0));
