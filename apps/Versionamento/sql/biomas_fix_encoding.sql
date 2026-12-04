-- apps/Versionamento/sql/biomas_fix_encoding.sql
--
-- WHAT IT FIXES
--   Dataset BIOMAS was ingested (snapshot 2026-01-01) with the wrong shapefile
--   encoding: the DBF is UTF-8 but ogr2ogr read it as LATIN1 (IBGE ships an
--   upper-case ".CPG" that the old lookup missed; fixed in commit f237308).
--   Every non-ASCII character became two characters, e.g.
--     "AmazÃ´nia"       -> should be "Amazônia"
--     "Mata AtlÃ¢ntica" -> should be "Mata Atlântica"
--   This script repairs, for ONE dataset (see __encfix_cfg below):
--     1. lw_attr_pack.pack_json: each top-level string value that contains
--        'Ã' or 'Â' AND survives convert_from(convert_to(v, 'LATIN1'), 'UTF8')
--        is replaced by the decoded text; all other keys/values are untouched.
--        Covers every pack the dataset references in lw_feature_attr_pack_hist
--        (whole history, not just the open rows).
--     2. lw_attr_pack.pack_hash = md5(pack_json::text), exactly as ingest.sql
--        (attr_hash = md5(s.payload::text), stored as the pack hash). If a pack
--        with the new hash already exists, or the broken pack is shared with
--        another dataset, the dataset's hist rows are repointed to the correct
--        pack instead of updating in place (no duplicate pack, other datasets
--        untouched). A broken pack left without references is deleted.
--     3. lw_feature_state.attr_hash / attr_compare_hash / tooltip_hash,
--        recomputed with the same expressions bulk_ingest.py templates into
--        ingest.sql (see "Hash expressions" below).
--     4. lw_feature.feature_key, ONLY for features whose key is the content
--        fallback hash (see "feature_key" below).
--     5. Caches holding derived data: mv_feature_active_attrs_light (feature_key),
--        mv_feature_tooltip_active (display_name/natural_id from pack_json),
--        app.attachment_target / app.analysis_attachment_effective (feature_key,
--        natural_id) and app.analysis_cache (cached analysis detail incl. the
--        "biomas" list). See "Caches" below.
--
-- WHY IN PLACE (and not a re-ingest)
--   - A re-ingest would open a new hist row with a new valid_from; rows from
--     2026-01-01 up to that date would keep the broken text, so analyses dated
--     in that window (as-of queries on lw_feature_attr_pack_hist) stay wrong.
--   - If feature_key is derived from attribute text, a re-ingest would mint new
--     feature_ids, orphaning app.analysis_result rows that point at the old ones.
--   After this script, a future ingest of the correctly decoded file computes
--   the same pack hash / compare hash / tooltip hash / feature_key, so it
--   dedups to the same packs and features (no change, no new feature_ids).
--
-- HASH EXPRESSIONS (reproduced from bulk_ingest.py, default env)
--   attr_hash         = md5(payload::text)
--   attr_compare_hash = md5((payload - ARRAY['row_id']::text[])::text)
--                       (build_attr_compare_json_sql; the key list comes from
--                       env LANDWATCH_ATTR_HASH_EXCLUDE_KEYS, default "row_id")
--   tooltip_hash      = md5(jsonb_build_object('display_name', ..., 'natural_id', ...)::text)
--                       (build_tooltip_json_sql; reproduced in
--                       pg_temp.__encfix_tooltip_json below, same field lists
--                       as landwatch.tooltip_identity_json)
--   FEATURE_KEY_FALLBACK_SQL = md5((payload - ARRAY['row_id'])::text), i.e. the
--                       same value as attr_compare_hash.
--   The script verifies these assumptions against the stored hashes before
--   writing anything and aborts if pack_hash or attr_compare_hash do not match
--   (edit hash_exclude_keys in __encfix_cfg if the ingest env used other keys).
--
-- FEATURE_KEY
--   ingest.sql: feature_key = COALESCE(feature_key_override, md5(compare json)).
--   feature_key_override is the dataset/category natural_id_col; BIOMAS has
--   category natural_id_col = 'CD_Bioma' (seed_categories.sql), resolved to the
--   staged column cd_bioma, so BIOMAS keys are '1'..'6' and do NOT depend on the
--   text: nothing is rekeyed. The script still handles the fallback case: a
--   feature is rekeyed only if its current feature_key equals md5 of the OLD
--   compare json (proof it was minted from the broken text); the new key is
--   md5 of the FIXED compare json, which is what a re-ingest of the correct file
--   would compute, so it maps back to the same feature_id. A key collision
--   inside the dataset aborts the script.
--
-- CACHES
--   - mv_feature_active_attrs_light and mv_feature_tooltip_active: when they are
--     tables (current schema), the dataset rows are rebuilt with the same
--     dataset-scoped functions bulk_ingest uses
--     (landwatch.refresh_feature_active_attrs_light_cache / _tooltip_active_cache),
--     only if they are stale. If they are still materialized views, a NOTICE asks
--     to run, after this script:
--       python apps/Versionamento/bulk_ingest.py --refresh-mvs-only --tile-cache-dataset-codes BIOMAS
--   - mv_feature_geom_active / mv_feature_geom_tile_active hold geometry only;
--     mv_sicar_meta_active only holds SICAR packs: not affected.
--   - PMTiles (build_pmtiles.py) embed feature_key/natural_id/display_name. For
--     BIOMAS these do not change; if a rekey happens a NOTICE asks to run
--       LANDWATCH_PMTILES_BUILD_ENABLED=true python apps/Versionamento/build_pmtiles.py --dataset-codes BIOMAS
--   - app.analysis_cache (2-month TTL) may hold "detail.biomas" with the broken
--     names; those rows are deleted and the API rebuilds them on the next read.
--
-- IDEMPOTENT
--   Fixed text no longer contains 'Ã'/'Â', so a re-run finds no candidate pack
--   and every statement is a no-op; caches are rebuilt only when stale.
--
-- HOW TO RUN (staging first, check the final report, then prod)
--   Do not run while bulk_ingest is ingesting this dataset.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/Versionamento/sql/biomas_fix_encoding.sql
--   or via python/psycopg2 (whole file in one execute; it has its own
--   BEGIN/COMMIT, and the last statement is the report SELECT):
--     cur.execute(Path("apps/Versionamento/sql/biomas_fix_encoding.sql").read_text("utf-8"))
--     print(cur.fetchall()); print(conn.notices)
--   The file contains no psql variables and no percent signs, so it also works
--   if the runner passes a params argument.
--   On any check failure the transaction is rolled back and nothing changes.
--
-- TO REUSE FOR ANOTHER DATASET: change the literal 'BIOMAS' in __encfix_cfg
-- (single place). The app.analysis_cache cleanup only runs for BIOMAS since
-- "detail.biomas" is the BIOMAS consumer.

BEGIN;

SET LOCAL lock_timeout = '10s';

DO $$
BEGIN
  IF current_setting('server_encoding') <> 'UTF8' THEN
    RAISE EXCEPTION USING MESSAGE =
      'server_encoding is ' || current_setting('server_encoding') || ', expected UTF8';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Config: the ONLY place to change the dataset.
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS pg_temp.__encfix_cfg;
CREATE TEMP TABLE __encfix_cfg AS
SELECT
  d.dataset_id,
  d.code AS dataset_code,
  -- must match env LANDWATCH_ATTR_HASH_EXCLUDE_KEYS used by bulk_ingest (default row_id)
  ARRAY['row_id']::text[] AS hash_exclude_keys
FROM landwatch.lw_dataset d
WHERE d.code = 'BIOMAS';

DO $$
BEGIN
  IF (SELECT count(*) FROM __encfix_cfg) <> 1 THEN
    RAISE EXCEPTION 'dataset not found in landwatch.lw_dataset';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Helpers (session-local).
-- ---------------------------------------------------------------------------
-- Decoded text, or NULL when the value does not look double-encoded, the
-- round-trip fails (char outside LATIN1 / bytes not valid UTF-8) or it is a
-- no-op. chr(195) = 'Ã', chr(194) = 'Â' (avoids depending on client_encoding).
CREATE OR REPLACE FUNCTION pg_temp.__encfix_text(v text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $fn$
BEGIN
  IF v IS NULL OR (strpos(v, chr(195)) = 0 AND strpos(v, chr(194)) = 0) THEN
    RETURN NULL;
  END IF;
  RETURN NULLIF(convert_from(convert_to(v, 'LATIN1'), 'UTF8'), v);
EXCEPTION
  WHEN untranslatable_character OR character_not_in_repertoire THEN
    RETURN NULL;
END
$fn$;

-- pack_json with every fixable top-level string value replaced.
CREATE OR REPLACE FUNCTION pg_temp.__encfix_pack(p jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT COALESCE(
    p || (
      SELECT jsonb_object_agg(e.key, to_jsonb(x.fixed))
      FROM jsonb_each(p) e
      CROSS JOIN LATERAL (SELECT pg_temp.__encfix_text(e.value #>> '{}') AS fixed) x
      WHERE jsonb_typeof(e.value) = 'string'
        AND x.fixed IS NOT NULL
    ),
    p
  )
$fn$;

-- Same object as bulk_ingest.build_tooltip_json_sql (and landwatch.tooltip_identity_json).
CREATE OR REPLACE FUNCTION pg_temp.__encfix_tooltip_json(p jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT jsonb_build_object(
    'display_name', NULLIF(COALESCE(
      p->>'nome_uc', p->>'nome', p->>'NOME', p->>'nm', p->>'NM',
      p->>'denominacao', p->>'descricao', p->>'terrai_nom', p->>'TERRAI_NOM',
      p->>'etnia_nome', p->>'ETNIA_NOME', p->>'undadm_nom', p->>'UNDADM_NOM'
    ), ''),
    'natural_id', NULLIF(COALESCE(
      p->>'cnuc_code', p->>'cd_cnuc', p->>'Cnuc', p->>'terrai_cod', p->>'TERRAI_COD',
      p->>'id', p->>'ID', p->>'objectid', p->>'OBJECTID'
    ), '')
  )
$fn$;

-- ---------------------------------------------------------------------------
-- Candidate packs: every pack referenced by the dataset's history whose text
-- changes after decoding.
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS pg_temp.__encfix_packs;
CREATE TEMP TABLE __encfix_packs AS
WITH fixed AS (
  SELECT
    p.pack_id,
    p.pack_hash,
    p.pack_json,
    pg_temp.__encfix_pack(p.pack_json) AS new_json
  FROM landwatch.lw_attr_pack p
  WHERE p.pack_id IN (
    SELECT h.pack_id
    FROM landwatch.lw_feature_attr_pack_hist h
    JOIN __encfix_cfg cfg ON cfg.dataset_id = h.dataset_id
  )
)
SELECT
  f.pack_id AS old_pack_id,
  f.pack_hash AS old_hash,
  f.pack_json AS old_json,
  f.new_json,
  md5(f.new_json::text) AS new_hash,
  md5((f.pack_json - cfg.hash_exclude_keys)::text) AS old_compare_hash,
  md5((f.new_json - cfg.hash_exclude_keys)::text) AS new_compare_hash,
  md5(pg_temp.__encfix_tooltip_json(f.pack_json)::text) AS old_tooltip_hash,
  md5(pg_temp.__encfix_tooltip_json(f.new_json)::text) AS new_tooltip_hash,
  FALSE AS shared_outside
FROM fixed f
CROSS JOIN __encfix_cfg cfg
WHERE f.new_json IS DISTINCT FROM f.pack_json;

-- Packs are deduplicated globally: never rewrite one another dataset also uses.
UPDATE __encfix_packs f
SET shared_outside = TRUE
WHERE f.old_pack_id IN (
  SELECT h.pack_id
  FROM landwatch.lw_feature_attr_pack_hist h
  WHERE h.pack_id IN (SELECT old_pack_id FROM __encfix_packs)
    AND h.dataset_id <> (SELECT dataset_id FROM __encfix_cfg)
);

-- Features touched, with their fallback keys (old = from broken text, new = fixed).
-- rekey = TRUE only when the stored key IS the old fallback hash.
DROP TABLE IF EXISTS pg_temp.__encfix_features;
CREATE TEMP TABLE __encfix_features AS
SELECT DISTINCT
  h.feature_id,
  p.old_compare_hash AS old_fk,
  p.new_compare_hash AS new_fk,
  (lf.feature_key = p.old_compare_hash) AS rekey
FROM landwatch.lw_feature_attr_pack_hist h
JOIN __encfix_cfg cfg ON cfg.dataset_id = h.dataset_id
JOIN __encfix_packs p ON p.old_pack_id = h.pack_id
JOIN landwatch.lw_feature lf ON lf.feature_id = h.feature_id;

-- ---------------------------------------------------------------------------
-- Pre-checks (abort before any write).
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_dataset_id bigint := (SELECT dataset_id FROM __encfix_cfg);
  v_n bigint;
BEGIN
  -- pack_hash must be md5(pack_json::text), otherwise our recomputation is wrong.
  SELECT count(*) INTO v_n
  FROM __encfix_packs
  WHERE old_hash <> md5(old_json::text);
  IF v_n > 0 THEN
    RAISE EXCEPTION USING MESSAGE =
      v_n || ' candidate pack(s) have pack_hash <> md5(pack_json::text); hash rule differs from ingest.sql';
  END IF;

  -- State compare hash must match md5(pack - hash_exclude_keys): validates the
  -- exclude-keys list (same expression also yields the fallback feature_key).
  SELECT count(*) INTO v_n
  FROM landwatch.lw_feature_state s
  JOIN __encfix_packs p ON p.old_hash = s.attr_hash
  WHERE s.dataset_id = v_dataset_id
    AND s.attr_compare_hash IS NOT NULL
    AND s.attr_compare_hash <> p.old_compare_hash;
  IF v_n > 0 THEN
    RAISE EXCEPTION USING MESSAGE =
      v_n || ' state row(s) have attr_compare_hash <> md5(pack - hash_exclude_keys); '
      || 'fix hash_exclude_keys in __encfix_cfg to match LANDWATCH_ATTR_HASH_EXCLUDE_KEYS';
  END IF;

  -- Tooltip fields may have changed in code since the ingest; we still write
  -- the hash the CURRENT ingest computes, so only warn.
  SELECT count(*) INTO v_n
  FROM landwatch.lw_feature_state s
  JOIN __encfix_packs p ON p.old_hash = s.attr_hash
  WHERE s.dataset_id = v_dataset_id
    AND s.tooltip_hash IS NOT NULL
    AND s.tooltip_hash <> p.old_tooltip_hash;
  IF v_n > 0 THEN
    RAISE WARNING USING MESSAGE =
      v_n || ' state row(s) had a tooltip_hash from another tooltip rule; overwriting with the current rule';
  END IF;

  -- New feature_key must not collide with another feature of the dataset.
  SELECT count(*) INTO v_n
  FROM __encfix_features x
  JOIN landwatch.lw_feature f2
    ON f2.dataset_id = v_dataset_id
   AND f2.feature_key = x.new_fk
   AND f2.feature_id <> x.feature_id
  WHERE x.rekey;
  IF v_n > 0 THEN
    RAISE EXCEPTION USING MESSAGE =
      v_n || ' fixed feature_key(s) already belong to another feature of the dataset '
      || '(a correct re-ingest probably ran); resolve manually';
  END IF;

  RAISE NOTICE USING MESSAGE =
    'encfix: ' || (SELECT count(*) FROM __encfix_packs) || ' pack(s) to fix ('
    || (SELECT count(*) FROM __encfix_packs WHERE shared_outside) || ' shared with other datasets), '
    || (SELECT count(*) FROM __encfix_features) || ' feature(s) affected, '
    || (SELECT count(*) FROM __encfix_features WHERE rekey) || ' to rekey';
END $$;

-- ---------------------------------------------------------------------------
-- 1) Packs: in place when the pack is only ours and the fixed hash is free.
-- ---------------------------------------------------------------------------
UPDATE landwatch.lw_attr_pack p
SET pack_hash = f.new_hash,
    pack_json = f.new_json
FROM (
  SELECT DISTINCT ON (new_hash) old_pack_id, new_hash, new_json
  FROM __encfix_packs
  WHERE NOT shared_outside
  ORDER BY new_hash, old_pack_id
) f
WHERE p.pack_id = f.old_pack_id
  AND NOT EXISTS (
    SELECT 1 FROM landwatch.lw_attr_pack x WHERE x.pack_hash = f.new_hash
  );

-- Shared packs (or a second candidate with the same fixed hash): make sure the
-- fixed pack exists; reuse it on hash collision.
INSERT INTO landwatch.lw_attr_pack (pack_hash, pack_json)
SELECT DISTINCT ON (new_hash) new_hash, new_json
FROM __encfix_packs
ORDER BY new_hash, old_pack_id
ON CONFLICT (pack_hash) DO NOTHING;

-- Repoint this dataset's hist rows still on a broken pack (no-op for packs
-- updated in place, since their pack_id now carries new_hash).
UPDATE landwatch.lw_feature_attr_pack_hist h
SET pack_id = p.pack_id
FROM __encfix_packs f
JOIN landwatch.lw_attr_pack p ON p.pack_hash = f.new_hash
WHERE h.dataset_id = (SELECT dataset_id FROM __encfix_cfg)
  AND h.pack_id = f.old_pack_id
  AND h.pack_id <> p.pack_id;

-- Drop broken packs nobody references anymore (pack_hash = old_hash excludes
-- the packs updated in place).
DELETE FROM landwatch.lw_attr_pack p
USING __encfix_packs f
WHERE p.pack_id = f.old_pack_id
  AND p.pack_hash = f.old_hash
  AND NOT EXISTS (
    SELECT 1 FROM landwatch.lw_feature_attr_pack_hist h WHERE h.pack_id = p.pack_id
  );

-- ---------------------------------------------------------------------------
-- 2) Feature state hashes. state.attr_hash always equals the hash of the pack
--    the state was computed from, so map old_hash -> new hashes; this also
--    covers absent features (is_present = FALSE) whose hist row is closed.
--    snapshot_date / current_version_id are left alone (no new version).
-- ---------------------------------------------------------------------------
UPDATE landwatch.lw_feature_state s
SET attr_hash = f.new_hash,
    attr_compare_hash = f.new_compare_hash,
    tooltip_hash = f.new_tooltip_hash,
    updated_at = now()
FROM __encfix_packs f
WHERE s.dataset_id = (SELECT dataset_id FROM __encfix_cfg)
  AND s.attr_hash = f.old_hash;

-- ---------------------------------------------------------------------------
-- 3) feature_key: only features keyed by the content fallback hash (none for
--    BIOMAS, keyed by cd_bioma). Keeps feature_id stable for analysis_result.
-- ---------------------------------------------------------------------------
UPDATE landwatch.lw_feature lf
SET feature_key = x.new_fk
FROM __encfix_features x
WHERE lf.dataset_id = (SELECT dataset_id FROM __encfix_cfg)
  AND lf.feature_id = x.feature_id
  AND x.rekey
  AND lf.feature_key = x.old_fk
  AND x.new_fk <> x.old_fk;

-- ---------------------------------------------------------------------------
-- 4) Caches and app-side copies + post-checks.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_dataset_id bigint := (SELECT dataset_id FROM __encfix_cfg);
  v_code text := (SELECT dataset_code FROM __encfix_cfg);
  v_kind "char";
  v_stale boolean;
  v_attrs_refreshed boolean := FALSE;
  v_rekeyed boolean := EXISTS (SELECT 1 FROM __encfix_features WHERE rekey AND new_fk <> old_fk);
  v_n bigint;
BEGIN
  -- 4a) App rows that captured the old feature_key (natural_id falls back to
  --     feature_key in the API). BIOMAS is excluded from attachments, so this
  --     is normally empty; only runs when something was rekeyed.
  IF v_rekeyed THEN
    IF to_regclass('app.attachment_target') IS NOT NULL THEN
      UPDATE app.attachment_target t SET feature_key = x.new_fk
      FROM __encfix_features x
      WHERE x.rekey AND t.dataset_code = v_code AND t.feature_key = x.old_fk;
      UPDATE app.attachment_target t SET natural_id = x.new_fk
      FROM __encfix_features x
      WHERE x.rekey AND t.dataset_code = v_code AND t.natural_id = x.old_fk;
    END IF;
    IF to_regclass('app.analysis_attachment_effective') IS NOT NULL THEN
      UPDATE app.analysis_attachment_effective t SET feature_key = x.new_fk
      FROM __encfix_features x
      WHERE x.rekey AND t.dataset_code = v_code AND t.feature_key = x.old_fk;
      UPDATE app.analysis_attachment_effective t SET natural_id = x.new_fk
      FROM __encfix_features x
      WHERE x.rekey AND t.dataset_code = v_code AND t.natural_id = x.old_fk;
    END IF;
    RAISE NOTICE USING MESSAGE =
      'encfix: feature_key changed; rebuild PMTiles: LANDWATCH_PMTILES_BUILD_ENABLED=true '
      || 'python apps/Versionamento/build_pmtiles.py --dataset-codes ' || v_code;
  END IF;

  -- 4b) mv_feature_active_attrs_light (holds feature_key).
  SELECT c.relkind INTO v_kind
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'landwatch' AND c.relname = 'mv_feature_active_attrs_light';
  IF v_kind IN ('r', 'p') THEN
    SELECT EXISTS (
      SELECT 1
      FROM landwatch.mv_feature_active_attrs_light l
      JOIN landwatch.lw_feature f ON f.feature_id = l.feature_id
      WHERE l.dataset_id = v_dataset_id
        AND l.feature_key IS DISTINCT FROM f.feature_key
    ) INTO v_stale;
    IF v_stale THEN
      PERFORM * FROM landwatch.refresh_feature_active_attrs_light_cache(ARRAY[v_code]);
      v_attrs_refreshed := TRUE;
      RAISE NOTICE 'encfix: rebuilt mv_feature_active_attrs_light for the dataset';
    END IF;
  ELSIF v_kind = 'm' THEN
    RAISE NOTICE USING MESSAGE =
      'encfix: mv_feature_active_attrs_light is a materialized view; run after commit: '
      || 'python apps/Versionamento/bulk_ingest.py --refresh-mvs-only --tile-cache-dataset-codes ' || v_code;
  END IF;

  -- 4c) mv_feature_tooltip_active (display_name/natural_id from pack_json).
  SELECT c.relkind INTO v_kind
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'landwatch' AND c.relname = 'mv_feature_tooltip_active';
  IF v_kind IN ('r', 'p') THEN
    SELECT EXISTS (
      SELECT 1
      FROM landwatch.mv_feature_tooltip_active t
      LEFT JOIN landwatch.lw_feature_attr_pack_hist h
        ON h.dataset_id = t.dataset_id
       AND h.feature_id = t.feature_id
       AND h.valid_to IS NULL
      LEFT JOIN landwatch.lw_attr_pack p ON p.pack_id = h.pack_id
      WHERE t.dataset_id = v_dataset_id
        AND (
          t.display_name IS DISTINCT FROM pg_temp.__encfix_tooltip_json(p.pack_json)->>'display_name'
          OR t.natural_id IS DISTINCT FROM pg_temp.__encfix_tooltip_json(p.pack_json)->>'natural_id'
        )
    ) INTO v_stale;
    IF v_stale OR v_attrs_refreshed THEN
      PERFORM * FROM landwatch.refresh_feature_tooltip_active_cache(ARRAY[v_code]);
      RAISE NOTICE 'encfix: rebuilt mv_feature_tooltip_active for the dataset';
    END IF;
  ELSIF v_kind = 'm' THEN
    RAISE NOTICE USING MESSAGE =
      'encfix: mv_feature_tooltip_active is a materialized view; run after commit: '
      || 'python apps/Versionamento/bulk_ingest.py --refresh-mvs-only --tile-cache-dataset-codes ' || v_code;
  END IF;

  -- 4d) Cached analysis details with broken biome names (rebuilt on next read).
  IF v_code = 'BIOMAS' AND to_regclass('app.analysis_cache') IS NOT NULL
     AND NOT has_table_privilege('app.analysis_cache', 'DELETE') THEN
    RAISE WARNING 'encfix: no DELETE privilege on app.analysis_cache; cached analyses keep broken biome names until their TTL expires';
  ELSIF v_code = 'BIOMAS' AND to_regclass('app.analysis_cache') IS NOT NULL THEN
    DELETE FROM app.analysis_cache c
    WHERE jsonb_typeof(c.payload->'detail'->'biomas') = 'array'
      AND (
        strpos((c.payload->'detail'->'biomas')::text, chr(195)) > 0
        OR strpos((c.payload->'detail'->'biomas')::text, chr(194)) > 0
      );
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RAISE NOTICE USING MESSAGE = 'encfix: deleted ' || v_n || ' app.analysis_cache row(s) with broken biome names';
  END IF;

  -- 4e) Post-checks: nothing fixable left, hashes consistent.
  SELECT count(*) INTO v_n
  FROM landwatch.lw_attr_pack p
  WHERE p.pack_id IN (
      SELECT h.pack_id FROM landwatch.lw_feature_attr_pack_hist h WHERE h.dataset_id = v_dataset_id
    )
    AND pg_temp.__encfix_pack(p.pack_json) IS DISTINCT FROM p.pack_json;
  IF v_n > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'post-check: ' || v_n || ' pack(s) still fixable';
  END IF;

  SELECT count(*) INTO v_n
  FROM landwatch.lw_feature_state s
  JOIN landwatch.lw_feature_attr_pack_hist h
    ON h.dataset_id = s.dataset_id AND h.feature_id = s.feature_id AND h.valid_to IS NULL
  JOIN landwatch.lw_attr_pack p ON p.pack_id = h.pack_id
  WHERE s.dataset_id = v_dataset_id
    AND h.pack_id IN (
      SELECT pk.pack_id FROM landwatch.lw_attr_pack pk JOIN __encfix_packs f ON f.new_hash = pk.pack_hash
    )
    AND (s.attr_hash IS DISTINCT FROM p.pack_hash OR p.pack_hash <> md5(p.pack_json::text));
  IF v_n > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'post-check: ' || v_n || ' repaired feature(s) with state.attr_hash <> pack_hash';
  END IF;
END $$;

COMMIT;

-- ---------------------------------------------------------------------------
-- Report (single result set so a psycopg2 runner sees everything):
-- one row per hist row of the dataset, with hash checks and, repeated on each
-- row, how many of the dataset's packs still contain 'Ã' (chr 195) / 'Â' (chr 194).
-- Expected after the fix: *_ok all true (NULL on closed hist rows), both counts 0.
-- ---------------------------------------------------------------------------
SELECT
  cfg.dataset_code,
  h.feature_id,
  f.feature_key,
  h.version_id,
  h.valid_from,
  h.valid_to,
  p.pack_id,
  p.pack_json,
  p.pack_hash = md5(p.pack_json::text) AS pack_hash_ok,
  CASE WHEN h.valid_to IS NULL THEN s.attr_hash = p.pack_hash END AS state_attr_hash_ok,
  CASE WHEN h.valid_to IS NULL
       THEN s.attr_compare_hash = md5((p.pack_json - cfg.hash_exclude_keys)::text) END AS state_compare_hash_ok,
  CASE WHEN h.valid_to IS NULL
       THEN s.tooltip_hash = md5(pg_temp.__encfix_tooltip_json(p.pack_json)::text) END AS state_tooltip_hash_ok,
  (
    SELECT count(DISTINCT h2.pack_id)
    FROM landwatch.lw_feature_attr_pack_hist h2
    JOIN landwatch.lw_attr_pack p2 ON p2.pack_id = h2.pack_id
    WHERE h2.dataset_id = cfg.dataset_id
      AND strpos(p2.pack_json::text, chr(195)) > 0
  ) AS remaining_packs_with_atilde,
  (
    SELECT count(DISTINCT h2.pack_id)
    FROM landwatch.lw_feature_attr_pack_hist h2
    JOIN landwatch.lw_attr_pack p2 ON p2.pack_id = h2.pack_id
    WHERE h2.dataset_id = cfg.dataset_id
      AND strpos(p2.pack_json::text, chr(194)) > 0
  ) AS remaining_packs_with_acirc
FROM __encfix_cfg cfg
JOIN landwatch.lw_feature_attr_pack_hist h ON h.dataset_id = cfg.dataset_id
JOIN landwatch.lw_attr_pack p ON p.pack_id = h.pack_id
JOIN landwatch.lw_feature f ON f.feature_id = h.feature_id
LEFT JOIN landwatch.lw_feature_state s
  ON s.dataset_id = h.dataset_id AND s.feature_id = h.feature_id
ORDER BY h.feature_id, h.valid_from;
