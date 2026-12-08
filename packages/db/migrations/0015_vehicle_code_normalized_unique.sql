-- New registrations are normalized to upper-case; legacy mixed-case codes
-- must still be unique under the same comparison within each organization.
CREATE UNIQUE INDEX vehicles_org_code_normalized_uq
  ON vehicles (organization_id, upper(code));
