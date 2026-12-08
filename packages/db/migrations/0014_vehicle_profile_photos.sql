-- Vehicle registration details stay nullable so existing fleet records remain valid.
ALTER TABLE vehicles
  ADD COLUMN vehicle_type text NULL,
  ADD COLUMN brand text NULL,
  ADD COLUMN model text NULL,
  ADD COLUMN production_year integer NULL,
  ADD COLUMN chassis_number text NULL,
  ADD COLUMN engine_number text NULL,
  ADD COLUMN capacity_value numeric(12,2) NULL,
  ADD COLUMN capacity_unit text NULL,
  ADD COLUMN pool_location text NULL,
  ADD COLUMN initial_odometer numeric(12,1) NULL,
  ADD COLUMN odometer_unit text NULL,
  ADD COLUMN operational_notes text NULL,
  ADD COLUMN registration_expires_on date NULL,
  ADD COLUMN inspection_expires_on date NULL,
  ADD COLUMN insurance_expires_on date NULL,
  ADD CONSTRAINT vehicles_type_ck CHECK (vehicle_type IS NULL OR vehicle_type IN ('truck','van','pickup','motorcycle','other')),
  ADD CONSTRAINT vehicles_year_ck CHECK (production_year IS NULL OR production_year BETWEEN 1900 AND 2100),
  ADD CONSTRAINT vehicles_capacity_ck CHECK ((capacity_value IS NULL AND capacity_unit IS NULL) OR (capacity_value > 0 AND capacity_value <= 1000000 AND capacity_unit IN ('kg','ton'))),
  ADD CONSTRAINT vehicles_odometer_ck CHECK ((initial_odometer IS NULL AND odometer_unit IS NULL) OR (initial_odometer >= 0 AND initial_odometer <= 10000000 AND odometer_unit = 'km'));

CREATE TABLE vehicle_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  vehicle_id uuid NOT NULL,
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type = 'image/webp'),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 6000),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 6000),
  angle text NOT NULL CHECK (angle IN ('front','rear','side','interior','other')),
  is_primary boolean NOT NULL DEFAULT false,
  created_by_membership_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vehicle_photos_org_id_uq UNIQUE (organization_id,id),
  CONSTRAINT vehicle_photos_vehicle_fk FOREIGN KEY (organization_id,vehicle_id) REFERENCES vehicles (organization_id,id),
  CONSTRAINT vehicle_photos_actor_fk FOREIGN KEY (organization_id,created_by_membership_id) REFERENCES memberships (organization_id,id)
);
CREATE INDEX vehicle_photos_vehicle_idx ON vehicle_photos (organization_id,vehicle_id,created_at);
CREATE UNIQUE INDEX vehicle_photos_one_primary_idx ON vehicle_photos (organization_id,vehicle_id) WHERE is_primary;

CREATE TABLE vehicle_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  vehicle_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('created','photo_added','photo_deleted','photo_primary_changed')),
  photo_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vehicle_events_org_id_uq UNIQUE (organization_id,id),
  CONSTRAINT vehicle_events_vehicle_fk FOREIGN KEY (organization_id,vehicle_id) REFERENCES vehicles (organization_id,id),
  CONSTRAINT vehicle_events_actor_fk FOREIGN KEY (organization_id,actor_membership_id) REFERENCES memberships (organization_id,id)
);
CREATE INDEX vehicle_events_vehicle_idx ON vehicle_events (organization_id,vehicle_id,created_at);
