-- apps/Versionamento/sql/analysis_profiles_repair_deploy_window.sql
--
-- WHEN TO RUN: right after the API deploy of the "analysis categories" feature,
-- in staging and in prod (each database, once the new API revision is serving).
--
-- WHY: the CD pipeline runs `prisma migrate deploy` before the container swap.
-- While the old API revision still serves, it can create STANDARD analyses with
-- profile_id NULL and no analysis_dataset rows (the migration backfill already
-- ran). This script repeats the migration backfill (20261204120000_analysis_profiles)
-- for exactly those analyses, using the default category.
--
-- Idempotent: it only touches STANDARD analyses with profile_id IS NULL, so a
-- re-run does nothing. Needs the table owner (it toggles the guard trigger).

BEGIN;

CREATE TEMP TABLE _repair_targets ON COMMIT DROP AS
SELECT a.id, a.status, coalesce(a.completed_at, a.created_at) AS cutoff_at
FROM app.analysis a
WHERE a.analysis_kind = 'STANDARD'
  AND a.profile_id IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM _repair_targets)
     AND NOT EXISTS (SELECT 1 FROM app.analysis_profile WHERE is_default) THEN
    RAISE EXCEPTION 'no default analysis category found; cannot repair';
  END IF;
END $$;

-- analysis_dataset_guard only allows INSERT while the analysis is pending.
ALTER TABLE app.analysis_dataset DISABLE TRIGGER analysis_dataset_guard;

INSERT INTO app.analysis_dataset (analysis_id, dataset_id, dataset_code, category_code)
SELECT a.id, d.dataset_id, d.code, c.code
FROM _repair_targets a
CROSS JOIN landwatch.lw_dataset d
JOIN landwatch.lw_category c ON c.category_id = d.category_id
JOIN LATERAL (
  SELECT min(v.loaded_at) AS first_loaded_at
  FROM landwatch.lw_dataset_version v
  WHERE v.dataset_id = d.dataset_id
    AND v.status IN ('COMPLETED', 'SKIPPED_NO_CHANGES')
) fv ON true
WHERE c.code <> 'DETER'
  AND upper(d.code) NOT LIKE 'DETER%'
  AND fv.first_loaded_at IS NOT NULL
  -- same rule as the migration: least() with the dataset creation date keeps
  -- long-standing datasets from looking newer than the analyses that ran on them.
  AND least(fv.first_loaded_at, d.created_at) <= a.cutoff_at
  AND NOT EXISTS (
    SELECT 1 FROM app.analysis_dataset ad WHERE ad.analysis_id = a.id
  );

ALTER TABLE app.analysis_dataset ENABLE TRIGGER analysis_dataset_guard;

UPDATE app.analysis a
SET profile_id = p.id, profile_name = p.name
FROM app.analysis_profile p
WHERE p.is_default
  AND a.id IN (SELECT id FROM _repair_targets);

-- Report.
SELECT count(*) AS analyses_repaired FROM _repair_targets;

SELECT count(*) AS standard_analyses_without_dataset_rows
FROM app.analysis a
WHERE a.analysis_kind = 'STANDARD'
  AND NOT EXISTS (SELECT 1 FROM app.analysis_dataset ad WHERE ad.analysis_id = a.id);

COMMIT;
