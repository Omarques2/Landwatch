"""Monthly Landsat RGB composites from anonymous INPE STAC/COG reads."""

import base64
from contextlib import ExitStack
from datetime import date, timedelta
from io import BytesIO
import json
import math
import sys
from urllib.parse import urlencode, urlsplit
from urllib.request import urlopen
import warnings

import numpy as np
from PIL import Image
import rasterio
from rasterio.features import bounds as geometry_bounds, geometry_mask
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import transform_bounds, transform_geom
from rasterio.windows import Window

STAC = 'https://data.inpe.br/bdc/stac/v1'
COLLECTION = 'landsat-2'
BANDS = ('red', 'green', 'blue', 'qa_pixel', 'qa_radsat')
MAX_PIXELS = 3_000_000
MAX_SCENES = 64
BLOCK = 256


def progress(stage, message, **details):
    print('#GEE_PROGRESS ' + json.dumps(dict(stage=stage, message=message, **details)),
          file=sys.stderr, flush=True)


def public_url(url, prefix):
    parsed = urlsplit(url)
    if (parsed.scheme != 'https' or parsed.netloc != 'data.inpe.br'
            or not parsed.path.startswith(prefix)):
        raise ValueError('O INPE retornou um endereço de imagem inválido.')
    return url


def search(geometry, start, end):
    # STAC's interval includes its end; the UI's calendar month does not.
    last_day = date.fromisoformat(end) - timedelta(days=1)
    url = STAC + '/search?' + urlencode({
        'collections': COLLECTION,
        'bbox': ','.join(map(str, geometry_bounds(geometry))),
        'datetime': f'{start}T00:00:00Z/{last_day}T23:59:59Z',
        'limit': 100,
    })
    scenes, pages = {}, set()
    while url:
        public_url(url, '/bdc/stac/v1/search')
        if url in pages or len(pages) >= 20:
            raise ValueError('A busca no INPE excedeu o limite. Escolha uma área menor.')
        pages.add(url)
        with urlopen(url, timeout=30) as response:
            page = json.load(response)
        for item in page['features']:
            acquired = item['properties']['datetime'][:10]
            cloud = item['properties'].get('eo:cloud_cover')
            if (start <= acquired < end and cloud is not None and cloud < 20
                    and item['id'].startswith(('LT04_', 'LT05_', 'LE07_', 'LC08_', 'LC09_'))
                    and all(band in item['assets'] for band in BANDS)):
                scenes[item['id']] = item
        if len(scenes) > MAX_SCENES:
            raise ValueError('Há muitas cenas para essa área. Selecione uma área menor.')
        url = next((link['href'] for link in page.get('links', []) if link['rel'] == 'next'), None)
    if not scenes:
        raise ValueError('Nenhuma imagem Landsat encontrada para a área e o mês com menos de 20% de nuvens.')
    return sorted(scenes.values(), key=lambda item: item['id'])


def grid(geometry):
    if geometry.get('type') not in ('Polygon', 'MultiPolygon'):
        raise ValueError('Informe um polígono válido para a fazenda.')
    west, south, east, north = geometry_bounds(geometry)
    if not (-180 <= west < east <= 180 and -80 <= south < north <= 84):
        raise ValueError('A área possui coordenadas inválidas ou está fora da cobertura Landsat.')
    zone = min(60, max(1, int(((west + east) / 2 + 180) / 6) + 1))
    crs = rasterio.crs.CRS.from_epsg((32700 if (south + north) / 2 < 0 else 32600) + zone)
    left, bottom, right, top = transform_bounds('EPSG:4326', crs, west, south, east, north)
    left, top = math.floor(left / 30) * 30, math.ceil(top / 30) * 30
    width, height = math.ceil((right - left) / 30), math.ceil((top - bottom) / 30)
    if width > 10000 or height > 10000 or width * height > MAX_PIXELS:
        raise ValueError('A área é grande demais para gerar a imagem a 30 m. Selecione uma área menor (até 3 milhões de pixels).')
    return crs, from_origin(left, top, 30, 30), width, height


def clear_pixels(rgb, qa, saturation):
    # QA_PIXEL: fill, dilated cloud, cirrus (L8/9), cloud, shadow and snow.
    return ((qa & 0b111111) == 0) & (saturation == 0) & np.all(rgb > 0, axis=0)


def median_rgb(frames):
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', RuntimeWarning)  # Expected where all scenes are masked.
        median = np.nanmedian(np.stack(frames), axis=0)
    valid = np.all(np.isfinite(median), axis=0)
    # Collection 2 Level-2 reflectance, followed by the existing Landsat preview's stretch.
    reflected = np.nan_to_num(median, nan=0) * 0.0000275 - 0.2
    rgb = np.maximum(1, np.round(np.clip(reflected / 0.3, 0, 1) ** (1 / 1.4) * 255)).astype('uint8')
    rgb[:, ~valid] = 0
    return rgb, valid


def compose(geometry, scenes, crs, transform, width, height):
    rgb = np.zeros((3, height, width), dtype='uint8')
    valid = np.zeros((height, width), dtype=bool)
    inside = geometry_mask([transform_geom('EPSG:4326', crs, geometry)],
                           (height, width), transform, invert=True)
    if not np.any(inside):
        raise ValueError('A área é pequena demais para conter um pixel Landsat de 30 m.')
    used = set()
    with ExitStack() as stack:
        rasters = []
        for scene in scenes:
            bands = []
            for band in BANDS:
                url = public_url(scene['assets'][band]['href'], '/bdc/data/')
                src = stack.enter_context(rasterio.open(url))
                bands.append(stack.enter_context(WarpedVRT(
                    src, crs=crs, transform=transform, width=width, height=height,
                    # Zero is a valid QA value. Reserving it as nodata makes GDAL
                    # change clear QA_RADSAT pixels to 1 (apparently saturated).
                    nodata=65535 if band.startswith('qa_') else 0,
                    resampling=rasterio.enums.Resampling.nearest,
                )))
            rasters.append(bands)
        for row in range(0, height, BLOCK):
            progress('preparing', f'Compondo imagens Landsat ({min(row + BLOCK, height)}/{height})',
                     imageCount=len(scenes))
            for col in range(0, width, BLOCK):
                window = Window(col, row, min(BLOCK, width - col), min(BLOCK, height - row))
                region = np.s_[row:row + int(window.height), col:col + int(window.width)]
                frames = []
                for scene, bands in zip(scenes, rasters):
                    frame = np.stack([band.read(1, window=window) for band in bands[:3]])
                    clear = (clear_pixels(frame, bands[3].read(1, window=window),
                                          bands[4].read(1, window=window)) & inside[region])
                    if np.any(clear):
                        frame = frame.astype('float32')
                        frame[:, ~clear] = np.nan
                        frames.append(frame)
                        used.add(scene['id'])
                if frames:
                    rgb[:, region[0], region[1]], valid[region] = median_rgb(frames)
    if not np.any(valid):
        raise ValueError('Nenhum pixel válido na fazenda neste mês após remover nuvens, sombras e falhas. Tente outro mês.')
    return rgb, valid, round(float(valid.sum() / inside.sum() * 100), 1), used


def encode(rgb, valid, crs, transform, scenes, start, end):
    dates = sorted({scene['properties']['datetime'][:10] for scene in scenes})
    sensors = sorted({'Landsat ' + str(int(scene['id'][2:4])) for scene in scenes})
    with MemoryFile() as memory:
        with memory.open(driver='GTiff', width=rgb.shape[2], height=rgb.shape[1], count=3,
                         dtype='uint8', crs=crs, transform=transform, compress='deflate',
                         photometric='RGB', nodata=0) as dataset:
            dataset.write(rgb)
            dataset.write_mask(valid.astype('uint8') * 255)
            dataset.update_tags(source='INPE / USGS Landsat Collection 2 Level-2',
                                start_date=start, end_date_exclusive=end, acquisition_dates=','.join(dates),
                                scene_ids=','.join(scene['id'] for scene in scenes),
                                processing='Monthly median RGB; QA_PIXEL/QA_RADSAT mask; 30 m; display stretch')
        geotiff = memory.read()
    if len(geotiff) > 32 * 1024 * 1024:
        raise ValueError('O GeoTIFF excedeu 32 MB. Selecione uma área menor.')
    preview = Image.fromarray(np.dstack((np.moveaxis(rgb, 0, -1), valid.astype('uint8') * 255)))
    # Match the viewer's aspect ratio without inventing extra spatial detail.
    scale = 1000 / max(preview.size)
    preview = preview.resize((max(1, round(preview.width * scale)), max(1, round(preview.height * scale))),
                             Image.Resampling.NEAREST)
    buffer = BytesIO()
    preview.save(buffer, format='PNG')
    return dict(downloadUrl='data:image/tiff;base64,' + base64.b64encode(geotiff).decode(),
                previewUrl='data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode(),
                previewDimensions=1000, imageCount=len(scenes), format='GeoTIFF', script='Landsat',
                sourceRevision='inpe-landsat-c2-l2-rgb-v1', acquisitionDates=dates,
                sensors=sensors, resolutionMeters=30)


def run(payload):
    geometry, start, end = payload['geometry'], payload['startDate'], payload['endDate']
    crs, transform, width, height = grid(geometry)
    progress('searching', 'Buscando imagens Landsat no INPE')
    scenes = search(geometry, start, end)
    progress('preparing', 'Preparando composição mensal Landsat', imageCount=len(scenes))
    # No credentials, signed URLs, directory listing, or full-scene downloads.
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='30',
                      GDAL_HTTP_MAX_RETRY='2', GDAL_CACHEMAX=64 * 1024 * 1024,
                      GDAL_TIFF_INTERNAL_MASK=True):
        rgb, valid, coverage, used = compose(geometry, scenes, crs, transform, width, height)
        progress('rendering', 'Gerando prévia e GeoTIFF Landsat', imageCount=len(used))
        result = encode(rgb, valid, crs, transform,
                        [scene for scene in scenes if scene['id'] in used], start, end)
    result['validPixelPercent'] = coverage
    return result


if __name__ == '__main__':
    try:
        print(json.dumps(run(json.load(sys.stdin))))
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
