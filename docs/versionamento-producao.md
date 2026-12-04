# Versionamento em producao

Guia rapido para rodar o job de versionamento em producao via Docker.

## Pre-requisitos

Antes de executar, confirme em `apps/Versionamento/.env`:

```env
DATABASE_URL=postgresql://.../landwatch?schema=app&sslmode=require

LANDWATCH_STORAGE_MODE=blob
LANDWATCH_BLOB_CONNECTION_STRING=...
LANDWATCH_BLOB_CONTAINER=landwatch-versionamento-prod
LANDWATCH_BLOB_PREFIX=versionamento
LANDWATCH_RETENTION_RUNS=2
LANDWATCH_SAVE_RAW=0
LANDWATCH_WORK_DIR=/work

LANDWATCH_INGEST_ROOT_DIR=/work
LANDWATCH_OGR2OGR_PATH=/usr/bin/ogr2ogr
LANDWATCH_GDAL_DATA=/usr/share/gdal
LANDWATCH_PROJ_LIB=/usr/share/proj
LANDWATCH_OGR2OGR_LOG_DIR=/work/logs

LANDWATCH_PMTILES_BUILD_ENABLED=true
LANDWATCH_PMTILES_BLOB_CONNECTION_STRING=...
LANDWATCH_PMTILES_BLOB_CONTAINER=landwatch-pmtiles-prod
LANDWATCH_PMTILES_BLOB_PREFIX=pmtiles

LANDWATCH_SICAR_USE_DOCKER=0
SICAR_TEST_STATES=
```

Observacoes:

- `GDAL`, `ogr2ogr`, `tippecanoe`, `pmtiles` e `tesseract` ficam dentro da imagem Docker. Nao precisa instalar no Linux se o job for rodado via Docker.
- `SICAR_TEST_STATES=` vazio processa todos os estados. Se preencher, processa somente os estados informados.
- Nao use paths Windows no `.env` quando executar pelo Docker.

## Rodar tudo

Este comando executa `PRODES`, `DETER`, `SICAR` e `URL`.

```bash
cd ~/Desktop/Projetos/Sigfarm/Landwatch

sudo docker build -f apps/Versionamento/Dockerfile -t landwatch-versionamento:prod .

sudo rm -rf /tmp/landwatch-versionamento-work
mkdir -p /tmp/landwatch-versionamento-work

sudo docker run --rm \
  --env-file apps/Versionamento/.env.prod \
  -e TMPDIR=/work \
  -v /tmp/landwatch-versionamento-work:/work \
  landwatch-versionamento:prod \
  python jobs/run_job.py
```

O volume `/tmp/landwatch-versionamento-work:/work` e usado para downloads temporarios, logs e arquivos intermediarios.

## Rodar por categoria

Use o mesmo `docker run`, trocando apenas o comando final.

URL, incluindo bases como embargos, UCS, quilombolas, biomas e listas CSV:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env \
  -e TMPDIR=/work \
  -v /tmp/landwatch-versionamento-work:/work \
  landwatch-versionamento:prod \
  python jobs/run_job.py --category URL
```

DETER:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env \
  -e TMPDIR=/work \
  -v /tmp/landwatch-versionamento-work:/work \
  landwatch-versionamento:prod \
  python jobs/run_job.py --category DETER
```

PRODES completo:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env \
  -e TMPDIR=/work \
  -v /tmp/landwatch-versionamento-work:/work \
  landwatch-versionamento:prod \
  python jobs/run_job.py --category PRODES
```

PRODES filtrando workspace e ano:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env.prod \
  -e TMPDIR=/work \
  -v /tmp/landwatch-versionamento-work:/work \
  landwatch-versionamento:prod \
  python jobs/run_job.py --category PRODES \
    --prodes-workspaces prodes-mata-atlantica-nb \
    --prodes-years 2020
```

SICAR completo:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env.prod \
  -e TMPDIR=/work \
  -v /tmp/landwatch-versionamento-work:/work \
  landwatch-versionamento:prod \
  python jobs/run_job.py --category SICAR
```

## PMTiles no fluxo

Os PMTiles sao gerados automaticamente pelo `jobs/run_job.py` quando:

- `LANDWATCH_PMTILES_BUILD_ENABLED=true`;
- algum dataset da categoria foi ingerido ou atualizado;
- o refresh das materialized views terminou sem erro.

O fluxo automatico e:

```text
download -> ingestao -> refresh MVs -> build_pmtiles.py dos datasets alterados
```

Ou seja: se um dataset nao mudou e foi pulado por fingerprint/manifest, o PMTiles dele nao e regenerado nesse run.

Datasets que nao existem no banco ou que nao possuem feicoes espaciais exportaveis sao ignorados com `WARN`, sem abortar a publicacao dos demais PMTiles.

## Gerar PMTiles manualmente

Use este comando quando quiser reconstruir PMTiles sem rodar o versionamento completo, por exemplo depois de criar MVs, corrigir assets ou publicar um dataset especifico.

Um dataset:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env \
  -e TMPDIR=/work \
  -v /tmp/landwatch-pmtiles-work:/work \
  landwatch-versionamento:prod \
  python build_pmtiles.py --dataset-codes EMBARGOS_IBAMA
```

Varios datasets:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env \
  -e TMPDIR=/work \
  -v /tmp/landwatch-pmtiles-work:/work \
  landwatch-versionamento:prod \
  python build_pmtiles.py --dataset-codes EMBARGOS_IBAMA,EMBARGOS_ICMBIO,UNIDADES_CONSERVACAO,TERRAS_INDIGENAS,TERRAS_QUILOMBOLAS
```

Exemplos uteis para datasets frequentes:

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env \
  -e TMPDIR=/work \
  -v /tmp/landwatch-pmtiles-work:/work \
  landwatch-versionamento:prod \
  python build_pmtiles.py --dataset-codes BIOMAS,LDI_SEMAS_MANUAL,LDI_SEMAS_AUTOMATIZADO,LDI_SEMAS_SEMSOBREPOSICAO
```

## Ingerir CNUC local

Use este fluxo para atualizar `UNIDADES_CONSERVACAO` com arquivos baixados manualmente. Os sites do
MMA (CNUC) e do ICMBio (UCs federais) costumam bloquear download automatico (`curl` recebe `403`), entao
baixe os dois ZIPs pelo navegador.

Importante: nao ingira o SHP cru do CNUC. O `prepare_ucs.py` combina Federal + CNUC e aplica as
substituicoes curadas de `apps/Versionamento/overrides/ucs` (ex.: 12 UCs estaduais do TO; ver
`docs/ucs-prepare-contract.md`, secao 4.1), gerando o dataset final `UNIDADES_CONSERVACAO`.

### 1) Baixar e extrair

- CNUC: dados.mma.gov.br, dataset "Unidades de Conservacao" (ex.: `cnuc_2026_07.zip`).
- Federal: gov.br/icmbio, pagina "Mapa tematico e dados geoestatisticos das unidades de conservacao
  federais" (ex.: `limites_ucs_federais_032026_a-1.zip`).

```bash
cd ~/Desktop/Projetos/Sigfarm/Landwatch

WORK=/tmp/landwatch-versionamento-work
sudo rm -rf "$WORK/manual-ucs" "$WORK/UCS"
mkdir -p "$WORK/manual-ucs/cnuc" "$WORK/manual-ucs/federal" "$WORK/UCS"

unzip -o ~/Downloads/cnuc_2026_07.zip -d "$WORK/manual-ucs/cnuc"
unzip -o ~/Downloads/limites_ucs_federais_032026_a-1.zip -d "$WORK/manual-ucs/federal"

find "$WORK/manual-ucs" -iname "*.shp"
```

O ZIP do CNUC pode trazer duas camadas: poligonos (ex.: `cnuc_26_07_31.shp`) e pontos
(ex.: `cnuc_2026_07_pontos.shp`, UCs sem limite). **Use somente a de poligonos**; o comando abaixo ignora
arquivos com `pontos` no nome. Se houver outro SHP extra, troque o `find` por um caminho fixo.

### 2) Rebuild da imagem

Necessario quando o codigo ou `overrides/ucs` mudarem desde o ultimo build:

```bash
sudo docker build -f apps/Versionamento/Dockerfile -t landwatch-versionamento:prod .
```

### 3) Preparar, ingerir e gerar PMTiles

O `bulk_ingest.py` deduz a categoria pela **primeira pasta abaixo de `/work`**. Por isso o SHP preparado
precisa ficar em `/work/UCS/`; em outra pasta o ingest descarta o arquivo e mostra `FILES=0`.

Use uma `--snapshot-date` maior que a do ultimo snapshot do dataset.

```bash
sudo docker run --rm \
  --env-file apps/Versionamento/.env.prod \
  -e TMPDIR=/work \
  -v /tmp/landwatch-versionamento-work:/work \
  landwatch-versionamento:prod \
  sh -lc '
    set -e

    FED_SHP="$(find /work/manual-ucs/federal -iname "*.shp" | head -n 1)"
    CNUC_SHP="$(find /work/manual-ucs/cnuc -iname "*.shp" ! -iname "*pontos*" | head -n 1)"

    test -n "$FED_SHP"
    test -n "$CNUC_SHP"
    echo "FED_SHP=$FED_SHP"
    echo "CNUC_SHP=$CNUC_SHP"

    python jobs/steps/prepare_ucs.py \
      --fed-shp "$FED_SHP" \
      --cnuc-shp "$CNUC_SHP" \
      --output-dir /work/UCS \
      --output-stem UNIDADES_CONSERVACAO

    cat /work/UCS/UNIDADES_CONSERVACAO.qa.json

    python bulk_ingest.py \
      --files /work/UCS/UNIDADES_CONSERVACAO.shp \
      --category UCS \
      --snapshot-date 2026-12-04

    python build_pmtiles.py --dataset-codes UNIDADES_CONSERVACAO
  '
```

Esse comando faz:

- prepara o SHP final `UNIDADES_CONSERVACAO.shp` em `/work/UCS/`, aplicando as substituicoes de `overrides/ucs`;
- mostra o QA do prepare (confira `overrides_added`, `overrides_replaced` e `overrides_replaced_missing`);
- ingere o dataset `UNIDADES_CONSERVACAO` na categoria `UCS` (o log deve mostrar `FILES=1`);
- atualiza os caches e materialized views no fim do `bulk_ingest.py`;
- publica o PMTiles de `UNIDADES_CONSERVACAO`.

Cuidados:

- Se o log mostrar `FILES=0`, pare com Ctrl+C: o arquivo nao foi encontrado. Uma execucao sem arquivo
  ainda dispara refresh completo de todos os caches, o que e lento e pode bloquear o refresh do ingest certo.
- Se o prepare falhar com `UC(s) nao listada(s) cobrem a area de substituicoes`, o CNUC recodificou uma UC
  substituida: ajuste `replaces_cnuc_code` em `overrides/ucs/<conjunto>/overrides.json` e rode de novo.
- Rode o comando a partir de um terminal do sistema (nao de dentro de um sandbox/flatpak), para que o
  `/tmp` montado no Docker seja o mesmo onde os ZIPs foram extraidos.

### 4) Conferir caches

Depois do ingest, os caches de UCs devem ter o mesmo total de feicoes ativas:

```sql
WITH ds AS (SELECT dataset_id FROM landwatch.lw_dataset WHERE code = 'UNIDADES_CONSERVACAO')
SELECT
  (SELECT COUNT(*) FROM landwatch.lw_feature_state s JOIN ds USING (dataset_id) WHERE s.is_present) AS ativas,
  (SELECT COUNT(*) FROM landwatch.mv_feature_geom_active m JOIN ds USING (dataset_id)) AS geom_cache,
  (SELECT COUNT(*) FROM landwatch.mv_feature_active_attrs_light m JOIN ds USING (dataset_id)) AS attrs_cache,
  (SELECT COUNT(*) FROM landwatch.mv_feature_tooltip_active m JOIN ds USING (dataset_id)) AS tooltip_cache;
```

Se `attrs_cache` ou `tooltip_cache` ficarem diferentes de `ativas` (ex.: refresh completo concorrente
rodou antes do ingest atualizar `mv_feature_geom_active`), refaca so para o dataset:

```sql
SELECT * FROM landwatch.refresh_feature_active_attrs_light_cache(ARRAY['UNIDADES_CONSERVACAO']);
SELECT * FROM landwatch.refresh_feature_tooltip_active_cache(ARRAY['UNIDADES_CONSERVACAO']);
```

## Validacao no banco

Apos gerar PMTiles, conferir assets ativos:

```sql
SELECT
  d.code,
  a.version_id,
  a.blob_container,
  a.blob_path,
  a.blob_size_bytes,
  a.feature_count,
  a.is_active,
  a.updated_at
FROM landwatch.lw_dataset_pmtiles_asset a
JOIN landwatch.lw_dataset d ON d.dataset_id = a.dataset_id
WHERE a.is_active = true
ORDER BY d.code;
```

Conferir se alguma MV ainda esta em refresh/lock pela API:

```text
GET /api/geo/materialized-views/status
```

Se `busy=false`, a base geoespacial esta liberada para uso normal.
