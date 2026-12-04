import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import geopandas as gpd
from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from jobs.steps.ucs_overrides import (  # noqa: E402
    DEFAULT_OVERRIDES_ROOT,
    UcsOverridesError,
    apply_ucs_overrides,
    load_ucs_overrides,
)


def _poly(x0: float, y0: float, size: float = 1.0) -> Polygon:
    return Polygon([(x0, y0), (x0 + size, y0), (x0 + size, y0 + size), (x0, y0 + size), (x0, y0)])


ITEM_CANTAO = {
    "zip_name": "Parque Estadual do Cantão",
    "replaces_cnuc_code": "0000.17.1487",
    "nome_uc": "PARQUE ESTADUAL DO CANTÃO",
    "categoria": "Parque",
    "grupo": "Proteção Integral",
    "esfera": "Estadual",
}


class UcsOverridesTest(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="ucs_overrides_test_"))
        self.addCleanup(lambda: shutil.rmtree(self.tmp_dir, ignore_errors=True))

    def _write_set(self, items, names, geoms, set_name="tocantins", crs="EPSG:4674"):
        set_dir = self.tmp_dir / set_name
        set_dir.mkdir(parents=True, exist_ok=True)
        gpd.GeoDataFrame({"Unidades": names}, geometry=geoms, crs=crs).to_file(
            set_dir / "ucs.shp", driver="ESRI Shapefile", encoding="UTF-8"
        )
        (set_dir / "overrides.json").write_text(
            json.dumps(
                {
                    "source": "ESTADUAL_TO",
                    "shapefile": "ucs.shp",
                    "name_field": "Unidades",
                    "key_suffix": "-TO",
                    "items": items,
                },
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        return self.tmp_dir

    def _prepared(self, rows):
        return gpd.GeoDataFrame(
            [
                {
                    "cnuc_code": code,
                    "nome_uc": name,
                    "categoria": "Parque",
                    "grupo": "Proteção Integral",
                    "esfera": "Estadual",
                    "source": source,
                    "geometry": geom,
                }
                for code, name, source, geom in rows
            ],
            geometry="geometry",
            crs="EPSG:4674",
        )

    def test_load_dissolves_polygons_sharing_the_same_name(self):
        root = self._write_set(
            [ITEM_CANTAO],
            ["Parque Estadual do Cantão", "Parque Estadual do Cantão", "Outra UC"],
            [_poly(0, 0), _poly(1, 0), _poly(50, 50)],
        )

        sets = load_ucs_overrides(root)

        self.assertEqual(len(sets), 1)
        self.assertEqual(sets[0].source, "ESTADUAL_TO")
        self.assertEqual(len(sets[0].items), 1)
        self.assertAlmostEqual(sets[0].items.geometry.iloc[0].area, 2.0)

    def test_load_fails_when_item_name_is_missing_from_shapefile(self):
        root = self._write_set([ITEM_CANTAO], ["Outra UC"], [_poly(0, 0)])

        with self.assertRaises(UcsOverridesError):
            load_ucs_overrides(root)

    def test_apply_replaces_cnuc_row_with_override_under_new_key(self):
        root = self._write_set([ITEM_CANTAO], ["Parque Estadual do Cantão"], [_poly(0, 0, 2)])
        prepared = self._prepared(
            [
                ("0000.17.1487", "PARQUE ESTADUAL DO CANTÃO", "CNUC_COMPLEMENTAR", _poly(0.1, 0.1, 2)),
                ("0000.00.0001", "OUTRA", "FEDERAL", _poly(30, 30)),
            ]
        )

        out, metrics = apply_ucs_overrides(prepared, load_ucs_overrides(root))

        codes = set(out["cnuc_code"])
        self.assertNotIn("0000.17.1487", codes)
        self.assertIn("0000.17.1487-TO", codes)
        self.assertIn("0000.00.0001", codes)
        row = out[out["cnuc_code"] == "0000.17.1487-TO"].iloc[0]
        self.assertEqual(row["source"], "ESTADUAL_TO")
        self.assertEqual(row["nome_uc"], "PARQUE ESTADUAL DO CANTÃO")
        self.assertEqual(row["grupo"], "Proteção Integral")
        self.assertTrue(row.geometry.equals(_poly(0, 0, 2)))
        self.assertEqual(metrics["overrides_replaced"], 1)
        self.assertEqual(metrics["overrides_added"], 1)
        self.assertEqual(metrics["overrides_replaced_missing"], 0)

    def test_apply_still_adds_override_when_replaced_code_is_absent(self):
        root = self._write_set([ITEM_CANTAO], ["Parque Estadual do Cantão"], [_poly(0, 0, 2)])
        prepared = self._prepared([("0000.00.0001", "OUTRA", "FEDERAL", _poly(30, 30))])

        out, metrics = apply_ucs_overrides(prepared, load_ucs_overrides(root))

        self.assertIn("0000.17.1487-TO", set(out["cnuc_code"]))
        self.assertEqual(metrics["overrides_replaced"], 0)
        self.assertEqual(metrics["overrides_replaced_missing"], 1)

    def test_apply_fails_when_unlisted_row_covers_override_geometry(self):
        # CNUC recodificou a UC: o codigo antigo some e um novo codigo traz a mesma area.
        root = self._write_set([ITEM_CANTAO], ["Parque Estadual do Cantão"], [_poly(0, 0, 2)])
        prepared = self._prepared(
            [("0000.17.9999", "PARQUE ESTADUAL DO CANTÃO", "CNUC_COMPLEMENTAR", _poly(0.1, 0.1, 2))]
        )

        with self.assertRaises(UcsOverridesError) as ctx:
            apply_ucs_overrides(prepared, load_ucs_overrides(root))
        self.assertIn("0000.17.9999", str(ctx.exception))

    def test_apply_allows_partial_overlap_with_other_ucs(self):
        # Parque pequeno dentro de uma APA grande: sobreposicao legitima.
        root = self._write_set([ITEM_CANTAO], ["Parque Estadual do Cantão"], [_poly(0, 0, 1)])
        prepared = self._prepared(
            [("0000.17.1501", "APA ILHA DO BANANAL/CANTÃO", "CNUC_COMPLEMENTAR", _poly(-5, -5, 20))]
        )

        out, _ = apply_ucs_overrides(prepared, load_ucs_overrides(root))

        self.assertEqual(set(out["cnuc_code"]), {"0000.17.1501", "0000.17.1487-TO"})

    def test_apply_reprojects_override_geometry_to_prepared_crs(self):
        root = self._write_set(
            [ITEM_CANTAO], ["Parque Estadual do Cantão"], [_poly(-49, -10, 0.5)], crs="EPSG:4618"
        )
        prepared = self._prepared([("0000.00.0001", "OUTRA", "FEDERAL", _poly(30, 30))])

        out, _ = apply_ucs_overrides(prepared, load_ucs_overrides(root))

        self.assertEqual(out.crs.to_epsg(), 4674)
        geom = out[out["cnuc_code"] == "0000.17.1487-TO"].geometry.iloc[0]
        self.assertFalse(geom.equals(_poly(-49, -10, 0.5)))
        self.assertAlmostEqual(geom.bounds[0], -49, places=2)

    def test_repo_tocantins_override_set_resolves_all_items(self):
        sets = load_ucs_overrides(DEFAULT_OVERRIDES_ROOT)

        to_sets = [s for s in sets if s.source == "ESTADUAL_TO"]
        self.assertEqual(len(to_sets), 1)
        items = to_sets[0].items
        self.assertEqual(len(items), 12)
        self.assertTrue(items["replaces_cnuc_code"].is_unique)
        self.assertTrue(items.geometry.notna().all())
        self.assertTrue(items.geometry.is_valid.all())


if __name__ == "__main__":
    unittest.main()
