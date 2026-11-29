-- 0007_reporting.sql

CREATE TABLE report_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  local_time time NOT NULL,
  timezone text NOT NULL,
  period_policy text NOT NULL DEFAULT 'previous_calendar_day' CHECK (period_policy = 'previous_calendar_day'),
  is_active boolean NOT NULL DEFAULT true,
  created_by_membership_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_schedules_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT report_schedules_creator_org_fk
    FOREIGN KEY (organization_id, created_by_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE TABLE report_schedule_days (
  schedule_id uuid NOT NULL REFERENCES report_schedules(id) ON DELETE CASCADE,
  iso_weekday smallint NOT NULL CHECK (iso_weekday BETWEEN 1 AND 7),
  PRIMARY KEY (schedule_id, iso_weekday)
);

CREATE TABLE report_recipients (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  schedule_id uuid NOT NULL,
  recipient_membership_id uuid NOT NULL,
  opted_in_at timestamptz NOT NULL DEFAULT now(),
  opted_out_at timestamptz NULL,
  phone_e164_consented text NOT NULL CHECK (length(btrim(phone_e164_consented)) > 0),
  consent_source text NOT NULL DEFAULT 'admin_recorded',
  PRIMARY KEY (schedule_id, recipient_membership_id),
  CONSTRAINT report_recipients_org_schedule_fk
    FOREIGN KEY (organization_id, schedule_id)
    REFERENCES report_schedules (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT report_recipients_org_member_fk
    FOREIGN KEY (organization_id, recipient_membership_id)
    REFERENCES memberships (organization_id, id),
  CONSTRAINT report_recipients_org_sched_mem_uq
    UNIQUE (organization_id, schedule_id, recipient_membership_id)
);

CREATE TABLE report_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  schedule_id uuid NOT NULL,
  scheduled_for timestamptz NOT NULL,
  period_start_at timestamptz NOT NULL,
  period_end_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','generating','generated','completed','partial_failed','failed')),
  pdf_storage_key text NULL,
  summary_snapshot jsonb NULL,
  generated_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_runs_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT report_runs_schedule_slot_uq UNIQUE (schedule_id, scheduled_for),
  CONSTRAINT report_runs_schedule_org_fk
    FOREIGN KEY (organization_id, schedule_id)
    REFERENCES report_schedules (organization_id, id)
);

CREATE TABLE report_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  run_id uuid NOT NULL,
  recipient_membership_id uuid NOT NULL,
  phone_e164_snapshot text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','sent','delivered','read','failed','uncertain')),
  attempt_count int NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  wa_message_id text NULL,
  last_error text NULL,
  sent_at timestamptz NULL,
  delivered_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_deliveries_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT report_deliveries_run_member_uq UNIQUE (run_id, recipient_membership_id),
  CONSTRAINT report_deliveries_run_org_fk
    FOREIGN KEY (organization_id, run_id)
    REFERENCES report_runs (organization_id, id),
  CONSTRAINT report_deliveries_member_org_fk
    FOREIGN KEY (organization_id, recipient_membership_id)
    REFERENCES memberships (organization_id, id)
);

CREATE TABLE report_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  delivery_id uuid NOT NULL,
  attempt_no int NOT NULL CHECK (attempt_no >= 1),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  status text NOT NULL CHECK (status IN ('started','submitted','failed','uncertain')),
  wa_message_id text NULL,
  error_code text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_delivery_attempts_org_id_uq UNIQUE (organization_id, id),
  CONSTRAINT report_delivery_attempts_delivery_no_uq UNIQUE (delivery_id, attempt_no),
  CONSTRAINT report_delivery_attempts_delivery_org_fk
    FOREIGN KEY (organization_id, delivery_id)
    REFERENCES report_deliveries (organization_id, id)
);

