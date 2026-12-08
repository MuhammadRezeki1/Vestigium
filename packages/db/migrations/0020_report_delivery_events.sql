-- Provider acknowledgements are append-only and committed with current delivery status.
CREATE UNIQUE INDEX report_deliveries_wa_message_id_uq
  ON report_deliveries (wa_message_id) WHERE wa_message_id IS NOT NULL;

CREATE TABLE report_delivery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  delivery_id uuid NOT NULL,
  provider text NOT NULL CHECK (provider IN ('waha','meta')),
  wa_message_id text NOT NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT report_delivery_events_delivery_org_fk
    FOREIGN KEY (organization_id, delivery_id) REFERENCES report_deliveries (organization_id, id)
);
CREATE INDEX report_delivery_events_delivery_created_idx ON report_delivery_events (delivery_id, created_at);
