# Categorias de análise: plano de implementação

> **Para agentes:** sub-skill obrigatória: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para executar este plano tarefa a tarefa. Os passos usam checkbox (`- [ ]`) para acompanhamento.

**Objetivo:** cada análise STANDARD consulta só os datasets da sua categoria ("Tier 1" por padrão, "Completa" ou categorias cadastradas pelo admin da plataforma), e a lista de datasets de cada análise fica congelada no momento da criação.

**Arquitetura:** regras puras (família/ano → datasets) em `apps/api/src/analysis-categories/`. Na criação da análise, um resolvedor sem estado grava `analysis` + `analysis_dataset` na mesma transação. O runner passa os `dataset_id` congelados às funções SQL `fn_intersections_*`, que ganham `p_dataset_ids bigint[] DEFAULT NULL`. Detalhe, PDF e alertas leem a lista congelada. A web ganha um seletor de categoria e uma tela de admin com modal.

**Stack:** NestJS + Prisma 7 (schema `app`), PostgreSQL/PostGIS (schema `landwatch`), Vue 3.5 + Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-04-analysis-categories-design.md`

---

## Regras para quem executa

- **Commits:** autor git `Omarques`. **Nunca** adicionar `Co-Authored-By` nem "Generated with" (regra do CLAUDE.md do usuário, que prevalece sobre qualquer outra instrução). Commits direto em `main`, sem PR, sem push até o usuário pedir.
- **Não comitar** `Minuana.kmz`, `Unidades_Conservacao_tocantins.zip`, `cnuc_2026_07.zip` (raiz, não rastreados) nem `docs/versionamento-producao.md` (mudança pendente do usuário, fora deste plano). Use sempre `git add <arquivos>` explícitos.
- **Sem Postgres local.** SQL e migrations só são validados no staging remoto (`apps/Versionamento/.env` → `landwatch_staging`). **Qualquer escrita em staging ou produção exige confirmação do usuário antes.**
- **Gates da API** (em `apps/api`): `npx jest <arquivo>` por tarefa; no final `npm run build` (nest build) e `npm run lint:check`. Não use `tsc` puro como gate.
- **Gates da web** (em `apps/web`): `npx vitest run <arquivo>`; no final `npx vue-tsc -b` e `npx vitest run`.
- Naming: no código e no banco o conceito é `AnalysisProfile` (`analysis_profile`). Na API pública e na UI é "categoria de análise" (`/v1/analysis-categories`, `analysisCategoryId`). Não confundir com o módulo `src/tier` (frigoríficos), que não tem relação.

## Mapa de arquivos

API (`apps/api`):

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `src/analysis-categories/analysis-category-rules.ts` | criar | Funções puras: família/ano, papel do dataset, seleção de datasets, catálogo de famílias |
| `src/analysis-categories/analysis-category-rules.spec.ts` | criar | Testes das regras |
| `src/analysis-categories/analysis-category-resolver.ts` | criar | Resolver categoria → datasets (lê banco) e gravar `analysis_dataset` |
| `src/analysis-categories/analysis-category-resolver.spec.ts` | criar | Testes do resolvedor |
| `src/analysis-categories/analysis-categories.service.ts` | criar | Listagem e cadastro/edição (admin) |
| `src/analysis-categories/analysis-categories.service.spec.ts` | criar | Testes do cadastro |
| `src/analysis-categories/analysis-categories.controller.ts` | criar | `GET /v1/analysis-categories` |
| `src/analysis-categories/admin-analysis-categories.controller.ts` | criar | `/v1/admin/analysis-categories` (PlatformAdminGuard) |
| `src/analysis-categories/dto/analysis-category.dto.ts` | criar | DTOs de criação/edição |
| `src/analysis-categories/analysis-categories.module.ts` | criar | Módulo; exporta o resolvedor |
| `src/app.module.ts` | alterar | Importar o módulo novo |
| `prisma/schema.prisma` | alterar | Models novos + colunas |
| `prisma/migrations/20261204120000_analysis_profiles/migration.sql` | criar | Tabelas, seed, backfill, trigger |
| `src/analyses/analyses.service.ts` | alterar | Criação grava categoria + lista congelada |
| `src/analyses/analyses.module.ts` | alterar | Importar `AnalysisCategoriesModule` |
| `src/analyses/dto/*.dto.ts` | alterar | `analysisCategoryId?` |
| `src/analyses/automation-analyses.controller.ts` | alterar | Ignora categoria (sempre padrão) |
| `src/analyses/analysis-runner.service.ts` | alterar | Passa `p_dataset_ids`, filtra, falha sem lista |
| `src/analyses/analysis-dataset-snapshot.ts` | criar | Filtro puro de doc matches pela lista |
| `src/analyses/analysis-detail.service.ts` | alterar | `fetchDatasets` pela lista congelada |
| `src/analyses/analysis-cache.constants.ts` | alterar | Invalidar cache de detalhe |
| `src/analyses/pdf/analysis-pdf.service.ts` | alterar | Nome da categoria no PDF |
| `src/alerts/alerts.service.ts` | alterar | Ignorar datasets fora da categoria anterior |
| `src/schedules/*` | alterar | Agendamento guarda categoria |

Banco (`apps/Versionamento`):

| Arquivo | Ação |
|---|---|
| `create_functions.sql` | alterar 6 funções `fn_intersections_*` |
| `sql/analysis_dataset_filter_apply.sql` | criar (gerado) |
| `sql/analysis_dataset_filter_validation.sql` | criar |
| `sql/analysis_profiles_validation.sql` | criar |

Web (`apps/web`):

| Arquivo | Ação |
|---|---|
| `src/api/analysis-categories.ts` | criar |
| `src/components/analyses/AnalysisCategorySelect.vue` | criar |
| `src/features/analysis-categories/category-form.ts` (+ `.spec.ts`) | criar |
| `src/views/AnalysisCategoriesView.vue` (+ teste) | criar |
| `src/router/index.ts`, `src/views/AdminView.vue` | alterar (rota + link) |
| `src/views/NewAnalysisView.vue`, `src/views/SchedulesView.vue` | alterar (seletor) |
| `src/views/AnalysisDetailView.vue` | alterar (nome da categoria) |

---

### Tarefa 1: Regras puras de categoria

**Arquivos:**
- Criar: `apps/api/src/analysis-categories/analysis-category-rules.ts`
- Teste: `apps/api/src/analysis-categories/analysis-category-rules.spec.ts`

- [ ] **Passo 1: escrever os testes (falhando)**

```ts
// apps/api/src/analysis-categories/analysis-category-rules.spec.ts
import {
  buildFamilyCatalog,
  datasetRole,
  parseDatasetFamily,
  selectProfileDatasets,
  type CatalogDataset,
} from './analysis-category-rules';

function ds(
  datasetCode: string,
  categoryCode: string,
  hasCompletedVersion = true,
): CatalogDataset {
  return {
    datasetId: String(datasetCode.length),
    datasetCode,
    categoryCode,
    hasCompletedVersion,
  };
}

const CATALOG: CatalogDataset[] = [
  ds('CAR_MT', 'SICAR'),
  ds('BIOMAS', 'BIOMAS'),
  ds('DETER-AMZ_ALLYEARS', 'DETER'),
  ds('PRODES_AMAZON_NB_2008', 'PRODES'),
  ds('PRODES_AMAZON_NB_2024', 'PRODES'),
  ds('PRODES_CERRADO_NB_2010', 'PRODES'),
  ds('PRODES_CERRADO_NB_2021', 'PRODES'),
  ds('PRODES_PAMPA_NB_2000', 'PRODES'),
  ds('UNIDADES_CONSERVACAO', 'UCS'),
  ds('EMBARGOS_NOVOS', 'EMBARGOS_NOVOS'),
  ds('LDI_SEMAS_MANUAL', 'LDI_MANUAL', false),
];

const codes = (rows: CatalogDataset[]) => rows.map((row) => row.datasetCode);

describe('parseDatasetFamily', () => {
  it('splits annual codes into family and year', () => {
    expect(parseDatasetFamily('PRODES_CERRADO_NB_2021')).toEqual({
      familyCode: 'PRODES_CERRADO_NB',
      year: 2021,
    });
  });

  it('keeps non-annual codes as their own family', () => {
    expect(parseDatasetFamily('UNIDADES_CONSERVACAO')).toEqual({
      familyCode: 'UNIDADES_CONSERVACAO',
      year: null,
    });
    expect(parseDatasetFamily('DETER-AMZ_ALLYEARS')).toEqual({
      familyCode: 'DETER-AMZ_ALLYEARS',
      year: null,
    });
  });
});

describe('datasetRole', () => {
  it('marks SICAR and BIOMAS as mandatory and DETER as excluded', () => {
    expect(datasetRole(ds('CAR_MT', 'SICAR'))).toBe('mandatory');
    expect(datasetRole(ds('BIOMAS', 'BIOMAS'))).toBe('mandatory');
    expect(datasetRole(ds('DETER-AMZ_ALLYEARS', 'DETER'))).toBe('excluded');
    expect(datasetRole(ds('DETER_X', 'OUTRA'))).toBe('excluded');
    expect(datasetRole(ds('UNIDADES_CONSERVACAO', 'UCS'))).toBe('selectable');
  });
});

describe('selectProfileDatasets', () => {
  it('reproduces Tier 1: listed families from their minimum year, plus mandatory', () => {
    const selected = selectProfileDatasets(
      { includeAllFamilies: false, allFamiliesMinYear: null },
      [
        { familyCode: 'PRODES_AMAZON_NB', minYear: 2008 },
        { familyCode: 'PRODES_CERRADO_NB', minYear: 2020 },
        { familyCode: 'UNIDADES_CONSERVACAO', minYear: null },
        { familyCode: 'LDI_SEMAS_MANUAL', minYear: null },
      ],
      CATALOG,
    );
    expect(codes(selected)).toEqual([
      'CAR_MT',
      'BIOMAS',
      'PRODES_AMAZON_NB_2008',
      'PRODES_AMAZON_NB_2024',
      'PRODES_CERRADO_NB_2021',
      'UNIDADES_CONSERVACAO',
    ]);
  });

  it('includes every family, including new ones, when includeAllFamilies is set', () => {
    const selected = selectProfileDatasets(
      { includeAllFamilies: true, allFamiliesMinYear: 2008 },
      [],
      CATALOG,
    );
    expect(codes(selected)).toEqual([
      'CAR_MT',
      'BIOMAS',
      'PRODES_AMAZON_NB_2008',
      'PRODES_AMAZON_NB_2024',
      'PRODES_CERRADO_NB_2010',
      'PRODES_CERRADO_NB_2021',
      'UNIDADES_CONSERVACAO',
      'EMBARGOS_NOVOS',
    ]);
  });

  it('lets an explicit rule override the all-families minimum year', () => {
    const selected = selectProfileDatasets(
      { includeAllFamilies: true, allFamiliesMinYear: 2008 },
      [{ familyCode: 'PRODES_PAMPA_NB', minYear: 2000 }],
      CATALOG,
    );
    expect(codes(selected)).toContain('PRODES_PAMPA_NB_2000');
  });

  it('skips datasets without a completed version', () => {
    const selected = selectProfileDatasets(
      { includeAllFamilies: true, allFamiliesMinYear: null },
      [],
      CATALOG,
    );
    expect(codes(selected)).not.toContain('LDI_SEMAS_MANUAL');
  });
});

describe('buildFamilyCatalog', () => {
  it('groups selectable datasets with completed versions by family', () => {
    expect(buildFamilyCatalog(CATALOG)).toEqual([
      {
        familyCode: 'EMBARGOS_NOVOS',
        categoryCode: 'EMBARGOS_NOVOS',
        years: [],
        datasetCount: 1,
      },
      {
        familyCode: 'PRODES_AMAZON_NB',
        categoryCode: 'PRODES',
        years: [2008, 2024],
        datasetCount: 2,
      },
      {
        familyCode: 'PRODES_CERRADO_NB',
        categoryCode: 'PRODES',
        years: [2010, 2021],
        datasetCount: 2,
      },
      {
        familyCode: 'PRODES_PAMPA_NB',
        categoryCode: 'PRODES',
        years: [2000],
        datasetCount: 1,
      },
      {
        familyCode: 'UNIDADES_CONSERVACAO',
        categoryCode: 'UCS',
        years: [],
        datasetCount: 1,
      },
    ]);
  });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/analysis-categories/analysis-category-rules.spec.ts`
Esperado: FAIL com `Cannot find module './analysis-category-rules'`.

- [ ] **Passo 3: implementar**

```ts
// apps/api/src/analysis-categories/analysis-category-rules.ts
export type CatalogDataset = {
  datasetId: string;
  datasetCode: string;
  categoryCode: string;
  hasCompletedVersion: boolean;
};

export type CategoryProfile = {
  includeAllFamilies: boolean;
  allFamiliesMinYear: number | null;
};

export type CategoryRule = { familyCode: string; minYear: number | null };

export type DatasetRole = 'mandatory' | 'excluded' | 'selectable';

export type DatasetFamily = {
  familyCode: string;
  categoryCode: string;
  years: number[];
  datasetCount: number;
};

const ANNUAL_CODE = /^(.*)_(\d{4})$/;
const MANDATORY_CATEGORIES = new Set(['SICAR', 'BIOMAS']);

export function parseDatasetFamily(code: string): {
  familyCode: string;
  year: number | null;
} {
  const match = ANNUAL_CODE.exec(code);
  if (!match) return { familyCode: code, year: null };
  return { familyCode: match[1], year: Number(match[2]) };
}

export function datasetRole(
  dataset: Pick<CatalogDataset, 'datasetCode' | 'categoryCode'>,
): DatasetRole {
  const category = dataset.categoryCode.toUpperCase();
  const code = dataset.datasetCode.toUpperCase();
  if (category === 'DETER' || code.startsWith('DETER')) return 'excluded';
  if (MANDATORY_CATEGORIES.has(category)) return 'mandatory';
  return 'selectable';
}

export function selectProfileDatasets(
  profile: CategoryProfile,
  rules: CategoryRule[],
  catalog: CatalogDataset[],
): CatalogDataset[] {
  const ruleByFamily = new Map(rules.map((rule) => [rule.familyCode, rule]));
  return catalog.filter((dataset) => {
    if (!dataset.hasCompletedVersion) return false;
    const role = datasetRole(dataset);
    if (role === 'excluded') return false;
    if (role === 'mandatory') return true;
    const { familyCode, year } = parseDatasetFamily(dataset.datasetCode);
    const rule = ruleByFamily.get(familyCode);
    if (!rule && !profile.includeAllFamilies) return false;
    const minYear = rule ? rule.minYear : profile.allFamiliesMinYear;
    return year === null || minYear === null || year >= minYear;
  });
}

export function buildFamilyCatalog(catalog: CatalogDataset[]): DatasetFamily[] {
  const families = new Map<string, DatasetFamily>();
  for (const dataset of catalog) {
    if (!dataset.hasCompletedVersion) continue;
    if (datasetRole(dataset) !== 'selectable') continue;
    const { familyCode, year } = parseDatasetFamily(dataset.datasetCode);
    const family = families.get(familyCode) ?? {
      familyCode,
      categoryCode: dataset.categoryCode,
      years: [],
      datasetCount: 0,
    };
    family.datasetCount += 1;
    if (year !== null) family.years.push(year);
    families.set(familyCode, family);
  }
  return Array.from(families.values())
    .map((family) => ({ ...family, years: [...family.years].sort((a, b) => a - b) }))
    .sort(
      (a, b) =>
        a.categoryCode.localeCompare(b.categoryCode) ||
        a.familyCode.localeCompare(b.familyCode),
    );
}
```

- [ ] **Passo 4: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/analysis-categories/analysis-category-rules.spec.ts`
Esperado: PASS (8 testes).

- [ ] **Passo 5: commit**

```bash
git add apps/api/src/analysis-categories/analysis-category-rules.ts apps/api/src/analysis-categories/analysis-category-rules.spec.ts
git commit -m "feat(analysis-categories): add dataset family selection rules"
```

---

### Tarefa 2: Schema Prisma e migration (tabelas, seed, backfill, trigger)

**Arquivos:**
- Alterar: `apps/api/prisma/schema.prisma` (models `Analysis` ~linha 204, `AnalysisSchedule` ~linha 329)
- Criar: `apps/api/prisma/migrations/20261204120000_analysis_profiles/migration.sql`
- Criar: `apps/Versionamento/sql/analysis_profiles_validation.sql`

- [ ] **Passo 1: models novos no `schema.prisma`** (adicionar logo após o model `AnalysisCache`)

```prisma
model AnalysisProfile {
  id                 String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  code               String   @unique
  name               String   @unique
  isDefault          Boolean  @default(false) @map("is_default")
  isSystem           Boolean  @default(false) @map("is_system")
  includeAllFamilies Boolean  @default(false) @map("include_all_families")
  allFamiliesMinYear Int?     @map("all_families_min_year")
  isActive           Boolean  @default(true) @map("is_active")
  createdAt          DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt          DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  rules     AnalysisProfileRule[]
  analyses  Analysis[]
  schedules AnalysisSchedule[]

  @@map("analysis_profile")
  @@schema("app")
}

model AnalysisProfileRule {
  profileId  String @map("profile_id") @db.Uuid
  familyCode String @map("family_code")
  minYear    Int?   @map("min_year")

  profile AnalysisProfile @relation(fields: [profileId], references: [id], onDelete: Cascade)

  @@id([profileId, familyCode])
  @@map("analysis_profile_rule")
  @@schema("app")
}

// Frozen list of datasets an analysis was run against. Written once, in the
// same transaction that creates the analysis; a trigger blocks any change.
model AnalysisDataset {
  analysisId   String @map("analysis_id") @db.Uuid
  datasetId    BigInt @map("dataset_id")
  datasetCode  String @map("dataset_code")
  categoryCode String @map("category_code")

  analysis Analysis @relation(fields: [analysisId], references: [id], onDelete: Cascade)

  @@id([analysisId, datasetCode])
  @@map("analysis_dataset")
  @@schema("app")
}
```

- [ ] **Passo 2: colunas em `Analysis` e `AnalysisSchedule`**

Em `model Analysis`, depois de `scheduleId`:

```prisma
  profileId                     String?            @map("profile_id") @db.Uuid
  // Copy of the category name at creation time (shown in detail/PDF).
  profileName                   String?            @map("profile_name")
```

Na lista de relações de `Analysis`, depois de `schedule`:

```prisma
  profile             AnalysisProfile?              @relation(fields: [profileId], references: [id], onDelete: Restrict)
  datasets            AnalysisDataset[]
```

E junto dos índices de `Analysis`:

```prisma
  @@index([profileId], map: "analysis_profile_id_idx")
```

Em `model AnalysisSchedule`, depois de `updatedAt`:

```prisma
  // null = default category (Tier 1) at run time.
  profileId       String?           @map("profile_id") @db.Uuid
```

E nas relações de `AnalysisSchedule`:

```prisma
  profile   AnalysisProfile? @relation(fields: [profileId], references: [id], onDelete: Restrict)
```

- [ ] **Passo 3: validar e gerar o client**

Rodar: `cd apps/api && npx prisma format && npx prisma validate && npx prisma generate`
Esperado: `The schema at prisma/schema.prisma is valid` e client gerado sem erro.

- [ ] **Passo 4: escrever a migration**

```sql
-- apps/api/prisma/migrations/20261204120000_analysis_profiles/migration.sql
-- Analysis categories ("Tier 1", "Completa", custom). Each STANDARD analysis
-- stores the frozen list of datasets it was run against (analysis_dataset).

CREATE TABLE "app"."analysis_profile" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  "is_default" boolean NOT NULL DEFAULT false,
  "is_system" boolean NOT NULL DEFAULT false,
  "include_all_families" boolean NOT NULL DEFAULT false,
  "all_families_min_year" integer,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz(6) NOT NULL DEFAULT now(),
  "updated_at" timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT "analysis_profile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "analysis_profile_code_key" ON "app"."analysis_profile"("code");
CREATE UNIQUE INDEX "analysis_profile_name_key" ON "app"."analysis_profile"("name");
-- At most one default category.
CREATE UNIQUE INDEX "analysis_profile_single_default"
  ON "app"."analysis_profile" ((true)) WHERE "is_default";

CREATE TABLE "app"."analysis_profile_rule" (
  "profile_id" uuid NOT NULL,
  "family_code" text NOT NULL,
  "min_year" integer,
  CONSTRAINT "analysis_profile_rule_pkey" PRIMARY KEY ("profile_id", "family_code"),
  CONSTRAINT "analysis_profile_rule_profile_id_fkey" FOREIGN KEY ("profile_id")
    REFERENCES "app"."analysis_profile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "app"."analysis_dataset" (
  "analysis_id" uuid NOT NULL,
  "dataset_id" bigint NOT NULL,
  "dataset_code" text NOT NULL,
  "category_code" text NOT NULL,
  CONSTRAINT "analysis_dataset_pkey" PRIMARY KEY ("analysis_id", "dataset_code"),
  CONSTRAINT "analysis_dataset_analysis_id_fkey" FOREIGN KEY ("analysis_id")
    REFERENCES "app"."analysis"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "app"."analysis"
  ADD COLUMN "profile_id" uuid,
  ADD COLUMN "profile_name" text,
  ADD CONSTRAINT "analysis_profile_id_fkey" FOREIGN KEY ("profile_id")
    REFERENCES "app"."analysis_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "analysis_profile_id_idx" ON "app"."analysis"("profile_id");

ALTER TABLE "app"."analysis_schedule"
  ADD COLUMN "profile_id" uuid,
  ADD CONSTRAINT "analysis_schedule_profile_id_fkey" FOREIGN KEY ("profile_id")
    REFERENCES "app"."analysis_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Seed + backfill. Databases without the landwatch schema (test DBs) only get
-- the two category rows.
DO $$
DECLARE
  v_tier1 uuid;
BEGIN
  INSERT INTO app.analysis_profile
    (code, name, is_default, is_system, include_all_families, all_families_min_year)
  VALUES ('TIER_1', 'Tier 1', true, true, false, NULL)
  RETURNING id INTO v_tier1;

  INSERT INTO app.analysis_profile
    (code, name, is_default, is_system, include_all_families, all_families_min_year)
  VALUES ('COMPLETA', 'Completa', false, true, true, 2008);

  IF to_regclass('landwatch.lw_dataset') IS NULL THEN
    RETURN;
  END IF;

  -- Tier 1 must reproduce today's datasets. If PRODES 2008-2019 of the other
  -- biomes was ingested before this migration, Tier 1 would include it.
  IF EXISTS (
    SELECT 1
    FROM landwatch.lw_dataset d
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    WHERE c.code = 'PRODES'
      AND d.code !~ '^PRODES_(AMAZON_NB|LEGAL_AMZ)_'
      -- CASE keeps the cast away from non-annual codes (AND order is not guaranteed)
      AND CASE WHEN d.code ~ '_[0-9]{4}$' THEN right(d.code, 4)::int < 2020 ELSE false END
  ) THEN
    RAISE EXCEPTION 'Tier 1 seed: PRODES < 2020 outside Amazon found; run this migration before the PRODES 2008-2019 ingest';
  END IF;

  -- One rule per existing family (except mandatory/DETER), from the lowest
  -- year present today.
  INSERT INTO app.analysis_profile_rule (profile_id, family_code, min_year)
  SELECT v_tier1, fam.family_code, min(fam.year)
  FROM (
    SELECT
      CASE WHEN r.m IS NULL THEN d.code ELSE r.m[1] END AS family_code,
      CASE WHEN r.m IS NULL THEN NULL ELSE r.m[2]::int END AS year
    FROM landwatch.lw_dataset d
    JOIN landwatch.lw_category c ON c.category_id = d.category_id
    LEFT JOIN LATERAL (
      SELECT regexp_match(d.code, '^(.*)_([0-9]{4})$') AS m
    ) r ON true
    WHERE c.code NOT IN ('SICAR', 'BIOMAS', 'DETER')
      AND upper(d.code) NOT LIKE 'DETER%'
  ) fam
  GROUP BY fam.family_code;

  -- Existing STANDARD analyses become Tier 1 with the datasets that were
  -- loaded when they ran.
  UPDATE app.analysis
  SET profile_id = v_tier1, profile_name = 'Tier 1'
  WHERE analysis_kind = 'STANDARD';

  INSERT INTO app.analysis_dataset (analysis_id, dataset_id, dataset_code, category_code)
  SELECT a.id, d.dataset_id, d.code, c.code
  FROM app.analysis a
  CROSS JOIN landwatch.lw_dataset d
  JOIN landwatch.lw_category c ON c.category_id = d.category_id
  JOIN LATERAL (
    SELECT min(v.loaded_at) AS first_loaded_at
    FROM landwatch.lw_dataset_version v
    WHERE v.dataset_id = d.dataset_id
      AND v.status = 'COMPLETED'
  ) fv ON true
  WHERE a.analysis_kind = 'STANDARD'
    AND c.code <> 'DETER'
    AND upper(d.code) NOT LIKE 'DETER%'
    AND fv.first_loaded_at IS NOT NULL
    AND fv.first_loaded_at <= coalesce(a.completed_at, a.created_at);
END $$;

-- Immutability. Rows are inserted only while the analysis is pending (same
-- transaction as its creation); never updated; deleted only by the cascade
-- of the analysis delete.
CREATE OR REPLACE FUNCTION app.analysis_dataset_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM app.analysis
      WHERE id = NEW.analysis_id AND status = 'pending'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'LW001',
        MESSAGE = 'analysis_dataset: insert only allowed for pending analyses';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION USING ERRCODE = 'LW001',
      MESSAGE = 'analysis_dataset is immutable';
  END IF;
  IF EXISTS (SELECT 1 FROM app.analysis WHERE id = OLD.analysis_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'LW001',
      MESSAGE = 'analysis_dataset is immutable';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER analysis_dataset_guard
BEFORE INSERT OR UPDATE OR DELETE ON app.analysis_dataset
FOR EACH ROW EXECUTE FUNCTION app.analysis_dataset_guard();
```

Nota: o trigger é criado **depois** do backfill de propósito (o backfill insere para análises já concluídas).

- [ ] **Passo 5: SQL de validação**

```sql
-- apps/Versionamento/sql/analysis_profiles_validation.sql
-- Run after the 20261204120000_analysis_profiles migration. Read-only except
-- for the trigger checks, which roll back.

-- 1. Categories and Tier 1 rules
SELECT code, name, is_default, is_system, include_all_families, all_families_min_year, is_active
FROM app.analysis_profile ORDER BY code;

SELECT r.family_code, r.min_year
FROM app.analysis_profile_rule r
JOIN app.analysis_profile p ON p.id = r.profile_id
WHERE p.code = 'TIER_1'
ORDER BY r.family_code;

-- 2. Backfill: STANDARD analyses without category or without list (expect 0, 0)
SELECT
  count(*) FILTER (WHERE profile_id IS NULL) AS standard_without_profile,
  count(*) FILTER (
    WHERE NOT EXISTS (SELECT 1 FROM app.analysis_dataset ad WHERE ad.analysis_id = a.id)
  ) AS standard_without_datasets
FROM app.analysis a
WHERE a.analysis_kind = 'STANDARD';

-- 3. DETER analyses must not have a list (expect 0)
SELECT count(*) AS deter_with_datasets
FROM app.analysis_dataset ad
JOIN app.analysis a ON a.id = ad.analysis_id
WHERE a.analysis_kind = 'DETER';

-- 4. Recent analyses list every current non-DETER dataset (expect 0 rows)
WITH latest AS (
  SELECT id FROM app.analysis
  WHERE analysis_kind = 'STANDARD' AND status = 'completed'
  ORDER BY completed_at DESC LIMIT 1
)
SELECT d.code
FROM landwatch.lw_dataset d
JOIN landwatch.lw_category c ON c.category_id = d.category_id
WHERE c.code <> 'DETER'
  AND EXISTS (SELECT 1 FROM landwatch.lw_dataset_version v
              WHERE v.dataset_id = d.dataset_id AND v.status = 'COMPLETED')
  AND NOT EXISTS (SELECT 1 FROM app.analysis_dataset ad, latest
                  WHERE ad.analysis_id = latest.id AND ad.dataset_code = d.code);

-- 5. Trigger: update and delete blocked; cascade allowed
BEGIN;
DO $$
DECLARE
  v_analysis uuid;
BEGIN
  SELECT analysis_id INTO v_analysis FROM app.analysis_dataset LIMIT 1;
  BEGIN
    UPDATE app.analysis_dataset SET category_code = category_code WHERE analysis_id = v_analysis;
    RAISE EXCEPTION 'FAIL: update allowed';
  EXCEPTION WHEN SQLSTATE 'LW001' THEN RAISE NOTICE 'ok: update blocked';
  END;
  BEGIN
    DELETE FROM app.analysis_dataset WHERE analysis_id = v_analysis;
    RAISE EXCEPTION 'FAIL: delete allowed';
  EXCEPTION WHEN SQLSTATE 'LW001' THEN RAISE NOTICE 'ok: delete blocked';
  END;
  BEGIN
    INSERT INTO app.analysis_dataset (analysis_id, dataset_id, dataset_code, category_code)
    VALUES (v_analysis, -1, '__TEST__', '__TEST__');
    RAISE EXCEPTION 'FAIL: insert on non-pending analysis allowed';
  EXCEPTION WHEN SQLSTATE 'LW001' THEN RAISE NOTICE 'ok: insert blocked';
  END;
  DELETE FROM app.analysis WHERE id = v_analysis;
  IF EXISTS (SELECT 1 FROM app.analysis_dataset WHERE analysis_id = v_analysis) THEN
    RAISE EXCEPTION 'FAIL: cascade did not delete rows';
  END IF;
  RAISE NOTICE 'ok: cascade delete allowed';
END $$;
ROLLBACK;
```

Se o passo 5 falhar no `DELETE FROM app.analysis` por outra FK (ex.: `analysis_alert`), troque o `SELECT analysis_id ... LIMIT 1` por uma análise sem alertas: `SELECT ad.analysis_id FROM app.analysis_dataset ad WHERE NOT EXISTS (SELECT 1 FROM app.analysis_alert al WHERE al.analysis_id = ad.analysis_id) LIMIT 1`.

- [ ] **Passo 6: aplicar no staging (pedir confirmação ao usuário antes)**

Rodar (com `DATABASE_URL` de staging exportado a partir de `apps/Versionamento/.env`):
`cd apps/api && npx prisma migrate deploy`
Depois: `psql "$DATABASE_URL_SEM_SCHEMA" -f ../Versionamento/sql/analysis_profiles_validation.sql`
Esperado: Tier 1 com uma regra por família (PRODES_AMAZON_NB/LEGAL_AMZ = 2008, demais PRODES = 2020, não anuais = null); consultas 2 e 3 = 0; consulta 4 sem linhas; quatro `NOTICE ok:`.

- [ ] **Passo 7: commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations/20261204120000_analysis_profiles/migration.sql apps/Versionamento/sql/analysis_profiles_validation.sql
git commit -m "feat(analysis-categories): add profile tables, Tier 1 seed and dataset backfill"
```

---

### Tarefa 3: Resolvedor de categoria

**Arquivos:**
- Criar: `apps/api/src/analysis-categories/analysis-category-resolver.ts`
- Teste: `apps/api/src/analysis-categories/analysis-category-resolver.spec.ts`

- [ ] **Passo 1: testes (falhando)**

```ts
// apps/api/src/analysis-categories/analysis-category-resolver.spec.ts
import { BadRequestException } from '@nestjs/common';
import { AnalysisCategoryResolver } from './analysis-category-resolver';

function makeDb() {
  return {
    analysisProfile: { findFirst: jest.fn() },
    analysisDataset: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    $queryRaw: jest.fn().mockResolvedValue([
      { dataset_id: '1', dataset_code: 'CAR_MT', category_code: 'SICAR', has_completed_version: true },
      { dataset_id: '2', dataset_code: 'PRODES_CERRADO_NB_2010', category_code: 'PRODES', has_completed_version: true },
      { dataset_id: '3', dataset_code: 'PRODES_CERRADO_NB_2021', category_code: 'PRODES', has_completed_version: true },
    ]),
  };
}

const TIER1 = {
  id: 'profile-tier1',
  name: 'Tier 1',
  includeAllFamilies: false,
  allFamiliesMinYear: null,
  rules: [{ profileId: 'profile-tier1', familyCode: 'PRODES_CERRADO_NB', minYear: 2020 }],
};

describe('AnalysisCategoryResolver', () => {
  it('resolves the default category when no id is given', async () => {
    const db = makeDb();
    db.analysisProfile.findFirst.mockResolvedValue(TIER1);

    const resolved = await new AnalysisCategoryResolver().resolve(db as any);

    expect(db.analysisProfile.findFirst).toHaveBeenCalledWith({
      where: { isDefault: true, isActive: true },
      include: { rules: true },
    });
    expect(resolved.profileId).toBe('profile-tier1');
    expect(resolved.profileName).toBe('Tier 1');
    expect(resolved.datasets.map((row) => row.datasetCode)).toEqual([
      'CAR_MT',
      'PRODES_CERRADO_NB_2021',
    ]);
  });

  it('looks up an active category by id', async () => {
    const db = makeDb();
    db.analysisProfile.findFirst.mockResolvedValue(TIER1);

    await new AnalysisCategoryResolver().resolve(db as any, 'cat-2');

    expect(db.analysisProfile.findFirst).toHaveBeenCalledWith({
      where: { id: 'cat-2', isActive: true },
      include: { rules: true },
    });
  });

  it('rejects unknown or inactive categories with ANALYSIS_CATEGORY_INVALID', async () => {
    const db = makeDb();
    db.analysisProfile.findFirst.mockResolvedValue(null);

    await expect(
      new AnalysisCategoryResolver().resolve(db as any, 'missing'),
    ).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_INVALID' },
    });
    await expect(
      new AnalysisCategoryResolver().resolve(db as any, 'missing'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('persists the frozen dataset list', async () => {
    const db = makeDb();

    await new AnalysisCategoryResolver().persistSnapshot(db as any, 'analysis-1', {
      profileId: 'profile-tier1',
      profileName: 'Tier 1',
      datasets: [
        { datasetId: '1', datasetCode: 'CAR_MT', categoryCode: 'SICAR', hasCompletedVersion: true },
      ],
    });

    expect(db.analysisDataset.createMany).toHaveBeenCalledWith({
      data: [
        { analysisId: 'analysis-1', datasetId: 1n, datasetCode: 'CAR_MT', categoryCode: 'SICAR' },
      ],
    });
  });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/analysis-categories/analysis-category-resolver.spec.ts`
Esperado: FAIL com `Cannot find module './analysis-category-resolver'`.

- [ ] **Passo 3: implementar**

```ts
// apps/api/src/analysis-categories/analysis-category-resolver.ts
import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  selectProfileDatasets,
  type CatalogDataset,
} from './analysis-category-rules';

export type ResolvedCategory = {
  profileId: string;
  profileName: string;
  datasets: CatalogDataset[];
};

type CategoryDb = Pick<
  Prisma.TransactionClient,
  'analysisProfile' | 'analysisDataset' | '$queryRaw'
>;

type CatalogRow = {
  dataset_id: string;
  dataset_code: string;
  category_code: string;
  has_completed_version: boolean;
};

export function landwatchSchema(): string {
  const schema = process.env.LANDWATCH_SCHEMA ?? 'landwatch';
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) {
    throw new Error('LANDWATCH_SCHEMA is invalid');
  }
  return schema;
}

// Stateless on purpose: every method receives the client (PrismaService or a
// transaction), so creation can resolve and persist inside one transaction.
@Injectable()
export class AnalysisCategoryResolver {
  async resolve(
    db: Pick<CategoryDb, 'analysisProfile' | '$queryRaw'>,
    categoryId?: string | null,
  ): Promise<ResolvedCategory> {
    const profile = await db.analysisProfile.findFirst({
      where: categoryId
        ? { id: categoryId, isActive: true }
        : { isDefault: true, isActive: true },
      include: { rules: true },
    });
    if (!profile) {
      throw new BadRequestException({
        code: 'ANALYSIS_CATEGORY_INVALID',
        message: categoryId
          ? 'Categoria de análise inexistente ou inativa.'
          : 'Categoria de análise padrão não configurada.',
      });
    }
    const catalog = await this.fetchCatalog(db);
    const datasets = selectProfileDatasets(
      profile,
      profile.rules.map((rule) => ({
        familyCode: rule.familyCode,
        minYear: rule.minYear,
      })),
      catalog,
    );
    return { profileId: profile.id, profileName: profile.name, datasets };
  }

  async fetchCatalog(
    db: Pick<CategoryDb, '$queryRaw'>,
  ): Promise<CatalogDataset[]> {
    const schema = landwatchSchema();
    const rows = await db.$queryRaw<CatalogRow[]>(Prisma.sql`
      SELECT
        d.dataset_id::text AS dataset_id,
        d.code AS dataset_code,
        c.code AS category_code,
        EXISTS (
          SELECT 1
          FROM ${Prisma.raw(`"${schema}"."lw_dataset_version"`)} v
          WHERE v.dataset_id = d.dataset_id
            AND v.status = 'COMPLETED'
        ) AS has_completed_version
      FROM ${Prisma.raw(`"${schema}"."lw_dataset"`)} d
      JOIN ${Prisma.raw(`"${schema}"."lw_category"`)} c
        ON c.category_id = d.category_id
      ORDER BY d.code
    `);
    return (rows ?? []).map((row) => ({
      datasetId: row.dataset_id,
      datasetCode: row.dataset_code,
      categoryCode: row.category_code,
      hasCompletedVersion: row.has_completed_version,
    }));
  }

  async persistSnapshot(
    db: Pick<CategoryDb, 'analysisDataset'>,
    analysisId: string,
    resolved: ResolvedCategory,
  ): Promise<void> {
    if (!resolved.datasets.length) return;
    await db.analysisDataset.createMany({
      data: resolved.datasets.map((dataset) => ({
        analysisId,
        datasetId: BigInt(dataset.datasetId),
        datasetCode: dataset.datasetCode,
        categoryCode: dataset.categoryCode,
      })),
    });
  }
}
```

- [ ] **Passo 4: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/analysis-categories/analysis-category-resolver.spec.ts`
Esperado: PASS (4 testes).

- [ ] **Passo 5: commit**

```bash
git add apps/api/src/analysis-categories/analysis-category-resolver.ts apps/api/src/analysis-categories/analysis-category-resolver.spec.ts
git commit -m "feat(analysis-categories): resolve category datasets and persist snapshot"
```

---

### Tarefa 4: Criação de análises grava categoria e lista congelada

**Arquivos:**
- Alterar: `apps/api/src/analyses/analyses.service.ts` (tipos ~linha 42-80, construtor ~131, `createWithActor` ~257, `createRadiusForActor` ~490, `createGeometryForActor` ~567, `createScheduled` ~711)
- Alterar: `apps/api/src/analyses/dto/create-analysis.dto.ts`, `create-radius-analysis.dto.ts`, `create-geometry-analysis.dto.ts`
- Alterar: `apps/api/src/analyses/automation-analyses.controller.ts:58`
- Criar: `apps/api/src/analysis-categories/analysis-categories.module.ts` (versão mínima; a Tarefa 10 completa)
- Alterar: `apps/api/src/analyses/analyses.module.ts`
- Teste: `apps/api/src/analyses/analyses.service.spec.ts`, `apps/api/src/analyses/automation-analyses.controller.spec.ts`

- [ ] **Passo 1: testes (falhando)**

No topo de `analyses.service.spec.ts`, junto dos imports:

```ts
import { BadRequestException } from '@nestjs/common';
import { AnalysisCategoryResolver } from '../analysis-categories/analysis-category-resolver';
```

Logo abaixo de `const tenantActor = {...} as any;` (fora do `describe`):

```ts
const TIER1_RESOLVED = {
  profileId: 'profile-tier1',
  profileName: 'Tier 1',
  datasets: [
    {
      datasetId: '1',
      datasetCode: 'CAR_MT',
      categoryCode: 'SICAR',
      hasCompletedVersion: true,
    },
  ],
};

beforeEach(() => {
  jest
    .spyOn(AnalysisCategoryResolver.prototype, 'resolve')
    .mockResolvedValue(TIER1_RESOLVED);
  jest
    .spyOn(AnalysisCategoryResolver.prototype, 'persistSnapshot')
    .mockResolvedValue(undefined);
});
```

No final do `describe` principal (onde `makeDeps` está visível), adicionar:

```ts
  describe('analysis categories', () => {
    function makeService(prisma: any, deps: ReturnType<typeof makeDeps>) {
      return new AnalysesService(
        prisma,
        deps.runner as any,
        deps.detail as any,
        deps.cache as any,
        deps.vectorMap as any,
        deps.postprocess as any,
        deps.pdf as any,
        deps.landwatchStatus as any,
        () => now,
      );
    }

    it('creates a STANDARD CAR analysis with the default category snapshot', async () => {
      const prisma = makePrismaMock();
      prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
      prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
      const service = makeService(prisma, makeDeps());

      const result = await service.createForActor(tenantActor, {
        carKey: 'CAR-1',
      });

      expect(AnalysisCategoryResolver.prototype.resolve).toHaveBeenCalledWith(
        prisma,
        undefined,
      );
      expect(prisma.analysis.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            profileId: 'profile-tier1',
            profileName: 'Tier 1',
          }),
        }),
      );
      expect(
        AnalysisCategoryResolver.prototype.persistSnapshot,
      ).toHaveBeenCalledWith(prisma, 'analysis-1', TIER1_RESOLVED);
      expect(result.analysisCategory).toEqual({
        id: 'profile-tier1',
        name: 'Tier 1',
      });
    });

    it('uses the requested category id', async () => {
      const prisma = makePrismaMock();
      prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
      prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
      const service = makeService(prisma, makeDeps());

      await service.createForActor(tenantActor, {
        carKey: 'CAR-1',
        analysisCategoryId: 'cat-2',
      });

      expect(AnalysisCategoryResolver.prototype.resolve).toHaveBeenCalledWith(
        prisma,
        'cat-2',
      );
    });

    it('does not create the analysis when the category is invalid', async () => {
      const prisma = makePrismaMock();
      prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
      prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
      (AnalysisCategoryResolver.prototype.resolve as jest.Mock).mockRejectedValueOnce(
        new BadRequestException({ code: 'ANALYSIS_CATEGORY_INVALID' }),
      );
      const service = makeService(prisma, makeDeps());

      await expect(
        service.createForActor(tenantActor, {
          carKey: 'CAR-1',
          analysisCategoryId: 'missing',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.analysis.create).not.toHaveBeenCalled();
    });

    it('does not attach a category to DETER analyses', async () => {
      const prisma = makePrismaMock();
      prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
      prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
      prisma.analysis.create.mockResolvedValue({
        id: 'analysis-1',
        status: 'pending',
        analysisKind: AnalysisKind.DETER,
      });
      const service = makeService(prisma, makeDeps());

      const result = await service.createForActor(tenantActor, {
        carKey: 'CAR-1',
        analysisKind: AnalysisKind.DETER,
      });

      expect(AnalysisCategoryResolver.prototype.resolve).not.toHaveBeenCalled();
      expect(
        AnalysisCategoryResolver.prototype.persistSnapshot,
      ).not.toHaveBeenCalled();
      expect(prisma.analysis.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ profileId: null, profileName: null }),
        }),
      );
      expect(result.analysisCategory).toBeNull();
    });

    it('snapshots radius analyses inside a transaction', async () => {
      const prisma = makePrismaMock();
      const service = makeService(prisma, makeDeps());

      await service.createRadiusForActor(
        { userId: 'user-1', orgId: 'org-1' },
        { lat: -10, lng: -50, radiusMeters: 1000, name: 'Raio teste' },
      );

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(
        AnalysisCategoryResolver.prototype.persistSnapshot,
      ).toHaveBeenCalledWith(prisma, 'analysis-1', TIER1_RESOLVED);
    });

    it('creates scheduled STANDARD analyses with the schedule category', async () => {
      const prisma = makePrismaMock();
      prisma.farm.findUnique.mockResolvedValue({
        id: 'farm-1',
        orgId: 'org-1',
        carKey: 'CAR-1',
        name: 'Fazenda 1',
        documents: [],
      });
      const service = makeService(prisma, makeDeps());

      await service.createScheduled({
        farmId: 'farm-1',
        createdByUserId: 'user-1',
        analysisKind: AnalysisKind.STANDARD,
        scheduleId: 'schedule-1',
        profileId: 'cat-2',
      });

      expect(AnalysisCategoryResolver.prototype.resolve).toHaveBeenCalledWith(
        prisma,
        'cat-2',
      );
      expect(
        AnalysisCategoryResolver.prototype.persistSnapshot,
      ).toHaveBeenCalledWith(prisma, 'analysis-1', TIER1_RESOLVED);
    });
  });
```

Em `automation-analyses.controller.spec.ts`, adicionar ao `describe` existente (o teste da linha ~57 mostra como montar o controller; copie a montagem dele):

```ts
  it('always creates automation analyses with the default category', async () => {
    const analysesService = {
      createForActor: jest.fn().mockResolvedValue({ analysisId: 'analysis-1' }),
    };
    const actor = { userId: 'user-1', orgId: 'org-1' };
    const actorContext = { fromApiKey: jest.fn().mockResolvedValue(actor) };
    const controller = new AutomationAnalysesController(
      analysesService as any,
      actorContext as any,
      {} as any,
    );

    await controller.create(
      { apiKey: { id: 'key-1' }, headers: {} } as any,
      { carKey: 'CAR-1', analysisCategoryId: 'cat-2' } as any,
    );

    expect(analysesService.createForActor).toHaveBeenCalledWith(actor, {
      carKey: 'CAR-1',
      analysisCategoryId: undefined,
    });
    expect(analysesService.createForActor.mock.calls[0][1].analysisCategoryId).toBeUndefined();
  });
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/analyses/analyses.service.spec.ts src/analyses/automation-analyses.controller.spec.ts`
Esperado: FAIL — erros de tipo `analysisCategoryId`/`profileId` inexistentes e `resolve` não chamado.

- [ ] **Passo 3: módulo mínimo e injeção**

```ts
// apps/api/src/analysis-categories/analysis-categories.module.ts
import { Module } from '@nestjs/common';
import { AnalysisCategoryResolver } from './analysis-category-resolver';

@Module({
  providers: [AnalysisCategoryResolver],
  exports: [AnalysisCategoryResolver],
})
export class AnalysisCategoriesModule {}
```

Em `apps/api/src/analyses/analyses.module.ts`, adicionar `AnalysisCategoriesModule` ao array `imports` (crie o array se não existir) e o import:

```ts
import { AnalysisCategoriesModule } from '../analysis-categories/analysis-categories.module';
```

Em `analyses.service.ts`:

```ts
import {
  AnalysisCategoryResolver,
  type ResolvedCategory,
} from '../analysis-categories/analysis-category-resolver';
```

Construtor: depois de `@Optional() subjectParser?: AnalysisSubjectParserService,` adicionar `@Optional() categories?: AnalysisCategoryResolver,` e, no corpo, `this.categories = categories ?? new AnalysisCategoryResolver();`. Declarar o campo junto de `subjectParser`: `private readonly categories: AnalysisCategoryResolver;`.

Adicionar `analysisCategoryId?: string;` em `CreateAnalysisInput`, `CreateRadiusAnalysisInput` e `CreateGeometryAnalysisInput`.

Helpers privados (perto de `findScopedFarm`):

```ts
  private categoryData(category: ResolvedCategory | null) {
    return {
      profileId: category?.profileId ?? null,
      profileName: category?.profileName ?? null,
    };
  }

  private categoryResponse(category: ResolvedCategory | null) {
    return category
      ? { id: category.profileId, name: category.profileName }
      : null;
  }

  // Used by schedules to validate a category before storing it.
  async assertCategoryUsable(categoryId: string): Promise<string> {
    const resolved = await this.categories.resolve(this.prisma, categoryId);
    return resolved.profileId;
  }
```

- [ ] **Passo 4: `createWithActor` (CAR, GTA, automação)**

Logo depois de `await this.ensureCarExists(carKey, analysisDate);`:

```ts
    const category =
      analysisKind === AnalysisKind.STANDARD
        ? await this.categories.resolve(this.prisma, input.analysisCategoryId)
        : null;
```

Dentro do `$transaction`, trocar `return tx.analysis.create({ ... });` por:

```ts
      const created = await tx.analysis.create({
        data: {
          carKey,
          analysisDocs: documents as Prisma.InputJsonValue,
          analysisDate: new Date(analysisDate),
          status: 'pending',
          analysisKind,
          createdByUserId: userId,
          orgId: analysisOrgId ?? undefined,
          farmId,
          farmNameSnapshot,
          hasIntersections: false,
          intersectionCount: 0,
          ...this.categoryData(category),
        },
        select: {
          id: true,
          carKey: true,
          analysisDate: true,
          status: true,
          analysisKind: true,
        },
      });
      if (category) {
        await this.categories.persistSnapshot(tx, created.id, category);
      }
      return created;
```

No `return` final do método, adicionar `analysisCategory: this.categoryResponse(category),`.

- [ ] **Passo 5: `createRadiusForActor`**

Depois do cálculo de `cnpjDocs`, antes da criação:

```ts
    const category = await this.categories.resolve(
      this.prisma,
      input.analysisCategoryId,
    );
```

Trocar `const analysis = await this.prisma.analysis.create({ ... });` por:

```ts
    const analysis = await this.prisma.$transaction(async (tx) => {
      const created = await tx.analysis.create({
        data: {
          subjectType: 'RADIUS',
          carKey: null,
          analysisDocs: documents as Prisma.InputJsonValue,
          analysisDate: new Date(analysisDate),
          status: 'pending',
          analysisKind: AnalysisKind.STANDARD,
          createdByUserId: userId,
          orgId: orgId ?? undefined,
          farmId: null,
          farmNameSnapshot: name,
          radiusCenterLat: input.lat,
          radiusCenterLng: input.lng,
          radiusM: input.radiusMeters,
          hasIntersections: false,
          intersectionCount: 0,
          ...this.categoryData(category),
        },
        select: {
          id: true,
          analysisDate: true,
          status: true,
          analysisKind: true,
          subjectType: true,
        },
      });
      await this.categories.persistSnapshot(tx, created.id, category);
      return created;
    });
```

No `return` final, adicionar `analysisCategory: this.categoryResponse(category),`.

- [ ] **Passo 6: `createGeometryForActor`**

Antes de `const parsed = await this.subjectParser.parse(...)`:

```ts
    const category = await this.categories.resolve(
      this.prisma,
      input.analysisCategoryId,
    );
```

No `tx.analysis.create({ data: {...} })`, adicionar `...this.categoryData(category),` ao fim de `data`. Logo antes de `return created;` (depois da checagem `inserted !== 1`):

```ts
      await this.categories.persistSnapshot(tx, created.id, category);
```

No `return` final, adicionar `analysisCategory: this.categoryResponse(category),`.

- [ ] **Passo 7: `createScheduled`**

Assinatura: adicionar `profileId?: string | null;` ao tipo de `input`. Depois do cálculo de `docs`:

```ts
    const category =
      input.analysisKind === AnalysisKind.STANDARD
        ? await this.categories.resolve(this.prisma, input.profileId ?? null)
        : null;
```

Trocar `const analysis = await this.prisma.analysis.create({ ... select: { id: true } });` por:

```ts
    const analysis = await this.prisma.$transaction(async (tx) => {
      const created = await tx.analysis.create({
        data: {
          carKey: farm.carKey,
          analysisDocs: docs as Prisma.InputJsonValue,
          analysisDate: new Date(analysisDate),
          status: 'pending',
          analysisKind: input.analysisKind,
          createdByUserId: input.createdByUserId,
          orgId: farm.orgId ?? undefined,
          farmId: farm.id,
          farmNameSnapshot: this.normalizeFarmNameInput(farm.name),
          scheduleId: input.scheduleId,
          hasIntersections: false,
          intersectionCount: 0,
          ...this.categoryData(category),
        },
        select: { id: true },
      });
      if (category) {
        await this.categories.persistSnapshot(tx, created.id, category);
      }
      return created;
    });
```

- [ ] **Passo 8: DTOs e automação**

Em `create-analysis.dto.ts`, `create-radius-analysis.dto.ts` e `create-geometry-analysis.dto.ts` (importar `IsUUID` onde faltar):

```ts
  @IsOptional()
  @IsUUID()
  analysisCategoryId?: string;
```

Em `automation-analyses.controller.ts`, no `create`, trocar `return this.analyses.createForActor(actor, dto);` por:

```ts
    // Automation always runs the default category (Tier 1); integrations
    // never choose one.
    return this.analyses.createForActor(actor, {
      ...dto,
      analysisCategoryId: undefined,
    });
```

- [ ] **Passo 9: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/analyses src/gta src/schedules`
Esperado: PASS em tudo. Se algum teste antigo de `createScheduled`/`createRadiusForActor` falhar porque o mock não tinha `$transaction` com callback, ajuste o mock daquele arquivo para `$transaction: jest.fn(async (fn: any) => fn(prisma))`.

- [ ] **Passo 10: commit**

```bash
git add apps/api/src/analysis-categories/analysis-categories.module.ts apps/api/src/analyses/analyses.module.ts apps/api/src/analyses/analyses.service.ts apps/api/src/analyses/analyses.service.spec.ts apps/api/src/analyses/dto apps/api/src/analyses/automation-analyses.controller.ts apps/api/src/analyses/automation-analyses.controller.spec.ts
git commit -m "feat(analyses): store category and frozen dataset list on creation"
```

---

### Tarefa 5: Funções SQL com `p_dataset_ids`

**Arquivos:**
- Alterar: `apps/Versionamento/create_functions.sql` (linhas 5-9 e funções nas linhas ~798, ~930, ~1009, ~1062, ~1134, ~1219)
- Criar: `apps/Versionamento/sql/analysis_dataset_filter_apply.sql` (gerado)
- Criar: `apps/Versionamento/sql/analysis_dataset_filter_validation.sql`

- [ ] **Passo 1: DROPs no topo de `create_functions.sql`**

Depois da linha `DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area_legacy(text, date);` adicionar:

```sql
DROP FUNCTION IF EXISTS landwatch.fn_intersections_current_area_geom(geometry);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area_geom(geometry, date);
```

(As linhas 5-9 já removem as assinaturas antigas `(text)` e `(text, date)`; a assinatura nova tem um parâmetro a mais, então o `CREATE OR REPLACE` não colide.)

- [ ] **Passo 2: assinaturas e filtro em cada função**

Fazer as trocas abaixo **dentro do bloco de cada função** (o mesmo `WHERE` aparece em várias funções; edite um bloco por vez):

1. `fn_intersections_current_simple`:
   - `CREATE OR REPLACE FUNCTION landwatch.fn_intersections_current_simple(p_cod_imovel text)` →
     `CREATE OR REPLACE FUNCTION landwatch.fn_intersections_current_simple(p_cod_imovel text, p_dataset_ids bigint[] DEFAULT NULL)`
   - No `UNION ALL` (parte não-SICAR), depois de `WHERE c.code NOT IN ('SICAR', 'DETER')` inserir a linha
     `    AND (p_dataset_ids IS NULL OR a.dataset_id = ANY(p_dataset_ids))`
2. `fn_intersections_current_area`: mesma troca de assinatura (`(p_cod_imovel text, p_dataset_ids bigint[] DEFAULT NULL)`) e mesma linha com `a.dataset_id`.
3. `fn_intersections_current_area_geom`:
   - `(p_subject geometry)` → `(p_subject geometry, p_dataset_ids bigint[] DEFAULT NULL)`
   - linha com `a.dataset_id` depois de `WHERE c.code NOT IN ('SICAR', 'DETER')`.
4. `fn_intersections_asof_area_geom`:
   - parâmetros `p_subject geometry,\n  p_as_of_date date` → `p_subject geometry,\n  p_as_of_date date,\n  p_dataset_ids bigint[] DEFAULT NULL`
   - dentro do `CROSS JOIN LATERAL (... ) candidates`, depois de `WHERE c.code NOT IN ('SICAR', 'DETER')` inserir
     `      AND (p_dataset_ids IS NULL OR h.dataset_id = ANY(p_dataset_ids))`
5. `fn_intersections_asof_area_legacy`:
   - `(p_cod_imovel text, p_as_of_date date)` → `(p_cod_imovel text, p_as_of_date date, p_dataset_ids bigint[] DEFAULT NULL)`
   - na parte não-SICAR, linha com `h.dataset_id`.
6. `fn_intersections_asof_area`: igual ao item 5 (filtro dentro do `CROSS JOIN LATERAL`, com `h.dataset_id`).

Não alterar `fn_intersections_asof_simple` (não é usada pelo runner).

Conferir: `grep -c "p_dataset_ids IS NULL" apps/Versionamento/create_functions.sql` → `6`.

- [ ] **Passo 3: gerar o script de aplicação isolado**

Rodar (da raiz do repo):

```bash
python3 - <<'EOF'
import re
from pathlib import Path
src = Path("apps/Versionamento/create_functions.sql").read_text(encoding="utf-8")
names = [
    "fn_intersections_current_simple",
    "fn_intersections_current_area",
    "fn_intersections_current_area_geom",
    "fn_intersections_asof_area_geom",
    "fn_intersections_asof_area_legacy",
    "fn_intersections_asof_area",
]
blocks = []
for name in names:
    m = re.search(
        r"CREATE OR REPLACE FUNCTION landwatch\." + name + r"\(.*?\n\$\$;\n",
        src,
        re.S,
    )
    assert m, name
    assert "p_dataset_ids IS NULL" in m.group(0), name
    blocks.append(m.group(0))
header = """-- Adds p_dataset_ids (analysis categories) to the intersection functions.
-- Generated from create_functions.sql. Safe for the current API: calls without
-- the new argument keep the old behavior (DEFAULT NULL = all datasets).
BEGIN;
DROP FUNCTION IF EXISTS landwatch.fn_intersections_current_simple(text);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_current_area(text);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_current_area_geom(geometry);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area_geom(geometry, date);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area_legacy(text, date);
DROP FUNCTION IF EXISTS landwatch.fn_intersections_asof_area(text, date);

"""
Path("apps/Versionamento/sql/analysis_dataset_filter_apply.sql").write_text(
    header + "\n".join(blocks) + "\nCOMMIT;\n", encoding="utf-8"
)
print("ok")
EOF
```

Esperado: `ok`. Conferir `grep -c "CREATE OR REPLACE FUNCTION" apps/Versionamento/sql/analysis_dataset_filter_apply.sql` → `6`.

Atenção: o regex não-guloso de `fn_intersections_current_area` pode casar com `fn_intersections_current_area_geom`? Não: o padrão exige `\(` logo após o nome. O mesmo vale para `fn_intersections_asof_area`.

- [ ] **Passo 4: SQL de validação**

```sql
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
```

- [ ] **Passo 5: aplicar e validar no staging (pedir confirmação ao usuário antes)**

Rodar: `psql "$STAGING_URL" -v ON_ERROR_STOP=1 -f apps/Versionamento/sql/analysis_dataset_filter_apply.sql`
Depois: `psql "$STAGING_URL" -v car="'<CAR com interseções>'" -f apps/Versionamento/sql/analysis_dataset_filter_validation.sql`
Esperado: consulta 1 com três números iguais; consulta 2 só com a linha SICAR e `UNIDADES_CONSERVACAO`; consulta 4 com 6 linhas, todas terminando em `p_dataset_ids bigint[]`.

- [ ] **Passo 6: commit**

```bash
git add apps/Versionamento/create_functions.sql apps/Versionamento/sql/analysis_dataset_filter_apply.sql apps/Versionamento/sql/analysis_dataset_filter_validation.sql
git commit -m "feat(versionamento): filter intersection functions by dataset ids"
```

---

### Tarefa 6: Runner usa a lista congelada

**Arquivos:**
- Alterar: `apps/api/src/analyses/analysis-runner.service.ts` (`processAnalysis` ~124-230, builders ~400-700)
- Teste: `apps/api/src/analyses/analysis-runner.service.spec.ts`

- [ ] **Passo 1: mock padrão da lista**

Em `analysis-runner.service.spec.ts`, acima de `function makePrismaMock()`:

```ts
const DEFAULT_SNAPSHOT = [
  'SICAR',
  'PRODES_AMZ_2024',
  'PRODES_CERRADO_NB_2021',
  'PRODES_LEGAL_AMZ_2023',
  'PRODES_MATA_ATLANTICA_NB_2020',
  'UNIDADES_CONSERVACAO',
].map((datasetCode, index) => ({
  datasetId: BigInt(index + 1),
  datasetCode,
}));
```

Dentro de `makePrismaMock`, criar `const analysisDataset = { findMany: jest.fn().mockResolvedValue(DEFAULT_SNAPSHOT) };` e incluir `analysisDataset` no objeto retornado (não precisa no `$transaction`).

- [ ] **Passo 2: testes (falhando)** — adicionar no fim do `describe`

```ts
  it('keeps only datasets from the analysis snapshot', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      status: 'pending',
      analysisDocs: [],
    });
    prisma.analysisDataset.findMany.mockResolvedValue([
      { datasetId: 1n, datasetCode: 'SICAR' },
      { datasetId: 2n, datasetCode: 'PRODES_AMZ_2024' },
    ]);
    const base = {
      snapshot_date: '2026-01-01',
      geometry_type: 'ST_Polygon',
      sicar_area_m2: '100',
      feature_area_m2: '10',
      overlap_area_m2: '5',
      overlap_pct_of_sicar: '5',
    };
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        ...base,
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      { ...base, category_code: 'PRODES', dataset_code: 'PRODES_AMZ_2024', feature_id: 2n, geom_id: 102n },
      { ...base, category_code: 'UCS', dataset_code: 'UNIDADES_CONSERVACAO', feature_id: 3n, geom_id: 103n },
    ]);
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-1');

    const saved = prisma.analysisResult.createMany.mock.calls[0][0].data;
    expect(saved.map((row: any) => row.datasetCode)).toEqual([
      'SICAR',
      'PRODES_AMZ_2024',
    ]);
    expect(prisma.$queryRaw.mock.calls[0][0].values).toContainEqual(['1', '2']);
  });

  it('fails a STANDARD analysis that has no dataset snapshot', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      status: 'pending',
      analysisDocs: [],
    });
    prisma.analysisDataset.findMany.mockResolvedValue([]);
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-1');

    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({ status: 'failed' }),
      }),
    );
  });

  it('does not read a dataset snapshot for DETER analyses', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.DETER,
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([]);
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-1');

    expect(prisma.analysisDataset.findMany).not.toHaveBeenCalled();
  });

  it('passes snapshot dataset ids to every STANDARD intersection function', () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner: any = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );
    const ids = ['10', '11'];
    const queries = [
      runner.buildStandardCurrentAreaQuery('landwatch', 'CAR-1', ids),
      runner.buildStandardAsofAreaQuery('landwatch', 'CAR-1', '2026-01-31', ids),
      runner.buildStandardCurrentFastQuery('landwatch', 'CAR-1', ids),
      runner.buildRadiusCurrentAreaQuery('landwatch', -10, -50, 1000, ids),
      runner.buildRadiusAsofAreaQuery('landwatch', -10, -50, 1000, '2026-01-31', ids),
      runner.buildGeometryCurrentAreaQuery('landwatch', 'analysis-1', ids),
      runner.buildGeometryAsofAreaQuery('landwatch', 'analysis-1', '2026-01-31', ids),
    ];
    for (const query of queries) {
      expect(extractSqlText(query)).toContain('p_dataset_ids =>');
      expect(query.values).toContainEqual(ids);
    }
    expect(
      extractSqlText(runner.buildStandardCurrentAreaQuery('landwatch', 'CAR-1')),
    ).not.toContain('p_dataset_ids');
  });
```

- [ ] **Passo 3: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/analyses/analysis-runner.service.spec.ts`
Esperado: os 4 testes novos FAIL; os antigos continuam PASS.

- [ ] **Passo 4: helper de argumento e builders**

Adicionar ao serviço:

```ts
  private datasetIdsArg(datasetIds: string[] | null) {
    return datasetIds
      ? Prisma.sql`, p_dataset_ids => ${datasetIds}::bigint[]`
      : Prisma.empty;
  }
```

Adicionar um último parâmetro `datasetIds: string[] | null = null` a cada builder abaixo e usar `this.datasetIdsArg(datasetIds)` dentro da chamada da função:

- `buildStandardCurrentAreaQuery(schema, carKey, datasetIds = null)`: `SELECT * FROM ${fn}(${carKey}${this.datasetIdsArg(datasetIds)})`
- `buildStandardAsofAreaQuery(schema, carKey, analysisDate, datasetIds = null)`: `SELECT * FROM ${fn}(${carKey}, ${analysisDate}::date${this.datasetIdsArg(datasetIds)})`
- `buildStandardCurrentFastQuery(schema, carKey, datasetIds = null)`: `SELECT * FROM ${fn}(${carKey}${this.datasetIdsArg(datasetIds)})`
- `buildRadiusCurrentAreaQuery(schema, lat, lng, radiusM, datasetIds = null)`: `SELECT * FROM ${fn}((SELECT geom FROM subject)${this.datasetIdsArg(datasetIds)})`
- `buildRadiusAsofAreaQuery(schema, lat, lng, radiusM, analysisDate, datasetIds = null)`: `SELECT * FROM ${fn}((SELECT geom FROM subject), ${analysisDate}::date${this.datasetIdsArg(datasetIds)})`
- `buildGeometryCurrentAreaQuery(schema, analysisId, datasetIds = null)`: igual ao raio atual.
- `buildGeometryAsofAreaQuery(schema, analysisId, analysisDate, datasetIds = null)`: igual ao raio as-of.
- `buildAreaFallbackQuery(schema, carKey, analysisDate?, datasetIds = null)`: repassar `datasetIds` aos dois builders que chama.
- `buildIntersectionsQuery(schema, carKey, analysisDate?, kind = STANDARD, datasetIds = null)`: repassar aos três builders STANDARD (não aos DETER).

Tipar o parâmetro como `datasetIds: string[] | null = null` (sem `?`).

- [ ] **Passo 5: executores**

- `executeRadiusIntersectionsQuery(schema, lat, lng, radiusM, analysisDate, analysisId, datasetIds: string[] | null)`: repassar aos dois builders.
- `executeGeometryIntersectionsQuery(schema, analysisId, analysisDate, datasetIds: string[] | null)`: repassar.
- `executeIntersectionsQuery(schema, carKey, analysisDate, kind, analysisId, datasetIds: string[] | null)`: repassar a `buildIntersectionsQuery(..., kind, datasetIds)` e a `buildAreaFallbackQuery(schema, carKey, analysisDate, datasetIds)`.

- [ ] **Passo 6: `processAnalysis`**

Depois do bloco `if (analysisDate && this.isCurrentAnalysisDate(analysisDate)) { ... }` e antes de `let rawIntersections`:

```ts
      let datasetIds: string[] | null = null;
      let allowedDatasetCodes: Set<string> | null = null;
      if (kind === AnalysisKind.STANDARD) {
        const snapshot = await this.prisma.analysisDataset.findMany({
          where: { analysisId },
          select: { datasetId: true, datasetCode: true },
        });
        if (!snapshot.length) {
          // Never fall back to "all datasets": that would silently change
          // what the analysis covers.
          await this.prisma.analysis.update({
            where: { id: analysisId },
            data: { status: 'failed', completedAt: this.nowProvider() },
          });
          this.logEvent('analysis.failed', {
            analysisId,
            reason: 'missing_dataset_snapshot',
            durationMs: this.elapsedMs(startedAt),
          });
          return;
        }
        datasetIds = snapshot.map((row) => row.datasetId.toString());
        allowedDatasetCodes = new Set(snapshot.map((row) => row.datasetCode));
      }
```

Passar `datasetIds` como último argumento nas três chamadas `executeRadiusIntersectionsQuery`, `executeGeometryIntersectionsQuery` e `executeIntersectionsQuery`.

Trocar o filtro:

```ts
      const intersections = Array.isArray(rawIntersections)
        ? rawIntersections.filter(
            (row) =>
              this.shouldKeepRow(row, kind) &&
              (!allowedDatasetCodes ||
                this.isBaseSicarIntersection(row) ||
                allowedDatasetCodes.has(row.dataset_code)),
          )
        : [];
```

- [ ] **Passo 7: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/analyses/analysis-runner.service.spec.ts`
Esperado: PASS em todos (antigos + 4 novos).

- [ ] **Passo 8: commit**

```bash
git add apps/api/src/analyses/analysis-runner.service.ts apps/api/src/analyses/analysis-runner.service.spec.ts
git commit -m "feat(analyses): run intersections only on the analysis dataset snapshot"
```

---

### Tarefa 7: Detalhe, página pública e PDF usam a lista congelada

**Arquivos:**
- Criar: `apps/api/src/analyses/analysis-dataset-snapshot.ts` (+ `.spec.ts`)
- Alterar: `apps/api/src/analyses/analysis-detail.service.ts` (Promise.all ~275-320, `fetchDatasets` ~1963)
- Alterar: `apps/api/src/analyses/analysis-cache.constants.ts`
- Alterar: `apps/api/src/analyses/pdf/analysis-pdf.service.ts` (type ~70, `drawMetaGrid` ~657)
- Teste: `apps/api/src/analyses/analysis-detail.service.spec.ts`

- [ ] **Passo 1: testes (falhando)**

```ts
// apps/api/src/analyses/analysis-dataset-snapshot.spec.ts
import { AnalysisKind } from '@prisma/client';
import { scopeDocMatchesToDatasets } from './analysis-dataset-snapshot';

describe('scopeDocMatchesToDatasets', () => {
  const matches = [
    { dataset_code: 'LISTA_EMBARGOS_IBAMA', category_code: 'LISTA_EMBARGOS_IBAMA', doc_normalized: '1' },
    { dataset_code: 'NOVO_DATASET', category_code: 'NOVO', doc_normalized: '1' },
  ];
  const datasets = [{ dataset_code: 'LISTA_EMBARGOS_IBAMA' }];

  it('drops doc matches from datasets outside the snapshot', () => {
    expect(
      scopeDocMatchesToDatasets(matches, datasets, AnalysisKind.STANDARD).map(
        (row) => row.dataset_code,
      ),
    ).toEqual(['LISTA_EMBARGOS_IBAMA']);
  });

  it('keeps DETER doc matches unchanged', () => {
    expect(scopeDocMatchesToDatasets(matches, datasets, AnalysisKind.DETER)).toBe(matches);
  });
});
```

Em `analysis-detail.service.spec.ts`, adicionar ao `describe` principal:

```ts
  it('lists only the datasets frozen for a STANDARD analysis', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValue([]);
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => new Date('2026-02-01T00:00:00Z'),
    );

    await (service as any).fetchDatasets('landwatch', 'analysis-1', AnalysisKind.STANDARD);

    const query = prisma.$queryRaw.mock.calls[0][0];
    expect(query.strings.join(' ')).toContain('"app"."analysis_dataset"');
    expect(query.values).toContain('analysis-1');
  });

  it('keeps listing every dataset for DETER analyses', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValue([]);
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => new Date('2026-02-01T00:00:00Z'),
    );

    await (service as any).fetchDatasets('landwatch', 'analysis-1', AnalysisKind.DETER);

    const query = prisma.$queryRaw.mock.calls[0][0];
    expect(query.strings.join(' ')).not.toContain('analysis_dataset');
  });
```

(Se `AnalysisKind` não estiver importado no spec, adicionar `import { AnalysisKind } from '@prisma/client';`.)

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/analyses/analysis-dataset-snapshot.spec.ts src/analyses/analysis-detail.service.spec.ts`
Esperado: FAIL (módulo inexistente; SQL sem `analysis_dataset`).

- [ ] **Passo 3: filtro puro**

```ts
// apps/api/src/analyses/analysis-dataset-snapshot.ts
import { AnalysisKind } from '@prisma/client';

// Doc (CPF/CNPJ) matches are computed when the analysis is opened; keep only
// those from datasets the analysis was run against.
export function scopeDocMatchesToDatasets<T extends { dataset_code: string }>(
  matches: T[],
  datasets: Array<{ dataset_code: string }>,
  analysisKind: AnalysisKind,
): T[] {
  if (analysisKind === AnalysisKind.DETER) return matches;
  const codes = new Set(datasets.map((row) => row.dataset_code));
  return matches.filter((row) => codes.has(row.dataset_code));
}
```

- [ ] **Passo 4: `fetchDatasets` e doc matches no detalhe**

Substituir `fetchDatasets` por:

```ts
  private async fetchDatasets(
    schema: string,
    analysisId: string,
    analysisKind: AnalysisKind,
  ): Promise<DatasetRow[]> {
    const datasetTable = Prisma.raw(`"${schema}"."lw_dataset"`);
    if (analysisKind === AnalysisKind.DETER) {
      const rows = await this.prisma.$queryRaw<DatasetRow[]>(Prisma.sql`
        SELECT
          d.code AS dataset_code,
          c.code AS category_code,
          d.description,
          d.is_spatial
        FROM ${datasetTable} d
        JOIN ${Prisma.raw(`"${schema}"."lw_category"`)} c ON c.category_id = d.category_id
        ORDER BY c.code, d.code
      `);
      return Array.isArray(rows) ? rows : [];
    }
    // STANDARD: only the datasets frozen when the analysis was created.
    const rows = await this.prisma.$queryRaw<DatasetRow[]>(Prisma.sql`
      SELECT
        ad.dataset_code,
        ad.category_code,
        d.description,
        COALESCE(d.is_spatial, true) AS is_spatial
      FROM "app"."analysis_dataset" ad
      LEFT JOIN ${datasetTable} d ON d.dataset_id = ad.dataset_id
      WHERE ad.analysis_id = ${analysisId}::uuid
      ORDER BY ad.category_code, ad.dataset_code
    `);
    return Array.isArray(rows) ? rows : [];
  }
```

No `Promise.all` de `getById`: trocar `this.fetchDatasets(schema),` por `this.fetchDatasets(schema, analysis.id, analysisKind),` e, no destructuring, renomear `docMatches,` para `rawDocMatches,`. Logo depois do `]);` que fecha o `Promise.all`, adicionar:

```ts
    const docMatches = scopeDocMatchesToDatasets(
      rawDocMatches,
      datasets,
      analysisKind,
    );
```

E o import: `import { scopeDocMatchesToDatasets } from './analysis-dataset-snapshot';`.

Conferir que `analysisKind` é declarado antes do `Promise.all` (hoje é, ~linha 251). `profileName` já sai na resposta pelo `...rest` de `analysis`.

- [ ] **Passo 5: invalidar caches antigos**

Em `analysis-cache.constants.ts`: `export const ANALYSIS_CACHE_VERSION = 22;` (payloads em cache trazem a lista completa de datasets).

- [ ] **Passo 6: PDF**

No tipo `AnalysisDetail` de `analysis-pdf.service.ts` (~linha 76), adicionar `profileName?: string | null;`. Em `drawMetaGrid`, trocar `formatDate(detail.analysisDate),` (primeira linha de `rows`) por:

```ts
        detail.profileName
          ? `${formatDate(detail.analysisDate)} • ${detail.profileName}`
          : formatDate(detail.analysisDate),
```

- [ ] **Passo 7: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/analyses`
Esperado: PASS em tudo.

- [ ] **Passo 8: commit**

```bash
git add apps/api/src/analyses/analysis-dataset-snapshot.ts apps/api/src/analyses/analysis-dataset-snapshot.spec.ts apps/api/src/analyses/analysis-detail.service.ts apps/api/src/analyses/analysis-detail.service.spec.ts apps/api/src/analyses/analysis-cache.constants.ts apps/api/src/analyses/pdf/analysis-pdf.service.ts
git commit -m "feat(analyses): show only the frozen datasets in detail and PDF"
```

---

### Tarefa 8: Alertas ignoram datasets que a análise anterior não cobria

Regra (ajuste da spec 5.4): uma interseção nova é ignorada quando o dataset não estava na lista da análise anterior **e** já existia quando ela rodou (ficou de fora pela categoria, não por ser novo). Dataset carregado depois da análise anterior (ex.: PRODES do ano novo) continua gerando alerta, como hoje.

**Arquivos:**
- Alterar: `apps/api/src/alerts/alerts.service.ts` (~linha 14-77)
- Teste: `apps/api/src/alerts/alerts.service.spec.ts`
- Alterar: `docs/superpowers/specs/2026-12-04-analysis-categories-design.md` (seção 5.4)

- [ ] **Passo 1: testes (falhando)**

Em `makePrismaMock` do spec, adicionar `analysisDataset: { findMany: jest.fn().mockResolvedValue([]) },` e `$queryRaw: jest.fn().mockResolvedValue([]),`. Novos testes:

```ts
  function prodesRow(datasetCode: string, featureId: bigint) {
    return { datasetCode, featureId, categoryCode: 'PRODES', isSicar: false };
  }

  it('ignores datasets that existed but were outside the previous category', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findFirst.mockResolvedValue({
      id: 'analysis-prev',
      completedAt: new Date('2026-12-01T00:00:00Z'),
    });
    prisma.analysisResult.findMany
      .mockResolvedValueOnce([prodesRow('PRODES_2024', 10n), prodesRow('PRODES_2010', 20n)])
      .mockResolvedValueOnce([prodesRow('PRODES_2024', 10n)]);
    prisma.analysisDataset.findMany.mockResolvedValue([
      { analysisId: 'analysis-prev', datasetCode: 'PRODES_2024' },
      { analysisId: 'analysis-current', datasetCode: 'PRODES_2024' },
      { analysisId: 'analysis-current', datasetCode: 'PRODES_2010' },
    ]);
    prisma.$queryRaw.mockResolvedValue([{ code: 'PRODES_2010' }]);

    const service = new AlertsService(prisma);
    const result = await service.createAlertForNovelIntersections({
      analysisId: 'analysis-current',
      farmId: 'farm-1',
      scheduleId: 'schedule-1',
      analysisKind: AnalysisKind.STANDARD,
    });

    expect(result).toBeNull();
    expect(prisma.analysisAlert.create).not.toHaveBeenCalled();
  });

  it('still alerts on datasets loaded after the previous analysis', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findFirst.mockResolvedValue({
      id: 'analysis-prev',
      completedAt: new Date('2026-12-01T00:00:00Z'),
    });
    prisma.analysisResult.findMany
      .mockResolvedValueOnce([prodesRow('PRODES_2024', 10n), prodesRow('PRODES_2026', 30n)])
      .mockResolvedValueOnce([prodesRow('PRODES_2024', 10n)]);
    prisma.analysisDataset.findMany.mockResolvedValue([
      { analysisId: 'analysis-prev', datasetCode: 'PRODES_2024' },
      { analysisId: 'analysis-current', datasetCode: 'PRODES_2024' },
      { analysisId: 'analysis-current', datasetCode: 'PRODES_2026' },
    ]);
    prisma.$queryRaw.mockResolvedValue([]);
    prisma.analysisAlert.create.mockResolvedValue({ id: 'alert-1' });

    const service = new AlertsService(prisma);
    await service.createAlertForNovelIntersections({
      analysisId: 'analysis-current',
      farmId: 'farm-1',
      scheduleId: 'schedule-1',
      analysisKind: AnalysisKind.STANDARD,
    });

    expect(prisma.analysisAlert.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          newIntersectionCount: 1,
          payload: expect.objectContaining({ newKeys: ['PRODES_2026:30'] }),
        }),
      }),
    );
  });
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/alerts/alerts.service.spec.ts`
Esperado: o primeiro teste novo FAIL (alerta criado para `PRODES_2010:20`).

- [ ] **Passo 3: implementar**

Em `createAlertForNovelIntersections`, trocar `select: { id: true },` (busca da anterior) por `select: { id: true, completedAt: true },`. Trocar o cálculo de `newKeys` por:

```ts
    const outOfScope =
      input.analysisKind === AnalysisKind.STANDARD
        ? await this.datasetsOutsidePreviousCategory(
            previous.id,
            previous.completedAt,
            input.analysisId,
          )
        : new Set<string>();
    const newKeys = Array.from(currentKeys).filter(
      (key) =>
        !previousKeys.has(key) &&
        !outOfScope.has(key.slice(0, key.lastIndexOf(':'))),
    );
```

Novo método privado:

```ts
  // Datasets in the current analysis that the previous one did not cover even
  // though they were already loaded: excluded by its category, so their
  // intersections are not "new".
  private async datasetsOutsidePreviousCategory(
    previousId: string,
    previousCompletedAt: Date | null,
    currentId: string,
  ): Promise<Set<string>> {
    const rows = await this.prisma.analysisDataset.findMany({
      where: { analysisId: { in: [previousId, currentId] } },
      select: { analysisId: true, datasetCode: true },
    });
    const previousCodes = new Set(
      rows.filter((row) => row.analysisId === previousId).map((row) => row.datasetCode),
    );
    const candidates = rows
      .filter((row) => row.analysisId === currentId && !previousCodes.has(row.datasetCode))
      .map((row) => row.datasetCode);
    if (!previousCodes.size || !candidates.length || !previousCompletedAt) {
      return new Set();
    }
    const schema = landwatchSchema();
    const existed = await this.prisma.$queryRaw<Array<{ code: string }>>(Prisma.sql`
      SELECT d.code
      FROM ${Prisma.raw(`"${schema}"."lw_dataset"`)} d
      WHERE d.code IN (${Prisma.join(candidates)})
        AND EXISTS (
          SELECT 1
          FROM ${Prisma.raw(`"${schema}"."lw_dataset_version"`)} v
          WHERE v.dataset_id = d.dataset_id
            AND v.status = 'COMPLETED'
            AND v.loaded_at <= ${previousCompletedAt}
        )
    `);
    return new Set((existed ?? []).map((row) => row.code));
  }
```

Imports: `import { landwatchSchema } from '../analysis-categories/analysis-category-resolver';` e garantir `Prisma` e `AnalysisKind` importados de `@prisma/client`.

- [ ] **Passo 4: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/alerts`
Esperado: PASS.

- [ ] **Passo 5: atualizar a spec**

Em `docs/superpowers/specs/2026-12-04-analysis-categories-design.md`, trocar a linha
`- Comparação de novas interseções considera só datasets presentes nas duas análises comparadas.`
por
`- Interseção "nova" de um dataset que já existia quando a análise anterior rodou, mas ficou fora da categoria dela, não gera alerta. Dataset carregado depois (ex.: PRODES do ano novo) continua gerando alerta.`

- [ ] **Passo 6: commit**

```bash
git add apps/api/src/alerts/alerts.service.ts apps/api/src/alerts/alerts.service.spec.ts docs/superpowers/specs/2026-12-04-analysis-categories-design.md
git commit -m "feat(alerts): ignore datasets left out by the previous analysis category"
```

---

### Tarefa 9: Agendamentos guardam a categoria

**Arquivos:**
- Alterar: `apps/api/src/schedules/dto/create-schedule.dto.ts`
- Alterar: `apps/api/src/schedules/schedules.service.ts` (`createForActor`/`createForUser` ~47-90, `runDue` ~296, `runNowForActor` ~363)
- Teste: `apps/api/src/schedules/schedules.service.spec.ts`

- [ ] **Passo 1: testes (falhando)**

```ts
  it('stores the validated category on STANDARD schedules', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.create.mockResolvedValue({
      id: 'schedule-1',
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.WEEKLY,
      isActive: true,
      nextRunAt: new Date('2026-02-19T10:00:00.000Z'),
      farm: { name: 'Farm 1' },
    });
    const analyses = {
      createScheduled: jest.fn(),
      assertCategoryUsable: jest.fn().mockResolvedValue('cat-2'),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    await service.create({ sub: 'entra-sub' } as any, {
      farmId: 'farm-1',
      analysisKind: AnalysisKind.STANDARD,
      frequency: ScheduleFrequency.WEEKLY,
      analysisCategoryId: 'cat-2',
    });

    expect(analyses.assertCategoryUsable).toHaveBeenCalledWith('cat-2');
    expect(prisma.analysisSchedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ profileId: 'cat-2' }),
      }),
    );
  });

  it('runs due schedules with their category', async () => {
    const prisma = makePrismaMock();
    prisma.analysisSchedule.findMany.mockResolvedValue([
      {
        id: 'schedule-1',
        farmId: 'farm-1',
        createdByUserId: 'user-1',
        analysisKind: AnalysisKind.STANDARD,
        frequency: ScheduleFrequency.WEEKLY,
        profileId: 'cat-2',
      },
    ]);
    prisma.analysisSchedule.updateMany.mockResolvedValue({ count: 1 });
    const analyses = {
      createScheduled: jest.fn().mockResolvedValue({ id: 'analysis-1' }),
    };
    const service = new SchedulesService(prisma, analyses as any, () => now);

    await service.runDue();

    expect(analyses.createScheduled).toHaveBeenCalledWith(
      expect.objectContaining({ scheduleId: 'schedule-1', profileId: 'cat-2' }),
    );
  });
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/schedules/schedules.service.spec.ts`
Esperado: FAIL nos 2 testes novos.

- [ ] **Passo 3: implementar**

`create-schedule.dto.ts`:

```ts
  @IsOptional()
  @IsUUID()
  analysisCategoryId?: string;
```

Em `schedules.service.ts`, adicionar `analysisCategoryId?: string;` aos três tipos de `input` (`create`, `createForActor`, `createForUser`). Em `createForUser`, antes de `this.prisma.analysisSchedule.create`:

```ts
    const profileId =
      input.analysisKind === AnalysisKind.STANDARD && input.analysisCategoryId
        ? await this.analyses.assertCategoryUsable(input.analysisCategoryId)
        : null;
```

e no `data` do create: `profileId,`. Nas duas chamadas `this.analyses.createScheduled({ ... })` (em `runDue` e `runNowForActor`), adicionar `profileId: schedule.profileId,`.

Conferir que `AnalysisKind` está importado de `@prisma/client` no serviço.

- [ ] **Passo 4: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/schedules`
Esperado: PASS.

- [ ] **Passo 5: commit**

```bash
git add apps/api/src/schedules
git commit -m "feat(schedules): keep analysis category on schedules"
```

---

### Tarefa 10: API de categorias (listagem e admin)

**Arquivos:**
- Criar: `apps/api/src/analysis-categories/dto/analysis-category.dto.ts`
- Criar: `apps/api/src/analysis-categories/analysis-categories.service.ts` (+ `.spec.ts`)
- Criar: `apps/api/src/analysis-categories/analysis-categories.controller.ts`
- Criar: `apps/api/src/analysis-categories/admin-analysis-categories.controller.ts`
- Alterar: `apps/api/src/analysis-categories/analysis-categories.module.ts`
- Alterar: `apps/api/src/app.module.ts`

- [ ] **Passo 1: testes do serviço (falhando)**

```ts
// apps/api/src/analysis-categories/analysis-categories.service.spec.ts
import { Prisma } from '@prisma/client';
import { AnalysisCategoriesService } from './analysis-categories.service';

const FAMILY_CATALOG = [
  { datasetId: '1', datasetCode: 'PRODES_CERRADO_NB_2010', categoryCode: 'PRODES', hasCompletedVersion: true },
  { datasetId: '2', datasetCode: 'UNIDADES_CONSERVACAO', categoryCode: 'UCS', hasCompletedVersion: true },
];

function makePrisma() {
  const prisma: any = {
    analysisProfile: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    analysisProfileRule: { deleteMany: jest.fn() },
    analysisSchedule: { count: jest.fn().mockResolvedValue(0) },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  return prisma;
}

function makeService(prisma: any) {
  const resolver = { fetchCatalog: jest.fn().mockResolvedValue(FAMILY_CATALOG) };
  return new AnalysisCategoriesService(prisma, resolver as any);
}

const profileRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'cat-1',
  code: 'MINHA',
  name: 'Minha',
  isDefault: false,
  isSystem: false,
  isActive: true,
  includeAllFamilies: false,
  allFamiliesMinYear: null,
  rules: [{ profileId: 'cat-1', familyCode: 'UNIDADES_CONSERVACAO', minYear: null }],
  ...overrides,
});

describe('AnalysisCategoriesService', () => {
  it('creates a category with a code derived from the name', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.create.mockResolvedValue(profileRow());

    const result = await makeService(prisma).create({
      name: 'Minha categoria é ótima',
      includeAllFamilies: false,
      rules: [{ familyCode: 'PRODES_CERRADO_NB', minYear: 2010 }],
    });

    expect(prisma.analysisProfile.create).toHaveBeenCalledWith({
      data: {
        code: 'MINHA_CATEGORIA_E_OTIMA',
        name: 'Minha categoria é ótima',
        includeAllFamilies: false,
        allFamiliesMinYear: null,
        rules: { create: [{ familyCode: 'PRODES_CERRADO_NB', minYear: 2010 }] },
      },
      include: { rules: true },
    });
    expect(result.rules).toEqual([{ familyCode: 'UNIDADES_CONSERVACAO', minYear: null }]);
  });

  it('rejects unknown families', async () => {
    await expect(
      makeService(makePrisma()).create({
        name: 'X categoria',
        includeAllFamilies: false,
        rules: [{ familyCode: 'NAO_EXISTE', minYear: null }],
      }),
    ).rejects.toMatchObject({ response: { code: 'ANALYSIS_CATEGORY_FAMILY_INVALID' } });
  });

  it('rejects a year on a non-annual family', async () => {
    await expect(
      makeService(makePrisma()).create({
        name: 'X categoria',
        includeAllFamilies: false,
        rules: [{ familyCode: 'UNIDADES_CONSERVACAO', minYear: 2010 }],
      }),
    ).rejects.toMatchObject({ response: { code: 'ANALYSIS_CATEGORY_FAMILY_INVALID' } });
  });

  it('rejects an empty category', async () => {
    await expect(
      makeService(makePrisma()).create({ name: 'Vazia', includeAllFamilies: false, rules: [] }),
    ).rejects.toMatchObject({ response: { code: 'ANALYSIS_CATEGORY_EMPTY' } });
  });

  it('maps duplicate names to 409', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    await expect(
      makeService(prisma).create({
        name: 'Tier 1',
        includeAllFamilies: false,
        rules: [{ familyCode: 'UNIDADES_CONSERVACAO', minYear: null }],
      }),
    ).rejects.toMatchObject({ response: { code: 'ANALYSIS_CATEGORY_NAME_TAKEN' } });
  });

  it('does not rename or deactivate system categories', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.findUnique.mockResolvedValue(profileRow({ isSystem: true, name: 'Tier 1' }));
    const service = makeService(prisma);

    await expect(service.update('cat-1', { name: 'Outro' })).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_SYSTEM_LOCKED' },
    });
    await expect(service.update('cat-1', { isActive: false })).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_SYSTEM_LOCKED' },
    });
  });

  it('does not deactivate a category used by active schedules', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.findUnique.mockResolvedValue(profileRow());
    prisma.analysisSchedule.count.mockResolvedValue(2);

    await expect(makeService(prisma).update('cat-1', { isActive: false })).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_IN_USE' },
    });
  });

  it('replaces rules on update', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.findUnique.mockResolvedValue(profileRow());
    prisma.analysisProfile.update.mockResolvedValue(profileRow());

    await makeService(prisma).update('cat-1', {
      rules: [{ familyCode: 'PRODES_CERRADO_NB', minYear: 2010 }],
    });

    expect(prisma.analysisProfileRule.deleteMany).toHaveBeenCalledWith({
      where: { profileId: 'cat-1' },
    });
    expect(prisma.analysisProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'cat-1' },
        data: expect.objectContaining({
          rules: { create: [{ familyCode: 'PRODES_CERRADO_NB', minYear: 2010 }] },
        }),
      }),
    );
  });
});
```

- [ ] **Passo 2: rodar e ver falhar**

Rodar: `cd apps/api && npx jest src/analysis-categories/analysis-categories.service.spec.ts`
Esperado: FAIL (`Cannot find module './analysis-categories.service'`).

- [ ] **Passo 3: DTOs**

```ts
// apps/api/src/analysis-categories/dto/analysis-category.dto.ts
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class AnalysisCategoryRuleDto {
  @IsString()
  @Length(1, 120)
  familyCode!: string;

  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  minYear?: number | null;
}

export class CreateAnalysisCategoryDto {
  @IsString()
  @Length(2, 80)
  name!: string;

  @IsBoolean()
  includeAllFamilies!: boolean;

  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  allFamiliesMinYear?: number | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AnalysisCategoryRuleDto)
  rules!: AnalysisCategoryRuleDto[];
}

export class UpdateAnalysisCategoryDto {
  @IsOptional()
  @IsString()
  @Length(2, 80)
  name?: string;

  @IsOptional()
  @IsBoolean()
  includeAllFamilies?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  allFamiliesMinYear?: number | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AnalysisCategoryRuleDto)
  rules?: AnalysisCategoryRuleDto[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
```

- [ ] **Passo 4: serviço**

```ts
// apps/api/src/analysis-categories/analysis-categories.service.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AnalysisCategoryResolver } from './analysis-category-resolver';
import {
  buildFamilyCatalog,
  type CategoryRule,
  type DatasetFamily,
} from './analysis-category-rules';

type CategoryInput = {
  name?: string;
  includeAllFamilies?: boolean;
  allFamiliesMinYear?: number | null;
  rules?: Array<{ familyCode: string; minYear?: number | null }>;
  isActive?: boolean;
};

type ProfileWithRules = Prisma.AnalysisProfileGetPayload<{
  include: { rules: true };
}>;

function categoryCode(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function shape(profile: ProfileWithRules) {
  return {
    id: profile.id,
    code: profile.code,
    name: profile.name,
    isDefault: profile.isDefault,
    isSystem: profile.isSystem,
    isActive: profile.isActive,
    includeAllFamilies: profile.includeAllFamilies,
    allFamiliesMinYear: profile.allFamiliesMinYear,
    rules: profile.rules
      .map((rule) => ({ familyCode: rule.familyCode, minYear: rule.minYear }))
      .sort((a, b) => a.familyCode.localeCompare(b.familyCode)),
  };
}

@Injectable()
export class AnalysisCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: AnalysisCategoryResolver,
  ) {}

  async listActive() {
    const rows = await this.prisma.analysisProfile.findMany({
      where: { isActive: true },
      include: { rules: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    return rows.map(shape);
  }

  async listAll() {
    const rows = await this.prisma.analysisProfile.findMany({
      include: { rules: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    return rows.map(shape);
  }

  async listFamilies(): Promise<DatasetFamily[]> {
    return buildFamilyCatalog(await this.resolver.fetchCatalog(this.prisma));
  }

  async create(input: Required<Pick<CategoryInput, 'name' | 'includeAllFamilies' | 'rules'>> & CategoryInput) {
    const name = input.name.trim();
    const rules = await this.validateRules(input.rules);
    this.assertNotEmpty(input.includeAllFamilies, rules);
    try {
      const created = await this.prisma.analysisProfile.create({
        data: {
          code: categoryCode(name),
          name,
          includeAllFamilies: input.includeAllFamilies,
          allFamiliesMinYear: input.allFamiliesMinYear ?? null,
          rules: { create: rules },
        },
        include: { rules: true },
      });
      return shape(created);
    } catch (error) {
      throw this.mapUniqueError(error);
    }
  }

  async update(id: string, input: CategoryInput) {
    const current = await this.prisma.analysisProfile.findUnique({
      where: { id },
      include: { rules: true },
    });
    if (!current) {
      throw new NotFoundException({
        code: 'ANALYSIS_CATEGORY_NOT_FOUND',
        message: 'Categoria de análise não encontrada.',
      });
    }
    const name = input.name?.trim();
    if (
      current.isSystem &&
      ((name !== undefined && name !== current.name) || input.isActive === false)
    ) {
      throw new BadRequestException({
        code: 'ANALYSIS_CATEGORY_SYSTEM_LOCKED',
        message: 'Categorias do sistema não podem ser renomeadas nem desativadas.',
      });
    }
    if (input.isActive === false && current.isActive) {
      const schedules = await this.prisma.analysisSchedule.count({
        where: { profileId: id, isActive: true },
      });
      if (schedules > 0) {
        throw new ConflictException({
          code: 'ANALYSIS_CATEGORY_IN_USE',
          message: `Categoria usada por ${schedules} agendamento(s) ativo(s).`,
        });
      }
    }
    const rules = input.rules ? await this.validateRules(input.rules) : null;
    this.assertNotEmpty(
      input.includeAllFamilies ?? current.includeAllFamilies,
      rules ?? current.rules,
    );
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        if (rules) {
          await tx.analysisProfileRule.deleteMany({ where: { profileId: id } });
        }
        return tx.analysisProfile.update({
          where: { id },
          data: {
            ...(name !== undefined ? { name, code: current.isSystem ? current.code : categoryCode(name) } : {}),
            ...(input.includeAllFamilies !== undefined
              ? { includeAllFamilies: input.includeAllFamilies }
              : {}),
            ...(input.allFamiliesMinYear !== undefined
              ? { allFamiliesMinYear: input.allFamiliesMinYear }
              : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(rules ? { rules: { create: rules } } : {}),
          },
          include: { rules: true },
        });
      });
      return shape(updated);
    } catch (error) {
      throw this.mapUniqueError(error);
    }
  }

  private async validateRules(
    rules: Array<{ familyCode: string; minYear?: number | null }>,
  ): Promise<CategoryRule[]> {
    const families = new Map(
      (await this.listFamilies()).map((family) => [family.familyCode, family]),
    );
    const seen = new Set<string>();
    return rules.map((rule) => {
      const family = families.get(rule.familyCode);
      const minYear = rule.minYear ?? null;
      const invalid =
        !family ||
        seen.has(rule.familyCode) ||
        (minYear !== null && family.years.length === 0);
      if (invalid) {
        throw new BadRequestException({
          code: 'ANALYSIS_CATEGORY_FAMILY_INVALID',
          message: `Família de dataset inválida: ${rule.familyCode}`,
        });
      }
      seen.add(rule.familyCode);
      return { familyCode: rule.familyCode, minYear };
    });
  }

  private assertNotEmpty(includeAllFamilies: boolean, rules: unknown[]) {
    if (!includeAllFamilies && rules.length === 0) {
      throw new BadRequestException({
        code: 'ANALYSIS_CATEGORY_EMPTY',
        message: 'Selecione ao menos uma família de dataset.',
      });
    }
  }

  private mapUniqueError(error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException({
        code: 'ANALYSIS_CATEGORY_NAME_TAKEN',
        message: 'Já existe uma categoria com esse nome.',
      });
    }
    return error;
  }
}
```

- [ ] **Passo 5: rodar e ver passar**

Rodar: `cd apps/api && npx jest src/analysis-categories`
Esperado: PASS.

- [ ] **Passo 6: controllers e módulo**

```ts
// apps/api/src/analysis-categories/analysis-categories.controller.ts
import { Controller, Get } from '@nestjs/common';
import { AnalysisCategoriesService } from './analysis-categories.service';

@Controller('v1/analysis-categories')
export class AnalysisCategoriesController {
  constructor(private readonly categories: AnalysisCategoriesService) {}

  @Get()
  list() {
    return this.categories.listActive();
  }
}
```

```ts
// apps/api/src/analysis-categories/admin-analysis-categories.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PlatformAdminGuard } from '../auth/platform-admin.guard';
import { AnalysisCategoriesService } from './analysis-categories.service';
import {
  CreateAnalysisCategoryDto,
  UpdateAnalysisCategoryDto,
} from './dto/analysis-category.dto';

@Controller('v1/admin/analysis-categories')
@UseGuards(PlatformAdminGuard)
export class AdminAnalysisCategoriesController {
  constructor(private readonly categories: AnalysisCategoriesService) {}

  @Get()
  list() {
    return this.categories.listAll();
  }

  @Get('families')
  families() {
    return this.categories.listFamilies();
  }

  @Post()
  create(@Body() dto: CreateAnalysisCategoryDto) {
    return this.categories.create(dto);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAnalysisCategoryDto,
  ) {
    return this.categories.update(id, dto);
  }
}
```

Substituir o módulo:

```ts
// apps/api/src/analysis-categories/analysis-categories.module.ts
import { Module } from '@nestjs/common';
import { AdminAnalysisCategoriesController } from './admin-analysis-categories.controller';
import { AnalysisCategoriesController } from './analysis-categories.controller';
import { AnalysisCategoriesService } from './analysis-categories.service';
import { AnalysisCategoryResolver } from './analysis-category-resolver';

@Module({
  controllers: [AnalysisCategoriesController, AdminAnalysisCategoriesController],
  providers: [AnalysisCategoryResolver, AnalysisCategoriesService],
  exports: [AnalysisCategoryResolver],
})
export class AnalysisCategoriesModule {}
```

Em `app.module.ts`, importar `AnalysisCategoriesModule` e adicioná-lo ao array `imports` (ao lado de `AdminApiKeysModule`). Se `PrismaService` não for global, conferir como `AdminApiKeysModule` o obtém e seguir o mesmo padrão.

- [ ] **Passo 7: build**

Rodar: `cd apps/api && npm run build`
Esperado: build sem erros.

- [ ] **Passo 8: commit**

```bash
git add apps/api/src/analysis-categories apps/api/src/app.module.ts
git commit -m "feat(analysis-categories): add category listing and admin endpoints"
```

---

### Tarefa 11: Web — cliente da API e seletor de categoria

**Arquivos:**
- Criar: `apps/web/src/api/analysis-categories.ts`
- Criar: `apps/web/src/components/analyses/AnalysisCategorySelect.vue`
- Teste: `apps/web/src/components/analyses/__tests__/AnalysisCategorySelect.test.ts`
- Alterar: `apps/web/src/views/NewAnalysisView.vue` (~257, ~1044, ~1213, ~1262, ~1310)
- Alterar: `apps/web/src/views/SchedulesView.vue` (~124, ~216, ~311)

- [ ] **Passo 1: cliente**

```ts
// apps/web/src/api/analysis-categories.ts
import { http } from "@/api/http";
import { unwrapData, type ApiEnvelope } from "@/api/envelope";

export type AnalysisCategoryRule = { familyCode: string; minYear: number | null };

export type AnalysisCategory = {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
  isSystem: boolean;
  isActive: boolean;
  includeAllFamilies: boolean;
  allFamiliesMinYear: number | null;
  rules: AnalysisCategoryRule[];
};

export type DatasetFamily = {
  familyCode: string;
  categoryCode: string;
  years: number[];
  datasetCount: number;
};

export type AnalysisCategoryInput = {
  name?: string;
  includeAllFamilies?: boolean;
  allFamiliesMinYear?: number | null;
  rules?: AnalysisCategoryRule[];
  isActive?: boolean;
};

export async function listAnalysisCategories(): Promise<AnalysisCategory[]> {
  const res = await http.get<ApiEnvelope<AnalysisCategory[]>>("/v1/analysis-categories");
  return unwrapData(res.data);
}

export async function listAdminAnalysisCategories(): Promise<AnalysisCategory[]> {
  const res = await http.get<ApiEnvelope<AnalysisCategory[]>>("/v1/admin/analysis-categories");
  return unwrapData(res.data);
}

export async function listDatasetFamilies(): Promise<DatasetFamily[]> {
  const res = await http.get<ApiEnvelope<DatasetFamily[]>>("/v1/admin/analysis-categories/families");
  return unwrapData(res.data);
}

export async function createAnalysisCategory(input: AnalysisCategoryInput): Promise<AnalysisCategory> {
  const res = await http.post<ApiEnvelope<AnalysisCategory>>("/v1/admin/analysis-categories", input);
  return unwrapData(res.data);
}

export async function updateAnalysisCategory(id: string, input: AnalysisCategoryInput): Promise<AnalysisCategory> {
  const res = await http.patch<ApiEnvelope<AnalysisCategory>>(`/v1/admin/analysis-categories/${id}`, input);
  return unwrapData(res.data);
}
```

- [ ] **Passo 2: teste do seletor (falhando)**

```ts
// apps/web/src/components/analyses/__tests__/AnalysisCategorySelect.test.ts
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import AnalysisCategorySelect from "@/components/analyses/AnalysisCategorySelect.vue";
import { listAnalysisCategories } from "@/api/analysis-categories";

vi.mock("@/api/analysis-categories", () => ({ listAnalysisCategories: vi.fn() }));

const category = (id: string, name: string, isDefault = false) => ({
  id,
  code: name.toUpperCase(),
  name,
  isDefault,
  isSystem: true,
  isActive: true,
  includeAllFamilies: false,
  allFamiliesMinYear: null,
  rules: [],
});

describe("AnalysisCategorySelect", () => {
  it("preselects the default category", async () => {
    (listAnalysisCategories as ReturnType<typeof vi.fn>).mockResolvedValue([
      category("c-full", "Completa"),
      category("c-tier1", "Tier 1", true),
    ]);
    const wrapper = mount(AnalysisCategorySelect, { props: { modelValue: "" } });
    await flushPromises();

    expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["c-tier1"]);
    expect(wrapper.findAll("option").map((o) => o.text())).toEqual(["Completa", "Tier 1"]);
  });

  it("keeps working when categories cannot be loaded", async () => {
    (listAnalysisCategories as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("x"));
    const wrapper = mount(AnalysisCategorySelect, { props: { modelValue: "" } });
    await flushPromises();

    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    expect(wrapper.text()).toContain("categoria padrão será usada");
  });
});
```

Rodar: `cd apps/web && npx vitest run src/components/analyses/__tests__/AnalysisCategorySelect.test.ts`
Esperado: FAIL (componente inexistente).

- [ ] **Passo 3: componente**

```vue
<!-- apps/web/src/components/analyses/AnalysisCategorySelect.vue -->
<script setup lang="ts">
import { onMounted, ref } from "vue";
import { Select as UiSelect } from "@/components/ui";
import { listAnalysisCategories, type AnalysisCategory } from "@/api/analysis-categories";

const props = defineProps<{ modelValue: string; id?: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();

const categories = ref<AnalysisCategory[]>([]);
const loadError = ref("");

onMounted(async () => {
  try {
    categories.value = await listAnalysisCategories();
    if (!props.modelValue) {
      const fallback = categories.value.find((c) => c.isDefault) ?? categories.value[0];
      if (fallback) emit("update:modelValue", fallback.id);
    }
  } catch {
    // Without a category the API uses the default one (Tier 1).
    loadError.value = "Não foi possível carregar as categorias; a categoria padrão será usada.";
  }
});
</script>

<template>
  <div class="grid gap-1">
    <UiSelect
      :id="props.id"
      :model-value="props.modelValue"
      data-testid="analysis-category-select"
      @update:model-value="emit('update:modelValue', $event)"
    >
      <option v-for="category in categories" :key="category.id" :value="category.id">
        {{ category.name }}
      </option>
    </UiSelect>
    <div v-if="loadError" class="text-xs text-muted-foreground">{{ loadError }}</div>
  </div>
</template>
```

Rodar o teste de novo. Esperado: PASS.

- [ ] **Passo 4: `NewAnalysisView.vue`**

Import (junto dos outros componentes):

```ts
import AnalysisCategorySelect from "@/components/analyses/AnalysisCategorySelect.vue";
```

Estado (logo depois de `const analysisForm = reactive({...});`):

```ts
const analysisCategoryId = ref("");
```

Template: imediatamente antes de `<UiLabel for="analysis-date">Data de referência (opcional)</UiLabel>`:

```vue
        <UiLabel for="analysis-category">Categoria da análise</UiLabel>
        <AnalysisCategorySelect id="analysis-category" v-model="analysisCategoryId" />
```

Payloads:
- `performSubmit` (CAR): adicionar `analysisCategoryId: analysisCategoryId.value || undefined,` ao objeto `payload`.
- `submitRadiusAnalysis`: idem no `payload`.
- `submitGeometryAnalysis`: depois de `formData.append("name", name);` adicionar
  `if (analysisCategoryId.value) formData.append("analysisCategoryId", analysisCategoryId.value);`

- [ ] **Passo 5: `SchedulesView.vue`**

Import: `import AnalysisCategorySelect from "@/components/analyses/AnalysisCategorySelect.vue";`

Estado: trocar a declaração de `form` por

```ts
const form = reactive<{ farmId: string; analysisKind: AnalysisKind; frequency: ScheduleFrequency; analysisCategoryId: string }>({
  farmId: '',
  analysisKind: 'STANDARD',
  frequency: 'DAILY',
  analysisCategoryId: '',
});
```

Template: depois do `</div>` que fecha o bloco do select `schedule-kind`:

```vue
        <div v-if="form.analysisKind === 'STANDARD'" class="grid gap-2">
          <UiLabel for="schedule-category">Categoria da análise</UiLabel>
          <AnalysisCategorySelect id="schedule-category" v-model="form.analysisCategoryId" />
        </div>
```

No `http.post('/v1/schedules', {...})`, adicionar
`analysisCategoryId: form.analysisKind === 'STANDARD' && form.analysisCategoryId ? form.analysisCategoryId : undefined,`.

- [ ] **Passo 6: testes das views existentes**

Rodar: `cd apps/web && npx vitest run src/views/__tests__/SchedulesView.test.ts src/views/__tests__/NewAnalysisView.test.ts`
Esperado: PASS. Se falharem por chamada GET inesperada a `/v1/analysis-categories`, adicionar no arquivo de teste: `vi.mock("@/components/analyses/AnalysisCategorySelect.vue", () => ({ default: { template: "<div />" } }));`

- [ ] **Passo 7: commit**

```bash
git add apps/web/src/api/analysis-categories.ts apps/web/src/components/analyses apps/web/src/views/NewAnalysisView.vue apps/web/src/views/SchedulesView.vue apps/web/src/views/__tests__
git commit -m "feat(web): pick analysis category when creating analyses and schedules"
```

---

### Tarefa 12: Web — tela de admin de categorias com modal

**Arquivos:**
- Criar: `apps/web/src/features/analysis-categories/category-form.ts` (+ `category-form.spec.ts`)
- Criar: `apps/web/src/views/AnalysisCategoriesView.vue`
- Teste: `apps/web/src/views/__tests__/AnalysisCategoriesView.test.ts`
- Alterar: `apps/web/src/router/index.ts` (~linha 80), `apps/web/src/views/AdminView.vue` (~linha 5)

- [ ] **Passo 1: testes do helper (falhando)**

```ts
// apps/web/src/features/analysis-categories/category-form.spec.ts
import { describe, expect, it } from "vitest";
import { groupFamilies, rulesFromSelection, selectionFromCategory } from "./category-form";

const families = [
  { familyCode: "PRODES_CERRADO_NB", categoryCode: "PRODES", years: [2010, 2021], datasetCount: 2 },
  { familyCode: "UNIDADES_CONSERVACAO", categoryCode: "UCS", years: [], datasetCount: 1 },
];

describe("category-form", () => {
  it("starts a new category with nothing selected and the first year as default", () => {
    expect(selectionFromCategory(families, null)).toEqual({
      PRODES_CERRADO_NB: { selected: false, minYear: 2010 },
      UNIDADES_CONSERVACAO: { selected: false, minYear: null },
    });
  });

  it("loads the rules of an existing category", () => {
    const selection = selectionFromCategory(families, {
      rules: [{ familyCode: "PRODES_CERRADO_NB", minYear: 2021 }],
    });
    expect(selection.PRODES_CERRADO_NB).toEqual({ selected: true, minYear: 2021 });
  });

  it("builds rules only for selected families, with a year only for annual ones", () => {
    const rules = rulesFromSelection(families, {
      PRODES_CERRADO_NB: { selected: true, minYear: 2021 },
      UNIDADES_CONSERVACAO: { selected: true, minYear: 2010 },
    });
    expect(rules).toEqual([
      { familyCode: "PRODES_CERRADO_NB", minYear: 2021 },
      { familyCode: "UNIDADES_CONSERVACAO", minYear: null },
    ]);
  });

  it("groups families by dataset category", () => {
    expect(groupFamilies(families).map((g) => g.categoryCode)).toEqual(["PRODES", "UCS"]);
  });
});
```

Rodar: `cd apps/web && npx vitest run src/features/analysis-categories/category-form.spec.ts`
Esperado: FAIL (módulo inexistente).

- [ ] **Passo 2: helper**

```ts
// apps/web/src/features/analysis-categories/category-form.ts
import type { AnalysisCategoryRule, DatasetFamily } from "@/api/analysis-categories";

export type FamilySelection = Record<string, { selected: boolean; minYear: number | null }>;

export function selectionFromCategory(
  families: DatasetFamily[],
  category: { rules: AnalysisCategoryRule[] } | null,
): FamilySelection {
  const rules = new Map((category?.rules ?? []).map((rule) => [rule.familyCode, rule]));
  const selection: FamilySelection = {};
  for (const family of families) {
    const rule = rules.get(family.familyCode);
    selection[family.familyCode] = {
      selected: Boolean(rule),
      minYear: rule?.minYear ?? family.years[0] ?? null,
    };
  }
  return selection;
}

export function rulesFromSelection(
  families: DatasetFamily[],
  selection: FamilySelection,
): AnalysisCategoryRule[] {
  return families
    .filter((family) => selection[family.familyCode]?.selected)
    .map((family) => ({
      familyCode: family.familyCode,
      minYear: family.years.length ? (selection[family.familyCode]?.minYear ?? null) : null,
    }));
}

export function groupFamilies(
  families: DatasetFamily[],
): Array<{ categoryCode: string; families: DatasetFamily[] }> {
  const groups = new Map<string, DatasetFamily[]>();
  for (const family of families) {
    groups.set(family.categoryCode, [...(groups.get(family.categoryCode) ?? []), family]);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([categoryCode, items]) => ({ categoryCode, families: items }));
}
```

Rodar o teste. Esperado: PASS.

- [ ] **Passo 3: teste da view (falhando)**

```ts
// apps/web/src/views/__tests__/AnalysisCategoriesView.test.ts
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AnalysisCategoriesView from "@/views/AnalysisCategoriesView.vue";
import {
  createAnalysisCategory,
  listAdminAnalysisCategories,
  listDatasetFamilies,
} from "@/api/analysis-categories";

vi.mock("@/api/analysis-categories", () => ({
  listAdminAnalysisCategories: vi.fn(),
  listDatasetFamilies: vi.fn(),
  createAnalysisCategory: vi.fn(),
  updateAnalysisCategory: vi.fn(),
}));

vi.mock("@/components/ui", () => ({
  Button: {
    props: ["disabled"],
    emits: ["click"],
    template: `<button :disabled="disabled" @click="$emit('click')"><slot /></button>`,
  },
  Dialog: { props: ["open"], emits: ["close"], template: `<div v-if="open"><slot /></div>` },
  Input: {
    props: ["modelValue", "disabled"],
    emits: ["update:modelValue"],
    template: `<input :value="modelValue" :disabled="disabled" @input="$emit('update:modelValue', $event.target.value)" />`,
  },
  Select: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)"><slot /></select>`,
  },
  useToast: () => ({ push: vi.fn() }),
}));

describe("AnalysisCategoriesView", () => {
  beforeEach(() => {
    (listAdminAnalysisCategories as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "c-tier1",
        code: "TIER_1",
        name: "Tier 1",
        isDefault: true,
        isSystem: true,
        isActive: true,
        includeAllFamilies: false,
        allFamiliesMinYear: null,
        rules: [],
      },
    ]);
    (listDatasetFamilies as ReturnType<typeof vi.fn>).mockResolvedValue([
      { familyCode: "PRODES_CERRADO_NB", categoryCode: "PRODES", years: [2010, 2021], datasetCount: 2 },
      { familyCode: "UNIDADES_CONSERVACAO", categoryCode: "UCS", years: [], datasetCount: 1 },
    ]);
    (createAnalysisCategory as ReturnType<typeof vi.fn>).mockResolvedValue({});
  });

  it("lists categories with their badges", async () => {
    const wrapper = mount(AnalysisCategoriesView);
    await flushPromises();
    expect(wrapper.text()).toContain("Tier 1");
    expect(wrapper.text()).toContain("Padrão");
  });

  it("creates a category from the modal", async () => {
    const wrapper = mount(AnalysisCategoriesView);
    await flushPromises();

    await wrapper.get('[data-testid="new-category"]').trigger("click");
    await wrapper.get('[data-testid="category-name"]').setValue("Só UCs");
    await wrapper.get('[data-testid="family-UNIDADES_CONSERVACAO"]').setValue(true);
    await wrapper.get('[data-testid="save-category"]').trigger("click");
    await flushPromises();

    expect(createAnalysisCategory).toHaveBeenCalledWith({
      name: "Só UCs",
      includeAllFamilies: false,
      allFamiliesMinYear: null,
      rules: [{ familyCode: "UNIDADES_CONSERVACAO", minYear: null }],
    });
  });
});
```

Rodar: `cd apps/web && npx vitest run src/views/__tests__/AnalysisCategoriesView.test.ts`
Esperado: FAIL (view inexistente).

- [ ] **Passo 4: view**

```vue
<!-- apps/web/src/views/AnalysisCategoriesView.vue -->
<template>
  <div class="flex h-full min-h-0 flex-col gap-4 overflow-auto p-4 md:p-6">
    <div class="flex items-center justify-between gap-2">
      <div>
        <h1 class="text-lg font-semibold">Categorias de análise</h1>
        <p class="text-sm text-muted-foreground">
          Cada categoria define quais datasets uma análise consulta. Mudanças valem só para análises novas.
        </p>
      </div>
      <UiButton data-testid="new-category" @click="openModal(null)">Nova categoria</UiButton>
    </div>

    <div v-if="loading" class="text-sm text-muted-foreground">Carregando...</div>
    <div v-else class="grid gap-2">
      <div
        v-for="category in categories"
        :key="category.id"
        class="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3"
      >
        <div class="grid gap-1">
          <div class="flex flex-wrap items-center gap-2 font-medium">
            {{ category.name }}
            <span v-if="category.isDefault" class="rounded-full bg-emerald-100 px-2 text-xs text-emerald-800">Padrão</span>
            <span v-if="category.isSystem" class="rounded-full bg-muted px-2 text-xs">Sistema</span>
            <span v-if="!category.isActive" class="rounded-full bg-red-100 px-2 text-xs text-red-800">Inativa</span>
          </div>
          <div class="text-xs text-muted-foreground">{{ summary(category) }}</div>
        </div>
        <UiButton variant="outline" size="sm" @click="openModal(category)">Editar</UiButton>
      </div>
    </div>

    <UiDialog :open="modalOpen" max-width-class="max-w-2xl" @close="modalOpen = false">
      <div class="grid max-h-[80vh] gap-4 overflow-auto p-5">
        <h2 class="text-base font-semibold">{{ editing ? "Editar categoria" : "Nova categoria" }}</h2>

        <label class="grid gap-1 text-sm">
          Nome
          <UiInput v-model="name" data-testid="category-name" :disabled="editing?.isSystem" />
        </label>

        <label v-if="editing && !editing.isSystem" class="flex items-center gap-2 text-sm">
          <input v-model="isActive" type="checkbox" />
          Ativa
        </label>

        <div class="grid gap-2 rounded-xl border border-border p-3">
          <label class="flex items-center gap-2 text-sm">
            <input v-model="includeAllFamilies" type="checkbox" data-testid="include-all" />
            Incluir todas as famílias, inclusive as que forem criadas no futuro
          </label>
          <label v-if="includeAllFamilies" class="flex items-center gap-2 text-sm">
            Bases anuais a partir de
            <UiSelect v-model="allFamiliesMinYearText" class="w-32">
              <option value="">todos os anos</option>
              <option v-for="year in allYears" :key="year" :value="String(year)">{{ year }}</option>
            </UiSelect>
          </label>
        </div>

        <div class="grid gap-3">
          <div class="text-sm font-medium">
            {{ includeAllFamilies ? "Exceções por família (opcional)" : "Famílias incluídas" }}
          </div>
          <div v-for="group in groups" :key="group.categoryCode" class="grid gap-1">
            <div class="text-xs font-semibold uppercase text-muted-foreground">{{ group.categoryCode }}</div>
            <div
              v-for="family in group.families"
              :key="family.familyCode"
              class="flex flex-wrap items-center gap-2 text-sm"
            >
              <label class="flex items-center gap-2">
                <input
                  v-model="selection[family.familyCode].selected"
                  type="checkbox"
                  :data-testid="`family-${family.familyCode}`"
                />
                {{ family.familyCode }}
              </label>
              <template v-if="family.years.length && selection[family.familyCode].selected">
                <span class="text-xs text-muted-foreground">a partir de</span>
                <UiSelect
                  :model-value="String(selection[family.familyCode].minYear ?? '')"
                  class="w-28"
                  @update:model-value="selection[family.familyCode].minYear = $event ? Number($event) : null"
                >
                  <option v-for="year in family.years" :key="year" :value="String(year)">{{ year }}</option>
                </UiSelect>
              </template>
            </div>
          </div>
        </div>

        <div v-if="formError" class="text-xs text-red-500">{{ formError }}</div>
        <div class="flex justify-end gap-2">
          <UiButton variant="outline" @click="modalOpen = false">Cancelar</UiButton>
          <UiButton data-testid="save-category" :disabled="saving" @click="save">Salvar</UiButton>
        </div>
      </div>
    </UiDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { Button as UiButton, Dialog as UiDialog, Input as UiInput, Select as UiSelect, useToast } from "@/components/ui";
import {
  createAnalysisCategory,
  listAdminAnalysisCategories,
  listDatasetFamilies,
  updateAnalysisCategory,
  type AnalysisCategory,
  type DatasetFamily,
} from "@/api/analysis-categories";
import {
  groupFamilies,
  rulesFromSelection,
  selectionFromCategory,
  type FamilySelection,
} from "@/features/analysis-categories/category-form";

const toast = useToast();
const categories = ref<AnalysisCategory[]>([]);
const families = ref<DatasetFamily[]>([]);
const loading = ref(true);

const modalOpen = ref(false);
const editing = ref<AnalysisCategory | null>(null);
const name = ref("");
const isActive = ref(true);
const includeAllFamilies = ref(false);
const allFamiliesMinYearText = ref("");
const selection = ref<FamilySelection>({});
const formError = ref("");
const saving = ref(false);

const groups = computed(() => groupFamilies(families.value));
const allYears = computed(() =>
  Array.from(new Set(families.value.flatMap((family) => family.years))).sort((a, b) => a - b),
);

function summary(category: AnalysisCategory) {
  if (category.includeAllFamilies) {
    return category.allFamiliesMinYear
      ? `Todas as famílias, bases anuais desde ${category.allFamiliesMinYear}`
      : "Todas as famílias";
  }
  return `${category.rules.length} família(s)`;
}

async function load() {
  loading.value = true;
  try {
    [categories.value, families.value] = await Promise.all([
      listAdminAnalysisCategories(),
      listDatasetFamilies(),
    ]);
  } finally {
    loading.value = false;
  }
}

function openModal(category: AnalysisCategory | null) {
  editing.value = category;
  name.value = category?.name ?? "";
  isActive.value = category?.isActive ?? true;
  includeAllFamilies.value = category?.includeAllFamilies ?? false;
  allFamiliesMinYearText.value = category?.allFamiliesMinYear ? String(category.allFamiliesMinYear) : "";
  selection.value = selectionFromCategory(families.value, category);
  formError.value = "";
  modalOpen.value = true;
}

async function save() {
  const trimmed = name.value.trim();
  const rules = rulesFromSelection(families.value, selection.value);
  if (trimmed.length < 2) {
    formError.value = "Informe um nome com ao menos 2 caracteres.";
    return;
  }
  if (!includeAllFamilies.value && rules.length === 0) {
    formError.value = "Selecione ao menos uma família.";
    return;
  }
  const payload = {
    includeAllFamilies: includeAllFamilies.value,
    allFamiliesMinYear: includeAllFamilies.value && allFamiliesMinYearText.value
      ? Number(allFamiliesMinYearText.value)
      : null,
    rules,
  };
  saving.value = true;
  formError.value = "";
  try {
    if (editing.value) {
      await updateAnalysisCategory(editing.value.id, {
        ...payload,
        ...(editing.value.isSystem ? {} : { name: trimmed, isActive: isActive.value }),
      });
    } else {
      await createAnalysisCategory({ name: trimmed, ...payload });
    }
    modalOpen.value = false;
    toast.push({ kind: "success", title: "Categoria salva" });
    await load();
  } catch (err: any) {
    formError.value =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao salvar a categoria.";
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>
```

Rodar: `cd apps/web && npx vitest run src/views/__tests__/AnalysisCategoriesView.test.ts`
Esperado: PASS.

- [ ] **Passo 5: rota e link**

Em `router/index.ts`, logo depois da rota `admin`:

```ts
        {
          path: "admin/analysis-categories",
          component: () => import("../views/AnalysisCategoriesView.vue"),
          meta: { title: "Categorias de análise", platformOnly: true },
        },
```

Em `AdminView.vue`, dentro da primeira `<section>`, antes do `<div class="flex items-center gap-2 border-b ...">` que tem o input "Nova organização":

```vue
        <a
          href="/admin/analysis-categories"
          class="border-b border-border px-4 py-2 text-sm font-medium text-primary hover:underline"
        >
          Categorias de análise
        </a>
```

(Link simples em vez de `RouterLink` para não quebrar o teste de `AdminView`, que não monta o router.)

Rodar: `cd apps/web && npx vitest run src/views/__tests__/AdminView.test.ts`
Esperado: PASS.

- [ ] **Passo 6: commit**

```bash
git add apps/web/src/features/analysis-categories apps/web/src/views/AnalysisCategoriesView.vue apps/web/src/views/__tests__/AnalysisCategoriesView.test.ts apps/web/src/router/index.ts apps/web/src/views/AdminView.vue
git commit -m "feat(web): add admin page to manage analysis categories"
```

---

### Tarefa 13: Web — nome da categoria no detalhe

**Arquivos:**
- Alterar: `apps/web/src/views/AnalysisDetailView.vue` (~linha 105 e tipo ~512)
- Teste: `apps/web/src/views/__tests__/AnalysisDetailView.test.ts`

- [ ] **Passo 1: teste (falhando)**

Abrir `AnalysisDetailView.test.ts`, localizar um teste que monta o detalhe de uma análise concluída e verifica o texto renderizado (procure `toContain("Data` ou o mock do GET `/v1/analyses/`). Duplicar esse teste com o nome `"shows the analysis category"`, acrescentando `profileName: "Completa"` ao payload mockado da análise, e trocar a asserção por:

```ts
    expect(wrapper.text()).toContain("Categoria:");
    expect(wrapper.text()).toContain("Completa");
```

Rodar: `cd apps/web && npx vitest run src/views/__tests__/AnalysisDetailView.test.ts`
Esperado: o teste novo FAIL.

- [ ] **Passo 2: implementar**

No tipo do detalhe (~linha 512, o que tem `analysisDate: string; status: string; intersectionCount?...`), adicionar `profileName?: string | null;`.

No template, logo depois de
`<div><span class="font-semibold">Data:</span> {{ formatDate(analysis?.analysisDate) }}</div>`:

```vue
          <div v-if="analysis?.profileName">
            <span class="font-semibold">Categoria:</span> {{ analysis.profileName }}
          </div>
```

Rodar o teste. Esperado: PASS.

- [ ] **Passo 3: commit**

```bash
git add apps/web/src/views/AnalysisDetailView.vue apps/web/src/views/__tests__/AnalysisDetailView.test.ts
git commit -m "feat(web): show analysis category in the detail page"
```

---

### Tarefa 14: Gates finais

- [ ] **Passo 1: API**

Rodar: `cd apps/api && npx jest && npm run build && npm run lint:check`
Esperado: tudo verde. Corrigir o que falhar antes de seguir.

- [ ] **Passo 2: web**

Rodar: `cd apps/web && npx vitest run && npx vue-tsc -b`
Esperado: tudo verde.

- [ ] **Passo 3: busca de chamadas esquecidas**

Rodar: `grep -rn "analysis.create(" apps/api/src --include=*.ts | grep -v spec`
Esperado: só as 4 criações tratadas na Tarefa 4 (todas dentro de `$transaction`, como `tx.analysis.create`).

---

### Tarefa 15: Implantação (cada passo com confirmação do usuário)

A ordem é obrigatória: a migration precisa rodar **antes** da ingestão do PRODES 2008–2019, senão o seed da Tier 1 aborta (guarda na migration).

**Atenção:** `analysis_dataset_filter_apply.sql` precisa ser aplicado em cada banco **antes** de o deploy da API chegar nele (a API nova depende das funções SQL filtradas). Staging e produção seguem a mesma regra.

- [ ] **1. Staging:** funções SQL (Tarefa 5, passo 5) → `prisma migrate deploy` + validação (Tarefa 2, passo 6) → deploy API/web no staging → criar uma análise CAR (Tier 1), uma raio e uma geometria; conferir em `app.analysis_dataset` que cada uma tem lista e que o detalhe mostra "Categoria: Tier 1". Criar uma análise "Completa" e conferir que a lista inclui famílias novas.
- [ ] **2. Produção — funções SQL:** `psql <prod> -v ON_ERROR_STOP=1 -f apps/Versionamento/sql/analysis_dataset_filter_apply.sql` (compatível com a API atual) e consultas 1 e 4 da validação.
- [ ] **3. Produção — deploy API + web** (a migration roda no deploy, como as anteriores; confirmar no pipeline). Rodar `analysis_profiles_validation.sql` em produção.
- [ ] **3b. Reparo da janela de deploy (staging e produção, logo após o deploy da API):** o CD roda `prisma migrate deploy` antes da troca do container; enquanto a revisão antiga ainda atende, ela pode criar análises STANDARD com `profile_id` NULL e sem linhas em `analysis_dataset`. Rodar `psql <banco> -v ON_ERROR_STOP=1 -f apps/Versionamento/sql/analysis_profiles_repair_deploy_window.sql` (idempotente, transação única) e conferir que `standard_analyses_without_dataset_rows` retorna 0.
- [ ] **4. Produção — smoke test:** uma análise pela automação (sem categoria) deve sair com `profile_name = 'Tier 1'`; comparar a contagem de interseções com uma análise anterior do mesmo CAR.
- [ ] **5. PRODES 2008–2019:** ingerir os arquivos baixados em `~/landwatch-prodes-2008/PRODES/<bioma>/` com `bulk_ingest.py --category PRODES --snapshot-date 2026-01-01` (mesma data-base dos PRODES atuais, para análises retroativas de 2026 da Completa enxergarem esses anos). Depois, conferir que a Tier 1 continua igual (nenhuma regra mudou; análise nova Tier 1 não lista PRODES não-Amazônia < 2020) e que uma análise Completa lista 2008+.
- [ ] **6.** Em `apps/Versionamento/jobs/steps/download_prodes.py`, mudar `MIN_YEAR_BY_WS` para 2008 em todos os biomas (commit separado), para que os próximos downloads mantenham o histórico.
- [ ] **7.** Etapa seguinte (fora deste plano): compactação do PRODES em UI/PDF (legenda do PDF limitada a 12 itens).

---

## Autorrevisão (feita)

- **Cobertura da spec:** §3 regras → T1; §4 modelo + trigger → T2; §5.1 criação (CAR, raio, geometria, GTA, automação, DETER, 400) → T3/T4; §5.2 funções + runner + falha sem lista → T5/T6; §5.3 detalhe, doc matches, PDF, cache → T7 (`profileName` sai no detalhe e na página pública pelo `...rest`); §5.4 → T8/T9 (regra de alertas refinada e spec atualizada); §6 API → T10 (acrescentado `GET /v1/admin/analysis-categories`, necessário para listar inativas); §7 UI → T11–T13; §8 implantação → T15.
- **Desvios da spec, conscientes:** (a) `created_by_user_id` não foi criado (ninguém lê; YAGNI). (b) O nome da categoria não entra na **lista** de análises, só no detalhe e PDF. (c) Desativar uma categoria usada por agendamento ativo é bloqueado (409), para agendamentos não falharem em silêncio. (d) Trigger também bloqueia INSERT em análise que não está `pending`.
- **Consistência de nomes:** `AnalysisCategoryResolver.resolve(db, id?)`, `persistSnapshot(db, analysisId, resolved)`, `fetchCatalog(db)`, `landwatchSchema()`, `ResolvedCategory {profileId, profileName, datasets}`, `assertCategoryUsable(id)`, `createScheduled({... profileId})`, builders com `datasetIds: string[] | null = null` — usados igual em todas as tarefas.
