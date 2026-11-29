-- 0003_master.sql

CREATE TABLE vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  code text NOT NULL CHECK (length(btrim(code)) > 0),
  plate_number text NULL,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','in_service','out_of_service')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vehicles_org_code_uq UNIQUE (organization_id, code),
  CONSTRAINT vehicles_org_id_uq UNIQUE (organization_id, id)
);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  contact_name text NULL,
  contact_phone text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_org_id_uq UNIQUE (organization_id, id)
);

