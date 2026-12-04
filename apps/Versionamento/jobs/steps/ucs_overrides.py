"""Substituicoes curadas de UCs do CNUC por fontes oficiais estaduais.

Cada subdiretorio de ``overrides/ucs`` e um conjunto com ``overrides.json`` e um
shapefile. Cada item do JSON aponta o ``cnuc_code`` que deixa de vir do CNUC e a
feicao do shapefile (por nome) que entra no lugar, sob um codigo novo
(``<cnuc_code><key_suffix>``). Como o dataset e ingerido como snapshot completo,
o CNUC substituido fica inativo e a substituicao se mantem a cada nova versao do
CNUC, porque e reaplicada em todo prepare.
"""

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

import geopandas as gpd
import pandas as pd

try:
    from .common import log_info, log_warn
except ImportError:  # suporte a execucao direta
    from common import log_info, log_warn

DEFAULT_OVERRIDES_ROOT = Path(__file__).resolve().parents[2] / "overrides" / "ucs"
OVERRIDES_FILENAME = "overrides.json"
ITEM_FIELDS = ("zip_name", "replaces_cnuc_code", "nome_uc", "categoria", "grupo", "esfera")
# Uma linha nao listada que cubra a area da substituicao indica que o CNUC
# recodificou a UC; seguir em frente duplicaria a UC (ou a "reativaria").
GUARD_MIN_IOU = 0.5
METRIC_CRS = "EPSG:5880"


class UcsOverridesError(RuntimeError):
    pass


@dataclass
class UcsOverrideSet:
    name: str
    source: str
    key_suffix: str
    items: gpd.GeoDataFrame  # colunas ITEM_FIELDS + geometry


def _load_set(set_dir: Path) -> UcsOverrideSet:
    config = json.loads((set_dir / OVERRIDES_FILENAME).read_text(encoding="utf-8"))
    for key in ("source", "shapefile", "name_field", "key_suffix", "items"):
        if not config.get(key):
            raise UcsOverridesError(f"{set_dir.name}: campo '{key}' ausente em {OVERRIDES_FILENAME}.")

    items = pd.DataFrame(config["items"])
    missing_fields = [f for f in ITEM_FIELDS if f not in items.columns]
    if missing_fields:
        raise UcsOverridesError(f"{set_dir.name}: itens sem campo(s) {missing_fields}.")
    if items[list(ITEM_FIELDS)].isna().any().any():
        raise UcsOverridesError(f"{set_dir.name}: itens com valores vazios.")
    for col in ("zip_name", "replaces_cnuc_code"):
        if not items[col].is_unique:
            raise UcsOverridesError(f"{set_dir.name}: '{col}' repetido nos itens.")

    name_field = config["name_field"]
    shp = gpd.read_file(set_dir / config["shapefile"])
    if name_field not in shp.columns:
        raise UcsOverridesError(f"{set_dir.name}: coluna '{name_field}' ausente no shapefile.")
    shp = shp[shp[name_field].isin(items["zip_name"])].copy()
    shp["geometry"] = shp.geometry.make_valid()
    dissolved = shp.dissolve(by=name_field)[["geometry"]]

    not_found = sorted(set(items["zip_name"]) - set(dissolved.index))
    if not_found:
        raise UcsOverridesError(f"{set_dir.name}: UC(s) nao encontrada(s) no shapefile: {not_found}")

    geoms = items["zip_name"].map(dissolved.geometry)
    return UcsOverrideSet(
        name=set_dir.name,
        source=config["source"],
        key_suffix=config["key_suffix"],
        items=gpd.GeoDataFrame(items[list(ITEM_FIELDS)], geometry=geoms.values, crs=shp.crs),
    )


def load_ucs_overrides(root: Path) -> List[UcsOverrideSet]:
    root = Path(root)
    if not root.is_dir():
        raise UcsOverridesError(f"Diretorio de overrides de UCS nao encontrado: {root}")
    return [_load_set(p.parent) for p in sorted(root.glob(f"*/{OVERRIDES_FILENAME}"))]


def _guard_unlisted_overlaps(prepared: gpd.GeoDataFrame, added: gpd.GeoDataFrame) -> None:
    if prepared.empty or added.empty:
        return
    base = prepared.to_crs(METRIC_CRS)
    new = added.to_crs(METRIC_CRS)
    hits = []
    for _, ov in new.iterrows():
        for _, row in base[base.intersects(ov.geometry)].iterrows():
            union = ov.geometry.union(row.geometry).area
            iou = ov.geometry.intersection(row.geometry).area / union if union else 0.0
            if iou >= GUARD_MIN_IOU:
                hits.append(f"{row['cnuc_code']} x {ov['cnuc_code']} (IoU={iou:.2f})")
    if hits:
        raise UcsOverridesError(
            "UC(s) nao listada(s) cobrem a area de substituicoes; o CNUC pode ter recodificado a UC. "
            "Atualize replaces_cnuc_code em overrides.json: " + "; ".join(hits)
        )


def apply_ucs_overrides(
    prepared: gpd.GeoDataFrame,
    override_sets: Sequence[UcsOverrideSet],
) -> Tuple[gpd.GeoDataFrame, Dict[str, int]]:
    metrics = {"overrides_added": 0, "overrides_replaced": 0, "overrides_replaced_missing": 0}
    if not override_sets:
        return prepared, metrics

    geom_col = prepared.geometry.name
    added_frames = []
    replaced_codes = set()
    for ov_set in override_sets:
        items = ov_set.items.to_crs(prepared.crs)
        present = items["replaces_cnuc_code"].isin(prepared["cnuc_code"])
        for code in items.loc[~present, "replaces_cnuc_code"]:
            log_warn(f"ucs_overrides[{ov_set.name}]: {code} nao esta mais na base; substituicao mantida.")
        replaced_codes.update(items["replaces_cnuc_code"])
        metrics["overrides_replaced"] += int(present.sum())
        metrics["overrides_replaced_missing"] += int((~present).sum())

        added = gpd.GeoDataFrame(
            {
                "cnuc_code": items["replaces_cnuc_code"] + ov_set.key_suffix,
                "nome_uc": items["nome_uc"],
                "categoria": items["categoria"],
                "grupo": items["grupo"],
                "esfera": items["esfera"],
                "source": ov_set.source,
            },
            geometry=items.geometry.values,
            crs=prepared.crs,
        )
        if geom_col != added.geometry.name:
            added = added.rename_geometry(geom_col)
        added_frames.append(added)

    kept = prepared[~prepared["cnuc_code"].isin(replaced_codes)]
    added_all = gpd.GeoDataFrame(pd.concat(added_frames, ignore_index=True), geometry=geom_col, crs=prepared.crs)
    _guard_unlisted_overlaps(kept, added_all)

    out = gpd.GeoDataFrame(pd.concat([kept, added_all], ignore_index=True), geometry=geom_col, crs=prepared.crs)
    out = out.sort_values(by=["cnuc_code"]).reset_index(drop=True)
    metrics["overrides_added"] = int(len(added_all))
    log_info(
        "ucs_overrides: "
        + ", ".join(f"{k}={v}" for k, v in metrics.items())
    )
    return out, metrics
