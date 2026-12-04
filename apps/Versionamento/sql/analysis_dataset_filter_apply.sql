-- Adds p_dataset_ids (analysis categories) to the intersection functions.
-- Generated from create_functions.sql. Safe for the current API: calls without
-- the new argument keep the old behavior (DEFAULT NULL = all datasets).
BEGIN;
DROP FUNCTION IF EXISTS landwatch.fn_intersections_current_simple(text);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_current_area(text);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_current_area_geom(geometry);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area_geom(geometry, date);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area_legacy(text, date);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area(text, date);

CREATE OR REPLACE FUNCTION landwatch.fn_intersections_current_simple(p_cod_imovel text, p_dataset_ids bigint[] DEFAULT NULL)
RETURNS TABLE (
  category_code text,
  dataset_code text,
  snapshot_date date,
  feature_id bigint,
  geom_id bigint,
  geom geometry
)
LANGUAGE sql
STABLE
AS $$
  WITH sicar_feature AS (
    SELECT
      f.dataset_id,
      f.feature_id,
      a.geom_id AS sicar_geom_id,
      a.geom AS sicar_geom
    FROM landwatch.lw_feature f
    JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    JOIN landwatch.mv_feature_geom_active a
      ON a.dataset_id = f.dataset_id
     AND a.feature_id = f.feature_id
    WHERE c.code = 'SICAR'
      AND f.feature_key = p_cod_imovel
  )
  SELECT
    'SICAR' AS category_code,
    d.code AS dataset_code,
    NULL::date AS snapshot_date,
    f.feature_id,
    s.sicar_geom_id AS geom_id,
    s.sicar_geom AS geom
  FROM sicar_feature s
  JOIN landwatch.lw_feature f
    ON f.dataset_id = s.dataset_id
   AND f.feature_id = s.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id

  UNION ALL

  SELECT
    c.code AS category_code,
    d.code AS dataset_code,
    v.snapshot_date AS snapshot_date,
    f.feature_id,
    a.geom_id AS geom_id,
    a.geom AS geom
  FROM sicar_feature s
  JOIN landwatch.mv_feature_geom_active a ON TRUE
  JOIN landwatch.lw_feature f
    ON f.dataset_id = a.dataset_id
   AND f.feature_id = a.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
  JOIN landwatch.lw_category c ON c.category_id = d.category_id
  JOIN landwatch.lw_dataset_version v ON v.version_id = a.version_id
  WHERE c.code NOT IN ('SICAR', 'DETER')
    AND (p_dataset_ids IS NULL OR a.dataset_id = ANY(p_dataset_ids))
    AND a.geom && s.sicar_geom
    AND ST_Intersects(s.sicar_geom, a.geom)
  ORDER BY dataset_code, feature_id;
$$;

CREATE OR REPLACE FUNCTION landwatch.fn_intersections_current_area(p_cod_imovel text, p_dataset_ids bigint[] DEFAULT NULL)
RETURNS TABLE (
  category_code text,
  dataset_code text,
  snapshot_date date,
  feature_id bigint,
  geom_id bigint,
  geom geometry,
  sicar_area_m2 numeric,
  feature_area_m2 numeric,
  overlap_area_m2 numeric,
  overlap_pct_of_sicar numeric
)
LANGUAGE sql
STABLE
AS $$
  WITH sicar_feature AS (
    SELECT
      f.dataset_id,
      f.feature_id,
      a.geom_id AS sicar_geom_id,
      a.geom AS sicar_geom
    FROM landwatch.lw_feature f
    JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    JOIN landwatch.mv_feature_geom_active a
      ON a.dataset_id = f.dataset_id
     AND a.feature_id = f.feature_id
    WHERE c.code = 'SICAR'
      AND f.feature_key = p_cod_imovel
  )
  SELECT
    'SICAR' AS category_code,
    d.code AS dataset_code,
    NULL::date AS snapshot_date,
    f.feature_id,
    s.sicar_geom_id AS geom_id,
    s.sicar_geom AS geom,
    ST_Area(s.sicar_geom::geography) AS sicar_area_m2,
    NULL::numeric AS feature_area_m2,
    NULL::numeric AS overlap_area_m2,
    NULL::numeric AS overlap_pct_of_sicar
  FROM sicar_feature s
  JOIN landwatch.lw_feature f
    ON f.dataset_id = s.dataset_id
   AND f.feature_id = s.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id

  UNION ALL

  SELECT
    c.code AS category_code,
    d.code AS dataset_code,
    v.snapshot_date AS snapshot_date,
    f.feature_id,
    a.geom_id AS geom_id,
    a.geom AS geom,
    ST_Area(s.sicar_geom::geography) AS sicar_area_m2,
    ST_Area(a.geom::geography) AS feature_area_m2,
    ST_Area(ST_Intersection(s.sicar_geom, a.geom)::geography) AS overlap_area_m2,
    CASE
      WHEN ST_Area(s.sicar_geom::geography) = 0 THEN 0
      ELSE ST_Area(ST_Intersection(s.sicar_geom, a.geom)::geography)
           / ST_Area(s.sicar_geom::geography) * 100
    END AS overlap_pct_of_sicar
  FROM sicar_feature s
  JOIN landwatch.mv_feature_geom_active a ON TRUE
  JOIN landwatch.lw_feature f
    ON f.dataset_id = a.dataset_id
   AND f.feature_id = a.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
  JOIN landwatch.lw_category c ON c.category_id = d.category_id
  JOIN landwatch.lw_dataset_version v ON v.version_id = a.version_id
  WHERE c.code NOT IN ('SICAR', 'DETER')
    AND (p_dataset_ids IS NULL OR a.dataset_id = ANY(p_dataset_ids))
    AND a.geom && s.sicar_geom
    AND ST_Intersects(s.sicar_geom, a.geom)
  ORDER BY dataset_code, feature_id;
$$;

CREATE OR REPLACE FUNCTION landwatch.fn_intersections_current_area_geom(p_subject geometry, p_dataset_ids bigint[] DEFAULT NULL)
RETURNS TABLE (
  category_code text,
  dataset_code text,
  snapshot_date date,
  feature_id bigint,
  geom_id bigint,
  geom geometry,
  sicar_area_m2 numeric,
  feature_area_m2 numeric,
  overlap_area_m2 numeric,
  overlap_pct_of_sicar numeric
)
LANGUAGE sql
STABLE
AS $$
  WITH subject AS (
    -- Normalize the subject to the landwatch dataset SRID (4674 / SIRGAS 2000)
    -- so ST_Intersects/ST_Intersection don't fail on mixed SRIDs. The radius
    -- circle arrives as 4326 (geography buffer); CAR subjects are already 4674.
    -- subject_area_m2 is taken from the geography cast (SRID-agnostic, meters).
    SELECT ST_Transform(p_subject, 4674) AS geom,
           ST_Area(p_subject::geography) AS subject_area_m2
  )
  SELECT
    c.code AS category_code,
    d.code AS dataset_code,
    v.snapshot_date AS snapshot_date,
    f.feature_id,
    a.geom_id AS geom_id,
    a.geom AS geom,
    s.subject_area_m2 AS sicar_area_m2,
    ST_Area(a.geom::geography) AS feature_area_m2,
    ST_Area(ST_Intersection(s.geom, a.geom)::geography) AS overlap_area_m2,
    CASE
      WHEN s.subject_area_m2 = 0 THEN 0
      ELSE ST_Area(ST_Intersection(s.geom, a.geom)::geography)
           / s.subject_area_m2 * 100
    END AS overlap_pct_of_sicar
  FROM subject s
  JOIN landwatch.mv_feature_geom_active a ON TRUE
  JOIN landwatch.lw_feature f
    ON f.dataset_id = a.dataset_id
   AND f.feature_id = a.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
  JOIN landwatch.lw_category c ON c.category_id = d.category_id
  JOIN landwatch.lw_dataset_version v ON v.version_id = a.version_id
  WHERE c.code NOT IN ('SICAR', 'DETER')
    AND (p_dataset_ids IS NULL OR a.dataset_id = ANY(p_dataset_ids))
    AND a.geom && s.geom
    AND ST_Intersects(s.geom, a.geom)
  ORDER BY dataset_code, feature_id;
$$;

CREATE OR REPLACE FUNCTION landwatch.fn_intersections_asof_area_geom(
  p_subject geometry,
  p_as_of_date date,
  p_dataset_ids bigint[] DEFAULT NULL
)
RETURNS TABLE (
  category_code text,
  dataset_code text,
  snapshot_date date,
  feature_id bigint,
  geom_id bigint,
  geom geometry,
  sicar_area_m2 numeric,
  feature_area_m2 numeric,
  overlap_area_m2 numeric,
  overlap_pct_of_sicar numeric
)
LANGUAGE sql
STABLE
AS $$
  WITH subject AS (
    -- Normalize the subject to the landwatch dataset SRID (4674 / SIRGAS 2000)
    -- so ST_Intersects/ST_Intersection don't fail on mixed SRIDs. The radius
    -- circle arrives as 4326 (geography buffer); CAR subjects are already 4674.
    -- subject_area_m2 is taken from the geography cast (SRID-agnostic, meters).
    SELECT ST_Transform(p_subject, 4674) AS geom,
           ST_Area(p_subject::geography) AS subject_area_m2
  )
  SELECT
    candidates.category_code,
    candidates.dataset_code,
    candidates.snapshot_date,
    candidates.feature_id,
    candidates.geom_id,
    candidates.geom,
    s.subject_area_m2 AS sicar_area_m2,
    ST_Area(candidates.geom::geography) AS feature_area_m2,
    ST_Area(overlap.overlap_geom::geography) AS overlap_area_m2,
    CASE
      WHEN s.subject_area_m2 = 0 THEN 0
      ELSE ST_Area(overlap.overlap_geom::geography) / s.subject_area_m2 * 100
    END AS overlap_pct_of_sicar
  FROM subject s
  CROSS JOIN LATERAL (
    SELECT
      c.code AS category_code,
      d.code AS dataset_code,
      v.snapshot_date AS snapshot_date,
      f.feature_id,
      h.geom_id,
      g.geom
    FROM landwatch.lw_geom_store g
    JOIN landwatch.lw_feature_geom_hist h
      ON h.geom_id = g.geom_id
     AND h.valid_from <= p_as_of_date
     AND (h.valid_to IS NULL OR h.valid_to > p_as_of_date)
    JOIN landwatch.lw_feature f
      ON f.dataset_id = h.dataset_id
     AND f.feature_id = h.feature_id
    JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    JOIN landwatch.lw_dataset_version v ON v.version_id = h.version_id
    WHERE c.code NOT IN ('SICAR', 'DETER')
      AND (p_dataset_ids IS NULL OR h.dataset_id = ANY(p_dataset_ids))
      AND g.geom && s.geom
      AND ST_Intersects(s.geom, g.geom)
  ) candidates
  CROSS JOIN LATERAL (
    SELECT ST_Intersection(s.geom, candidates.geom) AS overlap_geom
  ) overlap
  WHERE NOT ST_IsEmpty(overlap.overlap_geom)
  ORDER BY dataset_code, feature_id;
$$;

CREATE OR REPLACE FUNCTION landwatch.fn_intersections_asof_area_legacy(p_cod_imovel text, p_as_of_date date, p_dataset_ids bigint[] DEFAULT NULL)
RETURNS TABLE (
  category_code text,
  dataset_code text,
  snapshot_date date,
  feature_id bigint,
  geom_id bigint,
  geom geometry,
  sicar_area_m2 numeric,
  feature_area_m2 numeric,
  overlap_area_m2 numeric,
  overlap_pct_of_sicar numeric
)
LANGUAGE sql
STABLE
AS $$
  WITH sicar_feature AS (
    SELECT
      f.dataset_id,
      f.feature_id,
      h.geom_id AS sicar_geom_id,
      g.geom AS sicar_geom
    FROM landwatch.lw_feature f
    JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    JOIN landwatch.lw_feature_geom_hist h
      ON h.dataset_id = f.dataset_id
     AND h.feature_id = f.feature_id
     AND h.valid_from <= p_as_of_date
     AND (h.valid_to IS NULL OR h.valid_to > p_as_of_date)
    JOIN landwatch.lw_geom_store g ON g.geom_id = h.geom_id
    WHERE c.code = 'SICAR'
      AND f.feature_key = p_cod_imovel
  )
  SELECT
    'SICAR' AS category_code,
    d.code AS dataset_code,
    NULL::date AS snapshot_date,
    f.feature_id,
    s.sicar_geom_id AS geom_id,
    s.sicar_geom AS geom,
    ST_Area(s.sicar_geom::geography) AS sicar_area_m2,
    NULL::numeric AS feature_area_m2,
    NULL::numeric AS overlap_area_m2,
    NULL::numeric AS overlap_pct_of_sicar
  FROM sicar_feature s
  JOIN landwatch.lw_feature f
    ON f.dataset_id = s.dataset_id
   AND f.feature_id = s.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id

  UNION ALL

  SELECT
    c.code AS category_code,
    d.code AS dataset_code,
    v.snapshot_date AS snapshot_date,
    f.feature_id,
    h.geom_id AS geom_id,
    g.geom AS geom,
    ST_Area(s.sicar_geom::geography) AS sicar_area_m2,
    ST_Area(g.geom::geography) AS feature_area_m2,
    ST_Area(ST_Intersection(s.sicar_geom, g.geom)::geography) AS overlap_area_m2,
    CASE
      WHEN ST_Area(s.sicar_geom::geography) = 0 THEN 0
      ELSE ST_Area(ST_Intersection(s.sicar_geom, g.geom)::geography)
           / ST_Area(s.sicar_geom::geography) * 100
    END AS overlap_pct_of_sicar
  FROM sicar_feature s
  JOIN landwatch.lw_feature_geom_hist h
    ON h.valid_from <= p_as_of_date
   AND (h.valid_to IS NULL OR h.valid_to > p_as_of_date)
  JOIN landwatch.lw_geom_store g ON g.geom_id = h.geom_id
  JOIN landwatch.lw_feature f
    ON f.dataset_id = h.dataset_id
   AND f.feature_id = h.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
  JOIN landwatch.lw_category c ON c.category_id = d.category_id
  JOIN landwatch.lw_dataset_version v ON v.version_id = h.version_id
  WHERE c.code NOT IN ('SICAR', 'DETER')
    AND (p_dataset_ids IS NULL OR h.dataset_id = ANY(p_dataset_ids))
    AND g.geom && s.sicar_geom
    AND ST_Intersects(s.sicar_geom, g.geom)
  ORDER BY dataset_code, feature_id;
$$;

CREATE OR REPLACE FUNCTION landwatch.fn_intersections_asof_area(p_cod_imovel text, p_as_of_date date, p_dataset_ids bigint[] DEFAULT NULL)
RETURNS TABLE (
  category_code text,
  dataset_code text,
  snapshot_date date,
  feature_id bigint,
  geom_id bigint,
  geom geometry,
  sicar_area_m2 numeric,
  feature_area_m2 numeric,
  overlap_area_m2 numeric,
  overlap_pct_of_sicar numeric
)
LANGUAGE sql
STABLE
AS $$
  WITH sicar_feature AS (
    SELECT
      f.dataset_id,
      f.feature_id,
      h.geom_id AS sicar_geom_id,
      g.geom AS sicar_geom
    FROM landwatch.lw_feature f
    JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    JOIN landwatch.lw_feature_geom_hist h
      ON h.dataset_id = f.dataset_id
     AND h.feature_id = f.feature_id
     AND h.valid_from <= p_as_of_date
     AND (h.valid_to IS NULL OR h.valid_to > p_as_of_date)
    JOIN landwatch.lw_geom_store g ON g.geom_id = h.geom_id
    WHERE c.code = 'SICAR'
      AND f.feature_key = p_cod_imovel
  ),
  sicar_metrics AS (
    SELECT
      s.dataset_id,
      s.feature_id,
      s.sicar_geom_id,
      s.sicar_geom,
      ST_Area(s.sicar_geom::geography) AS sicar_area_m2
    FROM sicar_feature s
  )
  SELECT
    'SICAR' AS category_code,
    d.code AS dataset_code,
    NULL::date AS snapshot_date,
    f.feature_id,
    s.sicar_geom_id AS geom_id,
    s.sicar_geom AS geom,
    s.sicar_area_m2,
    NULL::numeric AS feature_area_m2,
    NULL::numeric AS overlap_area_m2,
    NULL::numeric AS overlap_pct_of_sicar
  FROM sicar_metrics s
  JOIN landwatch.lw_feature f
    ON f.dataset_id = s.dataset_id
   AND f.feature_id = s.feature_id
  JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id

  UNION ALL

  SELECT
    candidates.category_code,
    candidates.dataset_code,
    candidates.snapshot_date,
    candidates.feature_id,
    candidates.geom_id,
    candidates.geom,
    s.sicar_area_m2,
    ST_Area(candidates.geom::geography) AS feature_area_m2,
    ST_Area(overlap.overlap_geom::geography) AS overlap_area_m2,
    CASE
      WHEN s.sicar_area_m2 = 0 THEN 0
      ELSE ST_Area(overlap.overlap_geom::geography) / s.sicar_area_m2 * 100
    END AS overlap_pct_of_sicar
  FROM sicar_metrics s
  CROSS JOIN LATERAL (
    SELECT
      c.code AS category_code,
      d.code AS dataset_code,
      v.snapshot_date AS snapshot_date,
      f.feature_id,
      h.geom_id,
      g.geom
    FROM landwatch.lw_geom_store g
    JOIN landwatch.lw_feature_geom_hist h
      ON h.geom_id = g.geom_id
     AND h.valid_from <= p_as_of_date
     AND (h.valid_to IS NULL OR h.valid_to > p_as_of_date)
    JOIN landwatch.lw_feature f
      ON f.dataset_id = h.dataset_id
     AND f.feature_id = h.feature_id
    JOIN landwatch.lw_dataset d ON d.dataset_id = f.dataset_id
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    JOIN landwatch.lw_dataset_version v ON v.version_id = h.version_id
    WHERE c.code NOT IN ('SICAR', 'DETER')
      AND (p_dataset_ids IS NULL OR h.dataset_id = ANY(p_dataset_ids))
      AND g.geom && s.sicar_geom
      AND ST_Intersects(s.sicar_geom, g.geom)
  ) candidates
  CROSS JOIN LATERAL (
    SELECT ST_Intersection(s.sicar_geom, candidates.geom) AS overlap_geom
  ) overlap
  WHERE NOT ST_IsEmpty(overlap.overlap_geom)
  ORDER BY dataset_code, feature_id;
$$;

COMMIT;
