// apps/api/src/analysis-categories/analysis-categories.service.spec.ts
import { Prisma } from '@prisma/client';
import { AnalysisCategoriesService } from './analysis-categories.service';

const FAMILY_CATALOG = [
  {
    datasetId: '1',
    datasetCode: 'PRODES_CERRADO_NB_2010',
    categoryCode: 'PRODES',
    hasCompletedVersion: true,
  },
  {
    datasetId: '2',
    datasetCode: 'UNIDADES_CONSERVACAO',
    categoryCode: 'UCS',
    hasCompletedVersion: true,
  },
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
  const resolver = {
    fetchCatalog: jest.fn().mockResolvedValue(FAMILY_CATALOG),
  };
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
  rules: [
    { profileId: 'cat-1', familyCode: 'UNIDADES_CONSERVACAO', minYear: null },
  ],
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
    expect(result.rules).toEqual([
      { familyCode: 'UNIDADES_CONSERVACAO', minYear: null },
    ]);
  });

  it('rejects unknown families', async () => {
    await expect(
      makeService(makePrisma()).create({
        name: 'X categoria',
        includeAllFamilies: false,
        rules: [{ familyCode: 'NAO_EXISTE', minYear: null }],
      }),
    ).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_FAMILY_INVALID' },
    });
  });

  it('rejects a year on a non-annual family', async () => {
    await expect(
      makeService(makePrisma()).create({
        name: 'X categoria',
        includeAllFamilies: false,
        rules: [{ familyCode: 'UNIDADES_CONSERVACAO', minYear: 2010 }],
      }),
    ).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_FAMILY_INVALID' },
    });
  });

  it('rejects an empty category', async () => {
    await expect(
      makeService(makePrisma()).create({
        name: 'Vazia',
        includeAllFamilies: false,
        rules: [],
      }),
    ).rejects.toMatchObject({ response: { code: 'ANALYSIS_CATEGORY_EMPTY' } });
  });

  it('maps duplicate names to 409', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'x',
      }),
    );
    await expect(
      makeService(prisma).create({
        name: 'Tier 1',
        includeAllFamilies: false,
        rules: [{ familyCode: 'UNIDADES_CONSERVACAO', minYear: null }],
      }),
    ).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_NAME_TAKEN' },
    });
  });

  it('does not rename or deactivate system categories', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.findUnique.mockResolvedValue(
      profileRow({ isSystem: true, name: 'Tier 1' }),
    );
    const service = makeService(prisma);

    await expect(
      service.update('cat-1', { name: 'Outro' }),
    ).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_SYSTEM_LOCKED' },
    });
    await expect(
      service.update('cat-1', { isActive: false }),
    ).rejects.toMatchObject({
      response: { code: 'ANALYSIS_CATEGORY_SYSTEM_LOCKED' },
    });
  });

  it('does not deactivate a category used by active schedules', async () => {
    const prisma = makePrisma();
    prisma.analysisProfile.findUnique.mockResolvedValue(profileRow());
    prisma.analysisSchedule.count.mockResolvedValue(2);

    await expect(
      makeService(prisma).update('cat-1', { isActive: false }),
    ).rejects.toMatchObject({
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
          rules: {
            create: [{ familyCode: 'PRODES_CERRADO_NB', minYear: 2010 }],
          },
        }),
      }),
    );
  });
});
