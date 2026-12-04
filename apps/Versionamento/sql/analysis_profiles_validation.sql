-- apps/Versionamento/sql/analysis_profiles_validation.sql
-- Run after the 20261204120000_analysis_profiles migration. Read-only except
-- for the trigger checks, which roll back.

-- 1. Categories and Tier 1 rules
SELECT code, name, is_default, is_system, include_all_families, all_families_min_year, is_active
FROM app.analysis_profile ORDER BY code;

SELECT r.family_code, r.min_year
FROM app.analysis_profile_rule r
JOIN app.analysis_profile p ON p.id = r.profile_id
WHERE p.code = 'TIER_1'
ORDER BY r.family_code;

-- 2. Backfill: STANDARD analyses without category or without list (expect 0, 0)
SELECT
  count(*) FILTER (WHERE profile_id IS NULL) AS standard_without_profile,
  count(*) FILTER (
    WHERE NOT EXISTS (SELECT 1 FROM app.analysis_dataset ad WHERE ad.analysis_id = a.id)
  ) AS standard_without_datasets
FROM app.analysis a
WHERE a.analysis_kind = 'STANDARD';

-- 3. DETER analyses must not have a list (expect 0)
SELECT count(*) AS deter_with_datasets
FROM app.analysis_dataset ad
JOIN app.analysis a ON a.id = ad.analysis_id
WHERE a.analysis_kind = 'DETER';

-- 4. Recent analyses list every current non-DETER dataset (expect 0 rows)
WITH latest AS (
  SELECT id FROM app.analysis
  WHERE analysis_kind = 'STANDARD' AND status = 'completed'
  ORDER BY completed_at DESC NULLS LAST LIMIT 1
)
SELECT d.code
FROM landwatch.lw_dataset d
JOIN landwatch.lw_category c ON c.category_id = d.category_id
WHERE c.code <> 'DETER'
  AND upper(d.code) NOT LIKE 'DETER%'
  AND EXISTS (SELECT 1 FROM landwatch.lw_dataset_version v
              WHERE v.dataset_id = d.dataset_id AND v.status IN ('COMPLETED', 'SKIPPED_NO_CHANGES'))
  AND NOT EXISTS (SELECT 1 FROM app.analysis_dataset ad, latest
                  WHERE ad.analysis_id = latest.id AND ad.dataset_code = d.code);

-- 5. Trigger: update and delete blocked; cascade allowed
BEGIN;
DO $$
DECLARE
  v_analysis uuid;
BEGIN
  SELECT analysis_id INTO v_analysis FROM app.analysis_dataset LIMIT 1;
  IF v_analysis IS NULL THEN RAISE EXCEPTION 'no analysis_dataset rows to test'; END IF;
  BEGIN
    UPDATE app.analysis_dataset SET category_code = category_code WHERE analysis_id = v_analysis;
    RAISE EXCEPTION 'FAIL: update allowed';
  EXCEPTION WHEN SQLSTATE 'LW001' THEN RAISE NOTICE 'ok: update blocked';
  END;
  BEGIN
    DELETE FROM app.analysis_dataset WHERE analysis_id = v_analysis;
    RAISE EXCEPTION 'FAIL: delete allowed';
  EXCEPTION WHEN SQLSTATE 'LW001' THEN RAISE NOTICE 'ok: delete blocked';
  END;
  BEGIN
    INSERT INTO app.analysis_dataset (analysis_id, dataset_id, dataset_code, category_code)
    VALUES (v_analysis, -1, '__TEST__', '__TEST__');
    RAISE EXCEPTION 'FAIL: insert on non-pending analysis allowed';
  EXCEPTION WHEN SQLSTATE 'LW001' THEN RAISE NOTICE 'ok: insert blocked';
  END;
  DELETE FROM app.analysis WHERE id = v_analysis;
  IF EXISTS (SELECT 1 FROM app.analysis_dataset WHERE analysis_id = v_analysis) THEN
    RAISE EXCEPTION 'FAIL: cascade did not delete rows';
  END IF;
  RAISE NOTICE 'ok: cascade delete allowed';
END $$;
ROLLBACK;
