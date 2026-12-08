-- Also cover legacy codes with leading/trailing whitespace.
CREATE UNIQUE INDEX vehicles_org_code_canonical_uq
  ON vehicles (organization_id, upper(btrim(code)));
DROP INDEX vehicles_org_code_normalized_uq;
