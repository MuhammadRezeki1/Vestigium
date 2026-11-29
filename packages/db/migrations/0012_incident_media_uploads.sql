CREATE TABLE incident_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  job_id uuid NULL,
  vehicle_id uuid NULL,
  incident_id uuid NULL,
  actor_membership_id uuid NOT NULL,
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN (
    'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'
  )),
  declared_size_bytes bigint NOT NULL CHECK (declared_size_bytes > 0),
  declared_checksum_sha256 text NOT NULL CHECK (declared_checksum_sha256 ~ '^[a-fA-F0-9]{64}$'),
  actual_size_bytes bigint NULL,
  actual_checksum_sha256 text NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'uploaded', 'verified', 'attached', 'expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_uploads_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT incident_uploads_subject_xor CHECK (num_nonnulls(job_id, vehicle_id) = 1),
  CONSTRAINT incident_uploads_size_by_type CHECK (
    (mime_type LIKE 'image/%' AND declared_size_bytes <= 10485760) OR
    (mime_type LIKE 'video/%' AND declared_size_bytes <= 52428800)
  ),
  CONSTRAINT incident_uploads_attachment_state CHECK (
    (status = 'attached' AND incident_id IS NOT NULL) OR
    (status <> 'attached' AND incident_id IS NULL)
  ),
  CONSTRAINT incident_uploads_job_org_fk
    FOREIGN KEY (organization_id, job_id) REFERENCES jobs (organization_id, id),
  CONSTRAINT incident_uploads_vehicle_org_fk
    FOREIGN KEY (organization_id, vehicle_id) REFERENCES vehicles (organization_id, id),
  CONSTRAINT incident_uploads_incident_org_fk
    FOREIGN KEY (organization_id, incident_id) REFERENCES incidents (organization_id, id),
  CONSTRAINT incident_uploads_actor_org_fk
    FOREIGN KEY (organization_id, actor_membership_id) REFERENCES memberships (organization_id, id)
);

CREATE INDEX incident_uploads_incident_idx
  ON incident_uploads (organization_id, incident_id, created_at)
  WHERE status = 'attached';

CREATE INDEX incident_uploads_expiry_idx
  ON incident_uploads (expires_at)
  WHERE status IN ('pending', 'uploaded', 'verified');
