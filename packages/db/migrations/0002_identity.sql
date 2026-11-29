-- 0002_identity.sql

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  timezone text NOT NULL DEFAULT 'Asia/Jakarta',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  email citext NOT NULL UNIQUE,
  phone_e164 text UNIQUE,
  password_hash text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code IN ('admin','operator','driver','viewer')),
  name text NOT NULL
);

-- Seed 4 system roles
INSERT INTO roles (code, name) VALUES
  ('admin', 'Administrator'),
  ('operator', 'Fleet Operator / Dispatcher'),
  ('driver', 'Driver'),
  ('viewer', 'Viewer / Manager')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT memberships_org_user_uq UNIQUE (organization_id, user_id),
  CONSTRAINT memberships_org_id_uq UNIQUE (organization_id, id)
);

CREATE TABLE idempotency_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  membership_id uuid NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  response_status integer NULL,
  response_body jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT idempotency_membership_org_fk
    FOREIGN KEY (organization_id, membership_id)
    REFERENCES memberships (organization_id, id),
  CONSTRAINT idempotency_unique_request
    UNIQUE (organization_id, membership_id, method, path, idempotency_key)
);

CREATE INDEX idempotency_expires_idx ON idempotency_records (expires_at);

