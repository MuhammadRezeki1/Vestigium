-- 0011_proof_upload_and_assignment_audit.sql
-- (1) Dua langkah upload bukti: intent -> PUT objek privat -> konfirmasi.
-- (2) Alasan pembatalan assignment dan audit transisi assignment.

ALTER TABLE dispatch_assignments
  ADD COLUMN cancel_reason text NULL;

ALTER TABLE dispatch_assignments
  ADD CONSTRAINT dispatch_assignments_cancel_reason_length CHECK (
    cancel_reason IS NULL
    OR char_length(btrim(cancel_reason)) BETWEEN 3 AND 500
  );

COMMENT ON COLUMN dispatch_assignments.cancel_reason IS
  'Alasan operator saat membatalkan assignment sebelum reassign; wajib untuk status canceled oleh operator.';

CREATE TABLE assignment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  assignment_id uuid NOT NULL,
  actor_membership_id uuid NULL,
  event_type text NOT NULL CHECK (event_type IN ('assigned','accepted','rejected','canceled','started','ended')),
  from_status text NULL,
  to_status text NOT NULL,
  reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assignment_events_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT assignment_events_assignment_org_fk
    FOREIGN KEY (organization_id, assignment_id)
    REFERENCES dispatch_assignments (organization_id, id),
  CONSTRAINT assignment_events_actor_org_fk
    FOREIGN KEY (organization_id, actor_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE INDEX assignment_events_assignment_idx
  ON assignment_events (organization_id, assignment_id, created_at);

CREATE TABLE proof_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  stop_id uuid NOT NULL,
  stop_event_id uuid NULL,
  actor_membership_id uuid NOT NULL,
  storage_key text NOT NULL,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  declared_size_bytes bigint NOT NULL CHECK (declared_size_bytes > 0),
  declared_checksum_sha256 text NOT NULL CHECK (char_length(declared_checksum_sha256) = 64),
  actual_size_bytes bigint NULL,
  actual_checksum_sha256 text NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','uploaded','verified','attached','expired')),
  proof_file_id uuid NULL,
  verified_at timestamptz NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT proof_uploads_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT proof_uploads_stop_org_fk
    FOREIGN KEY (organization_id, stop_id)
    REFERENCES job_stops (organization_id, id),
  CONSTRAINT proof_uploads_event_org_fk
    FOREIGN KEY (organization_id, stop_event_id)
    REFERENCES stop_events (organization_id, id),
  CONSTRAINT proof_uploads_actor_org_fk
    FOREIGN KEY (organization_id, actor_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE UNIQUE INDEX proof_uploads_storage_key_uq ON proof_uploads (storage_key);
CREATE INDEX proof_uploads_status_idx ON proof_uploads (organization_id, status, expires_at);
CREATE INDEX proof_uploads_stop_idx ON proof_uploads (organization_id, stop_id);

ALTER TABLE proof_files
  ADD COLUMN proof_upload_id uuid NULL;

ALTER TABLE proof_files
  ADD CONSTRAINT proof_files_upload_uq UNIQUE (proof_upload_id);

ALTER TABLE proof_files
  ADD CONSTRAINT proof_files_upload_org_fk
    FOREIGN KEY (organization_id, proof_upload_id)
    REFERENCES proof_uploads (organization_id, id);

COMMENT ON COLUMN proof_files.proof_upload_id IS
  'Upload intent terverifikasi yang menghasilkan metadata bukti ini.';
