-- 0008_indexes.sql

-- Spatial Indexes
CREATE INDEX IF NOT EXISTS gps_position_gist ON gps_points USING GIST (position);
CREATE INDEX IF NOT EXISTS stop_location_gist ON job_stops USING GIST (location);
CREATE INDEX IF NOT EXISTS geofence_area_gist ON geofences USING GIST (area);

-- Telemetry and Operational Indexes
CREATE INDEX IF NOT EXISTS gps_trip_time_idx ON gps_points (trip_id, captured_at DESC);
CREATE INDEX IF NOT EXISTS jobs_org_date_status_idx ON jobs (organization_id, planned_date, status);
CREATE INDEX IF NOT EXISTS incident_queue_idx ON incidents (organization_id, status, severity);
CREATE INDEX IF NOT EXISTS report_runs_due_idx ON report_runs (schedule_id, scheduled_for);
CREATE INDEX IF NOT EXISTS trips_org_active_idx ON trips (organization_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS assignments_org_active_idx ON dispatch_assignments (organization_id, driver_membership_id) WHERE status IN ('assigned','accepted','in_progress');

