// apps/api/src/analysis-categories/analysis-category-resolver.spec.ts
import { BadRequestException } from '@nestjs/common';
import { AnalysisCategoryResolver } from './analysis-category-resolver';

function makeDb() {
  return {
    analysisProfile: { findFirst: jest.fn() },
    analysisDataset: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    $queryRaw: jest.fn().mockResolvedValue([
      {
        dataset_id: '1',
        dataset_code: 'CAR_MT',
        category_code: 'SICAR',
        has_completed_version: true,
      },
      {
        dataset_id: '2',
        dataset_code: 'PRODES_CERRADO_NB_2010',
        category_code: 'PRODES',
        has_completed_version: true,
      },
      {
        dataset_id: '3',
        dataset_code: 'PRODES_CERRADO_NB_2021',
        category_code: 'PRODES',
        has_completed_version: true,
      },
    ]),
  };
}

const TIER1 = {
  id: 'profile-tier1',
  name: 'Tier 1',
  includeAllFamilies: false,
  allFamiliesMinYear: null,
  rules: [
    {
      profileId: 'profile-tier1',
      familyCode: 'PRODES_CERRADO_NB',
      minYear: 2020,
    },
  ],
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

  it('filters out datasets without a completed version', async () => {
    const db = makeDb();
    db.analysisProfile.findFirst.mockResolvedValue(TIER1);
    db.$queryRaw.mockResolvedValue([
      {
        dataset_id: '1',
        dataset_code: 'CAR_MT',
        category_code: 'SICAR',
        has_completed_version: true,
      },
      {
        dataset_id: '3',
        dataset_code: 'PRODES_CERRADO_NB_2021',
        category_code: 'PRODES',
        has_completed_version: false,
      },
    ]);

    const resolved = await new AnalysisCategoryResolver().resolve(db as any);

    expect(resolved.datasets.map((row) => row.datasetCode)).toEqual(['CAR_MT']);
  });

  it('rejects a category that resolves no datasets', async () => {
    const db = makeDb();
    db.analysisProfile.findFirst.mockResolvedValue(TIER1);
    db.$queryRaw.mockResolvedValue([]);

    await expect(
      new AnalysisCategoryResolver().resolve(db as any),
    ).rejects.toMatchObject({ response: { code: 'ANALYSIS_CATEGORY_EMPTY' } });
  });

  it('does not write when the dataset list is empty', async () => {
    const db = makeDb();

    await new AnalysisCategoryResolver().persistSnapshot(
      db as any,
      'analysis-1',
      {
        profileId: 'p',
        profileName: 'Tier 1',
        datasets: [],
      },
    );

    expect(db.analysisDataset.createMany).not.toHaveBeenCalled();
  });

  it('persists the frozen dataset list', async () => {
    const db = makeDb();

    await new AnalysisCategoryResolver().persistSnapshot(
      db as any,
      'analysis-1',
      {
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
      },
    );

    expect(db.analysisDataset.createMany).toHaveBeenCalledWith({
      data: [
        {
          analysisId: 'analysis-1',
          datasetId: 1n,
          datasetCode: 'CAR_MT',
          categoryCode: 'SICAR',
        },
      ],
    });
  });
});
