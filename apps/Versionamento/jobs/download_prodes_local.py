"""Baixa SHPs do PRODES para QGIS, sem carregar .env, banco ou storage remoto."""

import argparse
import json
from pathlib import Path

from steps.download_prodes import (
    DEFAULT_PAGE_SIZE,
    LAYERS,
    fetch_layer,
    save_shapefile,
)


def download(output: Path, years: list[int], workspaces: list[str]) -> int:
    output.mkdir(parents=True, exist_ok=True)
    results = []
    for workspace, layer in LAYERS:
        if workspace not in workspaces:
            continue
        for year in years:
            result = {"workspace": workspace, "year": year}
            print(f"[INFO] Baixando {workspace}, ano {year}", flush=True)
            try:
                # Anos explícitos: não aplica o mínimo de 2020 do job de ingestão.
                gdf = fetch_layer(workspace, layer, year, DEFAULT_PAGE_SIZE)
                if gdf.empty:
                    result["status"] = "empty"
                    print("[WARN] Nenhum registro retornado pela fonte.", flush=True)
                else:
                    folder = workspace.replace("-", "_")
                    shp = save_shapefile(
                        gdf, output / "PRODES" / folder, f"{folder}_{year}"
                    )
                    result.update(status="downloaded", features=len(gdf), shp=str(shp))
                    print(f"[OK] {shp} ({len(gdf)} feições)", flush=True)
            except Exception as exc:
                result.update(status="error", error=str(exc))
                print(f"[ERROR] {workspace}, ano {year}: {exc}", flush=True)
            results.append(result)
            # Mantém os resultados já concluídos mesmo se o usuário interromper.
            (output / "resumo_download.json").write_text(
                json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8"
            )

    counts = {status: sum(r["status"] == status for r in results)
              for status in ("downloaded", "empty", "error")}
    print(f"[INFO] Resumo: {counts}. Relatório: {output / 'resumo_download.json'}")
    return 1 if counts["error"] else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output", type=Path, required=True, help="Pasta local de destino"
    )
    parser.add_argument("--years", type=int, nargs="+", default=[2009, 2010, 2011])
    parser.add_argument(
        "--workspaces", nargs="+", choices=[ws for ws, _ in LAYERS],
        default=[ws for ws, _ in LAYERS], help="Padrão: todas as fontes PRODES",
    )
    args = parser.parse_args()
    if any(year < 1900 or year > 2100 for year in args.years):
        parser.error("Os anos devem estar entre 1900 e 2100.")
    return download(
        args.output.expanduser().resolve(), sorted(set(args.years)), args.workspaces
    )


if __name__ == "__main__":
    raise SystemExit(main())
