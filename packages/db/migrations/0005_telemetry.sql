-- 0005_telemetry.sql

CREATE TABLE gps_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  trip_id uuid NOT NULL,
  sample_id uuid NOT NULL,
  position geography(Point,4326) NOT NULL,
  accuracy_m numeric(8,2) NOT NULL CHECK (accuracy_m >= 0),
  captured_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  speed_mps numeric(9,3) NULL CHECK (speed_mps IS NULL OR speed_mps >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gps_points_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT gps_points_trip_sample_uq UNIQUE (trip_id, sample_id),
  CONSTRAINT gps_points_trip_org_fk
    FOREIGN KEY (organization_id, trip_id)
    REFERENCES trips (organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE stop_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  stop_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('arrived','completed','failed')),
  occurred_at timestamptz NOT NULL,
  note text NULL,
  recipient_name text NULL,
  failure_reason text NULL,
  position geography(Point,4326) NULL,
  client_event_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stop_events_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT stop_events_stop_client_uq UNIQUE (stop_id, client_event_id),
  CONSTRAINT stop_events_stop_org_fk
    FOREIGN KEY (organization_id, stop_id)
    REFERENCES job_stops (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT stop_events_actor_org_fk
    FOREIGN KEY (organization_id, actor_membership_id)
    REFERENCES memberships (organization_id, id),
  CONSTRAINT stop_events_failed_reason_check
    CHECK (event_type != 'failed' OR (failure_reason IS NOT NULL AND length(btrim(failure_reason)) > 0))
);

CREATE UNIQUE INDEX stop_completed_once
  ON stop_events (organization_id, stop_id)
  WHERE event_type = 'completed';

CREATE TABLE proof_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  stop_event_id uuid NOT NULL,
  storage_key text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  checksum_sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proof_files_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT proof_files_stop_event_org_fk
    FOREIGN KEY (organization_id, stop_event_id)
    REFERENCES stop_events (organization_id, id) ON DELETE RESTRICT
);

