-- 0006_operations.sql

CREATE TABLE geofences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  area geometry(Polygon,4326) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT geofences_org_id_uq UNIQUE (organization_id, id)
);

CREATE TABLE geofence_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  geofence_id uuid NOT NULL,
  gps_point_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('entered','exited')),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT geofence_events_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT geofence_events_trigger_uq UNIQUE (geofence_id, gps_point_id, event_type),
  CONSTRAINT geofence_events_geofence_org_fk
    FOREIGN KEY (organization_id, geofence_id)
    REFERENCES geofences (organization_id, id),
  CONSTRAINT geofence_events_point_org_fk
    FOREIGN KEY (organization_id, gps_point_id)
    REFERENCES gps_points (organization_id, id)
);

CREATE TABLE incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  job_id uuid NULL,
  vehicle_id uuid NULL,
  type text NOT NULL CHECK (type IN ('overdue_job','stale_gps','vehicle_issue','manual')),
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved')),
  description text NOT NULL CHECK (length(btrim(description)) > 0),
  reported_by_membership_id uuid NULL,
  assigned_to_membership_id uuid NULL,
  resolved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incidents_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT incident_one_subject CHECK (num_nonnulls(job_id, vehicle_id) = 1),
  CONSTRAINT incident_resolved_pair CHECK (
    (status = 'resolved' AND resolved_at IS NOT NULL) OR
    (status != 'resolved' AND resolved_at IS NULL)
  ),
  CONSTRAINT incidents_job_org_fk
    FOREIGN KEY (organization_id, job_id)
    REFERENCES jobs (organization_id, id),
  CONSTRAINT incidents_vehicle_org_fk
    FOREIGN KEY (organization_id, vehicle_id)
    REFERENCES vehicles (organization_id, id),
  CONSTRAINT incidents_reporter_org_fk
    FOREIGN KEY (organization_id, reported_by_membership_id)
    REFERENCES memberships (organization_id, id),
  CONSTRAINT incidents_assignee_org_fk
    FOREIGN KEY (organization_id, assigned_to_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE TABLE incident_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  incident_id uuid NOT NULL,
  actor_membership_id uuid NULL,
  event_type text NOT NULL CHECK (event_type IN ('opened','assigned','acknowledged','resolved','reopened')),
  from_status text NULL,
  to_status text NOT NULL,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_events_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT incident_events_incident_org_fk
    FOREIGN KEY (organization_id, incident_id)
    REFERENCES incidents (organization_id, id),
  CONSTRAINT incident_events_actor_org_fk
    FOREIGN KEY (organization_id, actor_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE TABLE inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  vehicle_id uuid NOT NULL,
  driver_membership_id uuid NOT NULL,
  inspected_at timestamptz NOT NULL DEFAULT now(),
  overall_status text NOT NULL CHECK (overall_status IN ('pass','issue')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inspections_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT inspections_vehicle_org_fk
    FOREIGN KEY (organization_id, vehicle_id)
    REFERENCES vehicles (organization_id, id),
  CONSTRAINT inspections_driver_org_fk
    FOREIGN KEY (organization_id, driver_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE TABLE inspection_items (
  inspection_id uuid NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
  item_code text NOT NULL,
  result text NOT NULL CHECK (result IN ('ok','issue','not_checked')),
  note text NULL,
  PRIMARY KEY (inspection_id, item_code)
);

CREATE TABLE maintenance_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  vehicle_id uuid NOT NULL,
  service_type text NOT NULL CHECK (length(btrim(service_type)) > 0),
  due_date date NULL,
  due_odometer_km numeric(12,1) NULL CHECK (due_odometer_km IS NULL OR due_odometer_km >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT maintenance_plans_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT plan_vehicle_uq UNIQUE (organization_id, id, vehicle_id),
  CONSTRAINT maintenance_plans_vehicle_org_fk
    FOREIGN KEY (organization_id, vehicle_id)
    REFERENCES vehicles (organization_id, id),
  CONSTRAINT maintenance_plan_trigger CHECK (due_date IS NOT NULL OR due_odometer_km IS NOT NULL)
);

CREATE TABLE maintenance_work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  vehicle_id uuid NOT NULL,
  plan_id uuid NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','canceled')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz NULL,
  odometer_km numeric(12,1) NULL CHECK (odometer_km IS NULL OR odometer_km >= 0),
  cost numeric(14,2) NULL CHECK (cost IS NULL OR cost >= 0),
  notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT maintenance_work_orders_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT work_orders_vehicle_org_fk
    FOREIGN KEY (organization_id, vehicle_id)
    REFERENCES vehicles (organization_id, id),
  CONSTRAINT work_order_plan_vehicle_fk
    FOREIGN KEY (organization_id, plan_id, vehicle_id)
    REFERENCES maintenance_plans (organization_id, id, vehicle_id)
);

