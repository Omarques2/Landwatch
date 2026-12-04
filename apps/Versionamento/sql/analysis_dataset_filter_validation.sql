-- apps/Versionamento/sql/analysis_dataset_filter_validation.sql
-- Set :car to a CAR with intersections, e.g. psql -v car="'MT-5107...'" -f ...

-- 1. Without the argument = with NULL = all datasets (expect three equal counts)
SELECT
  (SELECT count(*) FROM landwatch.fn_intersections_current_area(:car)) AS no_arg,
  (SELECT count(*) FROM landwatch.fn_intersections_current_area(:car, NULL)) AS null_arg,
  (SELECT count(*) FROM landwatch.fn_intersections_current_area(
     :car, ARRAY(SELECT dataset_id FROM landwatch.lw_dataset))) AS all_ids;

-- 2. Restricted to UCs: only the SICAR base row and UNIDADES_CONSERVACAO remain
SELECT DISTINCT category_code, dataset_code
FROM landwatch.fn_intersections_current_area(
  :car,
  p_dataset_ids => ARRAY(SELECT dataset_id FROM landwatch.lw_dataset WHERE code = 'UNIDADES_CONSERVACAO')
)
ORDER BY 1, 2;

-- 3. As-of with the same filter
SELECT DISTINCT dataset_code
FROM landwatch.fn_intersections_asof_area(
  :car, current_date - 30,
  p_dataset_ids => ARRAY(SELECT dataset_id FROM landwatch.lw_dataset WHERE code = 'UNIDADES_CONSERVACAO')
)
ORDER BY 1;

-- 4. Only one overload per function (expect 6 rows, one per name)
SELECT p.proname, pg_get_function_identity_arguments(p.oid)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'landwatch'
  AND p.proname IN ('fn_intersections_current_simple', 'fn_intersections_current_area',
                    'fn_intersections_current_area_geom', 'fn_intersections_asof_area_geom',
                    'fn_intersections_asof_area_legacy', 'fn_intersections_asof_area')
ORDER BY 1;
