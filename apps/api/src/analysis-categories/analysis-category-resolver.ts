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
    if (!datasets.length) {
      throw new BadRequestException({
        code: 'ANALYSIS_CATEGORY_EMPTY',
        message: 'A categoria não resolve nenhum dataset disponível.',
      });
    }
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
            AND v.status IN ('COMPLETED', 'SKIPPED_NO_CHANGES')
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
