# Uso dos scripts (bulk_ingest.py e run_job.py)

Este arquivo mostra exemplos práticos de como usar os parâmetros mais comuns.

> Dica: no Git Bash use `\` para quebrar linha **sem espaço depois da barra**.  
> Se houver espaço após `\`, o Bash envia `\` como argumento e quebra o comando.
> No PowerShell use `` ` ``.
> Para evitar conflito de interpretador, prefira `./.venv/Scripts/python.exe`.

---

## Baixar SHPs PRODES localmente para QGIS (sem banco)

Na raiz do repositório, usando a imagem Docker já construída:

```bash
mkdir -p "$HOME/Downloads/prodes-2009-2011"
sudo docker run --rm --user "$(id -u):$(id -g)" \
  -v "$PWD/apps/Versionamento:/app:ro" \
  -v "$HOME/Downloads/prodes-2009-2011:/downloads" \
  landwatch-versionamento:prod \
  python -u jobs/download_prodes_local.py --output /downloads --years 2009 2010 2011
```

O script reaproveita o downloader PRODES e tenta todos os seis biomas e a fonte
Amazônia Legal. Anos explícitos não usam o limite de 2020 do job de ingestão.
Não carrega `.env`, não conecta ao banco e não publica arquivos no Blob Storage.
O volume com os scripts permite usar a imagem existente sem reconstruí-la.

Os arquivos ficam em `~/Downloads/prodes-2009-2011/PRODES/<fonte>/`.
Abra os `.shp` no QGIS mantendo os arquivos auxiliares na mesma pasta.
O `resumo_download.json` registra cada fonte/ano como `downloaded`, `empty` ou
`error`. Falhas não impedem os demais downloads, mas o comando termina com
código 1 se houver algum erro. Uma nova execução baixa novamente os anos pedidos.
Para limitar a execução, acrescente `--workspaces prodes-cerrado-nb`, por exemplo.

Com GeoPandas e requests instalados, também pode executar sem Docker:

```bash
python3 -u apps/Versionamento/jobs/download_prodes_local.py \
  --output "$HOME/Downloads/prodes-2009-2011" --years 2009 2010 2011
```

---

## bulk_ingest.py

### Comando validado (Bash) - SemasMT

Uma linha (mais seguro para copiar/colar):
```bash
cd /c/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento && ./.venv/Scripts/python.exe bulk_ingest.py --files "/c/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/SemasMT/SemasMT.shp" --category "SEMASMT" --snapshot-date "2026-02-25"
```

Multilinha:
```bash
cd /c/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento
./.venv/Scripts/python.exe bulk_ingest.py \
  --files "/c/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/SemasMT/SemasMT.shp" \
  --category "SEMASMT" \
  --snapshot-date "2026-02-25"
```

### 1) Ingerir 1 SHP específico
Git Bash:
```bash
./.venv/Scripts/python.exe bulk_ingest.py --files "C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/SICAR/CAR_SP.shp" --snapshot-date 2026-02-04
```

### 2) Forcar categoria/dataset (quando a pasta nao esta padrao)
```bash
./.venv/Scripts/python.exe bulk_ingest.py \
  --files "C:/data/CAR_SP.shp" \
  --category SICAR \
  --dataset CAR_SP \
  --snapshot-date 2026-02-04
```

### 3) Ingerir tudo dentro de um root
```bash
./.venv/Scripts/python.exe bulk_ingest.py --root "C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/Prodes"
```

### 4) Ingerir apenas uma categoria (ex: PRODES)
```bash
./.venv/Scripts/python.exe bulk_ingest.py --root "C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados" --category PRODES
```

### 5) Ingerir apenas um dataset (ex: PRODES_MATA_ATLANTICA_NB_2020)
```bash
./.venv/Scripts/python.exe bulk_ingest.py \
  --root "C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados" \
  --dataset PRODES_MATA_ATLANTICA_NB_2020 \
  --snapshot-date 2020-02-01
```

### 6) Snapshot date (quando nao definido)
Se `LANDWATCH_DEFAULT_SNAPSHOT_DATE` nao estiver no `.env`, o script usa a data atual.

### 7) Exemplos reais por categoria (Git Bash)
SICAR (1 arquivo):
```bash
./.venv/Scripts/python.exe bulk_ingest.py --files "C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/SICAR/CAR_SP.shp" --snapshot-date 2026-02-04
```

DETER (2 arquivos):
```bash
./.venv/Scripts/python.exe bulk_ingest.py \
  --files "C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/DETER/deter-amz_ALLYEARS.shp,C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/DETER/deter-cerrado-nb_ALLYEARS.shp" \
  --snapshot-date 2026-02-04
```

URL (CSV simples):
```bash
./.venv/Scripts/python.exe bulk_ingest.py \
  --files "C:/Users/Sigfarm/Desktop/Github/LandWatch/apps/Versionamento/Dados/LISTA_EMBARGOS_IBAMA/Lista_Embargos_Ibama.csv" \
  --snapshot-date 2026-02-04
```

---

## run_job.py

### 1) Rodar tudo (PRODES + DETER + SICAR + URL)
```bash
python jobs/run_job.py
```

### 2) Rodar apenas uma categoria
```bash
python jobs/run_job.py --category PRODES
```

### 3) Rodar PRODES filtrando workspace
```bash
python jobs/run_job.py --category PRODES --prodes-workspaces prodes-mata-atlantica-nb
```

### 4) Rodar PRODES filtrando ano
```bash
python jobs/run_job.py --category PRODES --prodes-years 2020
```

### 5) Rodar PRODES filtrando workspace + ano
```bash
python jobs/run_job.py --category PRODES --prodes-workspaces prodes-mata-atlantica-nb --prodes-years 2020
```

### 6) Reaproveitar arquivos locais
O `run_job.py` reutiliza arquivos locais **apenas** se o ultimo manifest da categoria estiver com `status: failed`.
Se o manifest nao estiver `failed`, ele faz download novamente.

### 7) Exemplos reais por categoria (Git Bash)
SICAR:
```bash
python jobs/run_job.py --category SICAR
```

DETER:
```bash
python jobs/run_job.py --category DETER
```

URL:
```bash
python jobs/run_job.py --category URL
```

PRODES (Mata Atlântica 2020):
```bash
python jobs/run_job.py --category PRODES --prodes-workspaces prodes-mata-atlantica-nb --prodes-years 2020
```

---

## Observacoes importantes

- `bulk_ingest.py` **nao apaga** arquivos.
- O `run_job.py` pode apagar arquivos baixados ao final se:
  - a ingestao foi `ingested` ou `skipped`, e
  - `LANDWATCH_SAVE_RAW` nao estiver `1`.
- Para manter arquivos baixados: `LANDWATCH_SAVE_RAW=1` no `.env`.
