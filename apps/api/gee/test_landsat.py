import base64
from contextlib import redirect_stderr
from io import BytesIO, StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image
import rasterio
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from rasterio.warp import transform_geom

import landsat


class LandsatTest(unittest.TestCase):
    def test_monthly_search_follows_pages_and_excludes_other_dates_and_cloudy_scenes(self):
        def scene(identifier, acquired, cloud):
            return dict(id=identifier, properties={'datetime': acquired, 'eo:cloud_cover': cloud},
                        assets={band: {} for band in landsat.BANDS})

        next_url = landsat.STAC + '/search?page=2'
        pages = [
            dict(features=[scene('LT05_good', '2010-07-15T00:00:00Z', 0)],
                 links=[dict(rel='next', href=next_url)]),
            dict(features=[scene('LT05_cloud', '2010-07-31T00:00:00Z', 20),
                           scene('LT05_outside', '2010-08-01T00:00:00Z', 0),
                           scene('LT05_second', '2010-07-31T00:00:00Z', 5)], links=[]),
        ]
        geometry = dict(type='Polygon', coordinates=[[[-55, -12], [-54, -12], [-54, -11], [-55, -12]]])
        with patch('landsat.urlopen', side_effect=[BytesIO(json.dumps(page).encode()) for page in pages]) as request:
            scenes = landsat.search(geometry, '2010-07-01', '2010-08-01')
        self.assertEqual([s['id'] for s in scenes], ['LT05_good', 'LT05_second'])
        self.assertIn('2010-07-31T23%3A59%3A59Z', request.call_args_list[0].args[0])
        self.assertEqual(request.call_args_list[1].args[0], next_url)

    def test_composite_masks_clouds_shadows_saturation_and_preserves_georeferencing(self):
        crs, transform = 'EPSG:32721', from_origin(500000, 9000000, 30, 30)
        polygon = dict(type='Polygon', coordinates=[[
            [500000, 9000000], [500090, 9000000], [500090, 8999910],
            [500000, 8999910], [500000, 9000000],
        ]])
        geometry = transform_geom(crs, 'EPSG:4326', polygon)
        with tempfile.TemporaryDirectory() as directory:
            scenes = []
            for index, dn in enumerate([10000, 14000]):
                assets = {}
                for band in landsat.BANDS:
                    data = np.full((3, 3), dn if band in landsat.BANDS[:3] else 0, dtype='uint16')
                    # No scene can fill this cloudy pixel.
                    if band == 'qa_pixel':
                        data[0, 0] = 1 << 3
                        if index == 0:
                            data[0, 1] = 1 << 4  # Only scene 2 is clear here.
                    if band == 'qa_radsat':
                        data[1, 0] = 1  # Both scenes saturated.
                    path = Path(directory) / f'{index}_{band}.tif'
                    with rasterio.open(path, 'w', driver='GTiff', count=1, dtype='uint16',
                                       width=3, height=3, crs=crs, transform=transform,
                                       nodata=None if band.startswith('qa_') else 0) as src:
                        src.write(data, 1)
                    assets[band] = dict(href=str(path))
                scenes.append(dict(id=f'LT05_{index}', assets=assets,
                                   properties={'datetime': f'2010-07-{15 + index * 16}T00:00:00Z'}))
            with patch('landsat.public_url', side_effect=lambda url, _prefix: url), redirect_stderr(StringIO()):
                rgb, valid, coverage, used = landsat.compose(geometry, scenes, crs, transform, 3, 3)
            self.assertEqual(used, {'LT05_0', 'LT05_1'})
            self.assertEqual(coverage, 77.8)
            self.assertFalse(valid[0, 0])
            self.assertFalse(valid[1, 0])
            expected = round(((12000 * 0.0000275 - 0.2) / 0.3) ** (1 / 1.4) * 255)
            self.assertEqual(int(rgb[0, 1, 1]), expected)
            self.assertGreater(rgb[0, 0, 1], rgb[0, 1, 1])
            with rasterio.Env(GDAL_TIFF_INTERNAL_MASK=True):
                result = landsat.encode(rgb, valid, crs, transform, scenes, '2010-07-01', '2010-08-01')
            with MemoryFile(base64.b64decode(result['downloadUrl'].split(',')[1])) as memory:
                with memory.open() as src:
                    self.assertEqual(src.count, 3)
                    self.assertEqual(src.crs.to_epsg(), 32721)
                    self.assertEqual(src.res, (30, 30))
                    self.assertEqual(src.dataset_mask()[0, 0], 0)
                    self.assertEqual(src.dataset_mask()[1, 1], 255)
                    self.assertEqual(src.tags()['end_date_exclusive'], '2010-08-01')
            preview = Image.open(BytesIO(base64.b64decode(result['previewUrl'].split(',')[1])))
            self.assertEqual(preview.mode, 'RGBA')
            self.assertEqual(preview.getpixel((0, 0))[3], 0)
            self.assertEqual(result['sensors'], ['Landsat 5'])
            self.assertEqual(result['acquisitionDates'], ['2010-07-15', '2010-07-31'])
            with patch('landsat.public_url', side_effect=lambda url, _prefix: url), \
                    patch('landsat.clear_pixels', return_value=np.zeros((3, 3), dtype=bool)), \
                    redirect_stderr(StringIO()):
                with self.assertRaisesRegex(ValueError, 'Nenhum pixel válido'):
                    landsat.compose(geometry, scenes, crs, transform, 3, 3)

    def test_clear_mask_excludes_all_qa_flags(self):
        qa = np.array([[0, 1, 2, 4, 8, 16, 32, 64]], dtype='uint16')
        clear = landsat.clear_pixels(np.ones((3, 1, 8)), qa, np.zeros_like(qa))
        np.testing.assert_array_equal(clear, [[True, False, False, False, False, False, False, True]])

    def test_no_data_and_excessive_area_fail_explicitly(self):
        geometry = dict(type='Polygon', coordinates=[[[-55, -12], [-54, -12], [-54, -11], [-55, -12]]])
        with patch('landsat.urlopen', return_value=BytesIO(b'{"features": [], "links": []}')):
            with self.assertRaisesRegex(ValueError, 'Nenhuma imagem'):
                landsat.search(geometry, '2010-07-01', '2010-08-01')
        with self.assertRaisesRegex(ValueError, 'grande demais'):
            landsat.grid(geometry)
        with self.assertRaisesRegex(ValueError, 'endereço'):
            landsat.public_url('https://example.com/file.tif', '/bdc/data/')


if __name__ == '__main__':
    unittest.main()
