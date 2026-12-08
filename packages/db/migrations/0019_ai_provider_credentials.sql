-- Per-tenant credentials are encrypted by the API before insertion. Never store plaintext keys.
CREATE TABLE ai_provider_credentials (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  provider text NOT NULL CHECK (provider IN ('openrouter','openai','anthropic','deepseek')),
  encrypted_api_key text NOT NULL,
  model text NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, provider)
);
CREATE UNIQUE INDEX ai_provider_one_active_per_org
  ON ai_provider_credentials (organization_id) WHERE is_active;

CREATE TABLE ai_provider_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  provider text NOT NULL CHECK (provider IN ('openrouter','openai','anthropic','deepseek')),
  actor_membership_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('saved','deleted')),
  model text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_provider_events_actor_org_fk
    FOREIGN KEY (organization_id, actor_membership_id) REFERENCES memberships (organization_id, id)
);
