-- A DB lease fences report processors across worker replicas and restarts.
ALTER TABLE report_runs
  ADD COLUMN processing_token uuid NULL,
  ADD COLUMN processing_lease_until timestamptz NULL,
  ADD CONSTRAINT report_runs_processing_lease_pair_chk
    CHECK ((processing_token IS NULL) = (processing_lease_until IS NULL));

CREATE INDEX report_runs_recovery_idx
  ON report_runs (status, processing_lease_until, updated_at)
  WHERE status IN ('queued', 'generating');
