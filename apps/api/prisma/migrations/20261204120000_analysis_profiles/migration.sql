-- apps/api/prisma/migrations/20261204120000_analysis_profiles/migration.sql
-- Analysis categories ("Tier 1", "Completa", custom). Each STANDARD analysis
-- stores the frozen list of datasets it was run against (analysis_dataset).

CREATE TABLE "app"."analysis_profile" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "is_default" boolean NOT NULL DEFAULT false,
  "is_system" boolean NOT NULL DEFAULT false,
  "include_all_families" boolean NOT NULL DEFAULT false,
  "all_families_min_year" integer,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz(6) NOT NULL DEFAULT now(),
  "updated_at" timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT "analysis_profile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "analysis_profile_code_key" ON "app"."analysis_profile"("code");
CREATE UNIQUE INDEX "analysis_profile_name_key" ON "app"."analysis_profile"("name");
-- At most one default category.
CREATE UNIQUE INDEX "analysis_profile_single_default"
  ON "app"."analysis_profile" ((true)) WHERE "is_default";

CREATE TABLE "app"."analysis_profile_rule" (
  "profile_id" uuid NOT NULL,
  "family_code" text NOT NULL,
  "min_year" integer,
  CONSTRAINT "analysis_profile_rule_pkey" PRIMARY KEY ("profile_id", "family_code"),
  CONSTRAINT "analysis_profile_rule_profile_id_fkey" FOREIGN KEY ("profile_id")
    REFERENCES "app"."analysis_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "app"."analysis_dataset" (
  "analysis_id" uuid NOT NULL,
  "dataset_id" bigint NOT NULL,
  "dataset_code" text NOT NULL,
  "category_code" text NOT NULL,
  CONSTRAINT "analysis_dataset_pkey" PRIMARY KEY ("analysis_id", "dataset_code"),
  CONSTRAINT "analysis_dataset_analysis_id_fkey" FOREIGN KEY ("analysis_id")
    REFERENCES "app"."analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "app"."analysis"
  ADD COLUMN "profile_id" uuid,
  ADD COLUMN "profile_name" text,
  ADD CONSTRAINT "analysis_profile_id_fkey" FOREIGN KEY ("profile_id")
    REFERENCES "app"."analysis_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "analysis_profile_id_idx" ON "app"."analysis"("profile_id");

ALTER TABLE "app"."analysis_schedule"
  ADD COLUMN "profile_id" uuid,
  ADD CONSTRAINT "analysis_schedule_profile_id_fkey" FOREIGN KEY ("profile_id")
    REFERENCES "app"."analysis_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed + backfill. Databases without the landwatch schema (test DBs) only get
-- the two category rows.
DO $$
DECLARE
  v_tier1 uuid;
BEGIN
  INSERT INTO app.analysis_profile
    (code, name, is_default, is_system, include_all_families, all_families_min_year)
  VALUES ('TIER_1', 'Tier 1', true, true, false, NULL)
  RETURNING id INTO v_tier1;

  INSERT INTO app.analysis_profile
    (code, name, is_default, is_system, include_all_families, all_families_min_year)
  VALUES ('COMPLETA', 'Completa', false, true, true, 2008);

  IF to_regclass('landwatch.lw_dataset') IS NULL THEN
    IF EXISTS (SELECT 1 FROM app.analysis WHERE analysis_kind = 'STANDARD') THEN
      RAISE EXCEPTION 'landwatch.lw_dataset missing but STANDARD analyses exist; cannot seed Tier 1 / backfill';
    END IF;
    RETURN;
  END IF;

  -- Tier 1 must reproduce today's datasets. If PRODES 2008-2019 of the other
  -- biomes was ingested before this migration, Tier 1 would include it.
  IF EXISTS (
    SELECT 1
    FROM landwatch.lw_dataset d
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    WHERE c.code = 'PRODES'
      AND d.code !~ '^PRODES_(AMAZON_NB|LEGAL_AMZ)_'
      -- CASE keeps the cast away from non-annual codes (AND order is not guaranteed)
      AND CASE WHEN d.code ~ '_(19|20)[0-9]{2}$' THEN right(d.code, 4)::int < 2020 ELSE false END
  ) THEN
    RAISE EXCEPTION 'Tier 1 seed: PRODES < 2020 outside Amazon found; run this migration before the PRODES 2008-2019 ingest';
  END IF;

  -- One rule per existing family (except mandatory/DETER), from the lowest
  -- year present today.
  INSERT INTO app.analysis_profile_rule (profile_id, family_code, min_year)
  SELECT v_tier1, fam.family_code, min(fam.year)
  FROM (
    SELECT
      CASE WHEN r.m IS NULL THEN d.code ELSE r.m[1] END AS family_code,
      CASE WHEN r.m IS NULL THEN NULL ELSE r.m[2]::int END AS year
    FROM landwatch.lw_dataset d
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    LEFT JOIN LATERAL (
      SELECT regexp_match(d.code, '^(.*)_((?:19|20)[0-9]{2})$') AS m
    ) r ON true
    WHERE c.code NOT IN ('SICAR', 'BIOMAS', 'DETER')
      AND upper(d.code) NOT LIKE 'DETER%'
  ) fam
  GROUP BY fam.family_code;

  -- Existing STANDARD analyses become Tier 1 with the datasets that were
  -- loaded when they ran.
  UPDATE app.analysis
  SET profile_id = v_tier1, profile_name = 'Tier 1'
  WHERE analysis_kind = 'STANDARD';

  INSERT INTO app.analysis_dataset (analysis_id, dataset_id, dataset_code, category_code)
  SELECT a.id, d.dataset_id, d.code, c.code
  FROM app.analysis a
  CROSS JOIN landwatch.lw_dataset d
  JOIN landwatch.lw_category c ON c.category_id = d.category_id
  JOIN LATERAL (
    SELECT min(v.loaded_at) AS first_loaded_at
    FROM landwatch.lw_dataset_version v
    WHERE v.dataset_id = d.dataset_id
      AND v.status IN ('COMPLETED', 'SKIPPED_NO_CHANGES')
  ) fv ON true
  WHERE a.analysis_kind = 'STANDARD'
    AND c.code <> 'DETER'
    AND upper(d.code) NOT LIKE 'DETER%'
    AND fv.first_loaded_at IS NOT NULL
    -- bulk_ingest re-runs reset loaded_at to now(); least() with the dataset
    -- creation date keeps long-standing datasets from looking newer than the
    -- analyses that already ran on them.
    AND least(fv.first_loaded_at, d.created_at) <= coalesce(a.completed_at, a.created_at);
END $$;

-- Immutability. Rows are inserted only while the analysis is pending (same
-- transaction as its creation); never updated; deleted only by the cascade
-- of the analysis delete.
CREATE OR REPLACE FUNCTION app.analysis_dataset_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM app.analysis
      WHERE id = NEW.analysis_id AND status = 'pending'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'LW001',
        MESSAGE = 'analysis_dataset: insert only allowed for pending analyses';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION USING ERRCODE = 'LW001',
      MESSAGE = 'analysis_dataset is immutable';
  END IF;
  IF EXISTS (SELECT 1 FROM app.analysis WHERE id = OLD.analysis_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'LW001',
      MESSAGE = 'analysis_dataset is immutable';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER analysis_dataset_guard
BEFORE INSERT OR UPDATE OR DELETE ON app.analysis_dataset
FOR EACH ROW EXECUTE FUNCTION app.analysis_dataset_guard();
