# Categorias de análise (Tier 1, Completa e cadastráveis)

Data: 2026-12-04 · Status: em revisão

## 1. Objetivo

Permitir que cada análise STANDARD seja executada sobre um conjunto definido de datasets
(a "categoria de análise"), em vez de todos os datasets do banco.

- **Tier 1**: exatamente o comportamento atual (PRODES Amazônia/Amazônia Legal desde 2008, demais
  biomas desde 2020, demais bases como hoje). É a categoria padrão.
- **Completa**: todas as famílias de datasets, PRODES desde 2008, incluindo famílias criadas no futuro.
- Admin da plataforma cadastra novas categorias num modal simples (nome + famílias + ano inicial).
- A análise **só consulta** os datasets da sua categoria, e a lista usada fica **congelada**: uma análise
  nunca ganha nem perde datasets depois de criada, mesmo que a categoria mude.
- Automação e integrações não mudam: sem informar categoria, usam Tier 1.

Fora de escopo: análises DETER (continuam como hoje), compactação visual do PRODES em UI/PDF
(etapa seguinte), categorias por organização.

## 2. Situação atual (o que motiva o desenho)

- `fn_intersections_*` (schema `landwatch`) cruzam o imóvel com **todos** os datasets ativos.
- Interseções por CPF/CNPJ (`lw_doc_index`) são calculadas ao abrir a análise, não gravadas.
- Lista de interseções, PDF e página pública usam `fetchDatasets`, que devolve **todos** os datasets
  do banco — análises antigas já exibem datasets criados depois delas.
- Mapa, tiles e legenda derivam de `analysis_result`, logo seguem o cálculo.
- 353 de 1.126 análises de CAR são retroativas (`analysis_date` anterior à criação), quase todas em 2026.
- Já existe um módulo `Tier` (frigoríficos, lotes, GTAs), sem relação. No código o conceito novo se
  chama `AnalysisProfile`; na interface, "Categoria de análise".

## 3. Conceitos

**Família de dataset**: derivada do código em `landwatch.lw_dataset`.
- Código terminado em `_AAAA` → família = prefixo, ano = sufixo (`PRODES_CERRADO_NB_2021` →
  `PRODES_CERRADO_NB`, 2021).
- Demais códigos → família = o próprio código, sem ano.
- Sempre incluídos e não selecionáveis: SICAR (`CAR_*`) e `BIOMAS`. Nunca incluído: DETER.

**Regra da categoria**: família + ano mínimo opcional (só faz sentido em famílias anuais).

**Resolução**: categoria → lista de datasets que existem naquele momento (dataset com ao menos uma
versão `COMPLETED`) e atendem a alguma regra, mais os obrigatórios.

## 4. Modelo de dados (schema `app`)

```text
analysis_profile
  id uuid pk, code text unique, name text unique,
  is_default bool (único true: Tier 1), is_system bool (Tier 1 e Completa: não excluíveis),
  include_all_families bool, all_families_min_year int null,
  is_active bool, created_by_user_id uuid, created_at, updated_at

analysis_profile_rule
  profile_id uuid fk → analysis_profile (cascade), family_code text, min_year int null
  pk (profile_id, family_code)

analysis_dataset            -- lista congelada por análise
  analysis_id uuid fk → analysis (on delete cascade), dataset_id bigint,
  dataset_code text, category_code text
  pk (analysis_id, dataset_code)

analysis          + profile_id uuid null fk, + profile_name text null (cópia do nome)
analysis_schedule + profile_id uuid null fk (null = Tier 1)
```

Imutabilidade de `analysis_dataset`: trigger `BEFORE UPDATE` sempre bloqueia; `BEFORE DELETE` bloqueia
se a análise ainda existir (permite só o cascade da exclusão da análise). Nenhum endpoint escreve nessa
tabela fora da criação.

`Completa` usa `include_all_families = true` e `all_families_min_year = 2008`: qualquer família, inclusive
futura, entra; famílias anuais a partir de 2008. Regras explícitas, se existirem, prevalecem.

## 5. Fluxos

### 5.1 Criação

`AnalysesService.createForActor` (CAR, raio, geometria, GTA, automação):
1. Determina a categoria: `analysisCategory` do DTO (apenas endpoints da interface) ou a padrão.
   Categoria inexistente ou inativa → 400 `ANALYSIS_CATEGORY_INVALID`.
2. Resolve os datasets e grava `analysis` + `analysis_dataset` **na mesma transação**.
3. DETER: não grava categoria nem lista (fluxo atual intacto).

O endpoint de automação não recebe categoria: sempre Tier 1 (padrão). Respostas ganham o campo
`analysisCategory: { id, name } | null` (aditivo).

### 5.2 Execução (runner)

- Lê `dataset_id` de `analysis_dataset` e passa às funções de interseção.
- Funções `fn_intersections_current_area`, `_current_area_geom`, `_asof_area`, `_asof_area_geom`,
  `_asof_area_legacy` e `_current_simple` ganham `p_dataset_ids bigint[] DEFAULT NULL`, com filtro
  `AND (p_dataset_ids IS NULL OR a.dataset_id = ANY(p_dataset_ids))` na parte não-SICAR.
  A assinatura antiga é removida e recriada com o parâmetro novo na mesma transação (evita
  ambiguidade de overload); chamadas sem o parâmetro mantêm o comportamento atual.
- Defesa extra: o runner descarta qualquer linha cujo dataset não esteja na lista.
- Análise sem lista (não deveria existir após a migração) → falha explícita, não roda "tudo".

### 5.3 Exibição (detalhe, página pública, PDF, overlap)

- `fetchDatasets` passa a ler `analysis_dataset` da análise (join em `lw_dataset` para descrição e
  `is_spatial`).
- Interseções por CPF/CNPJ filtradas pelos datasets da lista.
- Detalhe, página pública e PDF exibem o nome da categoria (`profile_name`).
- `analysis_cache` é limpo no deploy (payloads antigos contêm a lista completa).

### 5.4 Agendamentos e alertas

- Agendamento guarda `profile_id` (null = Tier 1); cada execução cria a análise com essa categoria.
- Interseção "nova" de um dataset que já existia quando a análise anterior rodou, mas ficou fora da categoria dela, não gera alerta. Dataset carregado depois (ex.: PRODES do ano novo) continua gerando alerta.

## 6. API

- `GET /v1/analysis-categories` — categorias ativas (para o seletor). Usuário autenticado.
- `GET /v1/admin/analysis-categories/families` — catálogo de famílias (rótulo, tipo, anos disponíveis).
- `POST /v1/admin/analysis-categories`, `PATCH /v1/admin/analysis-categories/:id` — nome, regras,
  ativo. Apenas admin da plataforma (`PlatformAdminGuard`). Categorias de sistema: nome e ativação
  imutáveis, regras editáveis; `is_default` não editável. Sem exclusão física (só desativar).
- `CreateAnalysisDto`, radius e geometry (endpoints da interface): `analysisCategoryId?: uuid`.
- Alterar uma categoria afeta só análises futuras (a lista congelada garante).

## 7. Interface

- Nova análise (CAR, raio, geometria) e agendamentos: seletor "Categoria", pré-selecionada Tier 1.
- Admin: lista de categorias + modal (nome; famílias agrupadas por tipo — PRODES, UCs, Embargos,
  Indígenas…; famílias anuais com "a partir de [ano]"; Completa mostra "todas as famílias desde 2008").
- Detalhe/lista/PDF: nome da categoria.

## 8. Migração e implantação

1. Migration Prisma (schema `app`): tabelas, trigger, colunas.
2. Seed:
   - **Tier 1**: uma regra por família existente hoje (exceto obrigatórias/DETER), com `min_year` = menor
     ano presente no banco para famílias anuais (reproduz exatamente o comportamento atual).
     Precisa rodar **antes** da ingestão do PRODES 2008–2019.
   - **Completa**: `include_all_families`, `all_families_min_year = 2008`.
3. Backfill das análises STANDARD existentes: `profile_id` = Tier 1, `profile_name` = 'Tier 1',
   `analysis_dataset` = datasets não-DETER cuja primeira versão `COMPLETED` foi carregada até
   `coalesce(completed_at, created_at)` da análise. DETER: sem backfill.
4. Script SQL das funções (`apps/Versionamento/sql/`), aplicado no banco antes do deploy da API;
   `create_functions.sql` atualizado.
5. Deploy API + web.
6. Ingestão do PRODES 2008–2019 com `--snapshot-date 2026-01-01` (mesma base dos PRODES atuais), para
   que análises retroativas de 2026 da Completa enxerguem esses anos.
7. Etapa seguinte: compactação do PRODES em UI/PDF.

## 9. Testes

- Unitários: derivação de família/ano; resolução (Tier 1, Completa com família nova, ano mínimo,
  obrigatórios, DETER excluído); criação sem categoria → Tier 1; categoria inválida → 400; runner
  passa `p_dataset_ids` e descarta datasets fora da lista; detalhe usa só a lista congelada; doc
  matches filtrados; alertas ignoram datasets ausentes em uma das análises.
- Web: seletor com padrão Tier 1; modal de categoria; nome da categoria no detalhe.
- Banco (staging, sem Postgres local): trigger de imutabilidade (update/delete bloqueados, cascade
  permitido); funções com e sem `p_dataset_ids`; backfill conferido (Tier 1 = conjunto atual).

## 10. Riscos

- Overload das funções SQL: mitigado recriando a assinatura numa transação.
- Seed da Tier 1 depois da ingestão de 2008 incluiria os anos novos: a ordem do item 8 é obrigatória
  e o seed valida que não há PRODES não-Amazônia < 2020 no banco ao rodar.
- Backfill por `loaded_at` usa a data de carga; análises retroativas listam datasets carregados até a
  execução (o que de fato foi consultado).
