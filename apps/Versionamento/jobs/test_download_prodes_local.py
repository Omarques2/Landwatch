import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import download_prodes_local as local


class LocalDownloadTest(unittest.TestCase):
    def test_downloads_explicit_historical_years_for_every_source(self):
        gdf = MagicMock(empty=False)
        gdf.__len__.return_value = 2
        with tempfile.TemporaryDirectory() as tmp, patch.object(
            local, "fetch_layer", return_value=gdf
        ) as fetch, patch.object(
            local, "save_shapefile", side_effect=lambda _g, folder, name: folder / f"{name}.shp"
        ) as save:
            output = Path(tmp)
            code = local.download(output, [2009, 2010, 2011], [ws for ws, _ in local.LAYERS])
            report = json.loads((output / "resumo_download.json").read_text())

        self.assertEqual(code, 0)
        self.assertEqual(fetch.call_count, len(local.LAYERS) * 3)
        self.assertEqual(save.call_count, len(local.LAYERS) * 3)
        self.assertEqual(
            {(r["workspace"], r["year"]) for r in report},
            {(ws, year) for ws, _ in local.LAYERS for year in (2009, 2010, 2011)},
        )
        self.assertTrue(all(r["status"] == "downloaded" for r in report))
        self.assertTrue(all("/PRODES/" in r["shp"] for r in report))

    def test_records_failure_and_empty_year_but_continues_downloading(self):
        gdf = MagicMock(empty=False)
        gdf.__len__.return_value = 2
        with tempfile.TemporaryDirectory() as tmp, patch.object(
            local, "fetch_layer", side_effect=[RuntimeError("HTTP 500"), MagicMock(empty=True), gdf]
        ), patch.object(
            local, "save_shapefile", return_value=Path(tmp) / "ok.shp"
        ) as save:
            code = local.download(Path(tmp), [2009, 2010, 2011], ["prodes-cerrado-nb"])
            report = json.loads((Path(tmp) / "resumo_download.json").read_text())

        self.assertEqual(code, 1)
        self.assertEqual([r["status"] for r in report], ["error", "empty", "downloaded"])
        self.assertEqual(report[0]["error"], "HTTP 500")
        self.assertEqual(save.call_count, 1)


if __name__ == "__main__":
    unittest.main()
