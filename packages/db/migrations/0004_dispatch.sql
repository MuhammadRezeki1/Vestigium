-- 0004_dispatch.sql

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NULL,
  reference_no text NOT NULL CHECK (length(btrim(reference_no)) > 0),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  planned_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','in_progress','completed','canceled')),
  version int NOT NULL DEFAULT 1 CHECK (version >= 1),
  completed_at timestamptz NULL,
  created_by_membership_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jobs_org_ref_uq UNIQUE (organization_id, reference_no),
  CONSTRAINT jobs_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT jobs_customer_org_fk
    FOREIGN KEY (organization_id, customer_id)
    REFERENCES customers (organization_id, id),
  CONSTRAINT jobs_creator_org_fk
    FOREIGN KEY (organization_id, created_by_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE TABLE job_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  job_id uuid NOT NULL,
  sequence_no int NOT NULL CHECK (sequence_no >= 1),
  stop_type text NOT NULL CHECK (stop_type IN ('pickup','dropoff','service')),
  address_snapshot text NOT NULL,
  location geography(Point,4326) NOT NULL,
  window_start_at timestamptz NULL,
  window_end_at timestamptz NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','arrived','completed','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT job_stops_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT job_stops_job_seq_uq UNIQUE (job_id, sequence_no),
  CONSTRAINT job_stops_job_org_fk
    FOREIGN KEY (organization_id, job_id)
    REFERENCES jobs (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_stops_window_check
    CHECK (
      (window_start_at IS NULL AND window_end_at IS NULL) OR
      (window_start_at IS NOT NULL AND window_end_at IS NOT NULL AND window_end_at > window_start_at)
    )
);

CREATE TABLE dispatch_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  job_id uuid NOT NULL,
  driver_membership_id uuid NOT NULL,
  vehicle_id uuid NOT NULL,
  assigned_by_membership_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','accepted','rejected','in_progress','completed','canceled')),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dispatch_assignments_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT assignment_snapshot_uq UNIQUE (organization_id, id, vehicle_id, driver_membership_id),
  CONSTRAINT assignment_job_org_fk
    FOREIGN KEY (organization_id, job_id)
    REFERENCES jobs (organization_id, id),
  CONSTRAINT assignment_driver_org_fk
    FOREIGN KEY (organization_id, driver_membership_id)
    REFERENCES memberships (organization_id, id),
  CONSTRAINT assignment_vehicle_org_fk
    FOREIGN KEY (organization_id, vehicle_id)
    REFERENCES vehicles (organization_id, id),
  CONSTRAINT assignment_assigner_org_fk
    FOREIGN KEY (organization_id, assigned_by_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE UNIQUE INDEX one_active_assignment_per_job
  ON dispatch_assignments (organization_id, job_id)
  WHERE status IN ('assigned','accepted','in_progress');

CREATE TABLE trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  assignment_id uuid NOT NULL UNIQUE,
  vehicle_id uuid NOT NULL,
  driver_membership_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz NULL,
  end_reason text NULL CHECK (end_reason IS NULL OR end_reason IN ('completed','aborted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trips_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT trip_assignment_snapshot_fk
    FOREIGN KEY (organization_id, assignment_id, vehicle_id, driver_membership_id)
    REFERENCES dispatch_assignments (organization_id, id, vehicle_id, driver_membership_id),
  CONSTRAINT trip_vehicle_org_fk
    FOREIGN KEY (organization_id, vehicle_id)
    REFERENCES vehicles (organization_id, id),
  CONSTRAINT trip_driver_org_fk
    FOREIGN KEY (organization_id, driver_membership_id)
    REFERENCES memberships (organization_id, id),
  CONSTRAINT trip_end_pair CHECK (
    (ended_at IS NULL AND end_reason IS NULL) OR
    (ended_at IS NOT NULL AND end_reason IN ('completed','aborted') AND ended_at > started_at)
  )
);

CREATE UNIQUE INDEX one_open_trip_per_vehicle
  ON trips (organization_id, vehicle_id) WHERE ended_at IS NULL;

CREATE UNIQUE INDEX one_open_trip_per_driver
  ON trips (organization_id, driver_membership_id) WHERE ended_at IS NULL;

