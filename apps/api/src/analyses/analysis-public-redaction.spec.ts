import {
  fetchPublicRedaction,
  hasPublicRedaction,
  hiddenResultsFilterSql,
} from './analysis-public-redaction';

function makePrisma(overrides?: {
  analysis?: Record<string, unknown> | null;
  hidingCount?: number;
  rows?: unknown[];
}) {
  return {
    analysis: {
      findUnique: jest.fn().mockResolvedValue(
        overrides?.analysis === undefined
          ? {
              publicRedactionEnabled: true,
              analysisDate: new Date('2026-11-20'),
              analysisDocs: ['529.982.247-25'],
            }
          : overrides.analysis,
      ),
    },
    analysisAttachmentEffective: {
      count: jest.fn().mockResolvedValue(overrides?.hidingCount ?? 1),
    },
    $queryRaw: jest.fn().mockResolvedValue(overrides?.rows ?? []),
  };
}

describe('analysis public redaction', () => {
  it('never redacts analyses created before the rollout', async () => {
    const prisma = makePrisma({ analysis: { publicRedactionEnabled: false } });

    await expect(hasPublicRedaction(prisma as any, 'a1')).resolves.toBe(false);
    await expect(
      fetchPublicRedaction(prisma as any, 'landwatch', 'a1'),
    ).resolves.toBeNull();
    expect(prisma.analysisAttachmentEffective.count).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('skips the feature query when no hiding attachment was captured', async () => {
    const prisma = makePrisma({ hidingCount: 0 });

    await expect(
      fetchPublicRedaction(prisma as any, 'landwatch', 'a1'),
    ).resolves.toBeNull();
    expect(prisma.analysisAttachmentEffective.count).toHaveBeenCalledWith({
      where: {
        analysisId: 'a1',
        capturedHidesInPublic: true,
        capturedTargetStatus: 'APPROVED',
      },
    });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('splits hidden result rows and CPF/CNPJ-only features', async () => {
    const prisma = makePrisma({
      rows: [
        {
          kind: 'result',
          result_id: 'r1',
          dataset_code: 'EMBARGOS',
          feature_id: '10',
        },
        {
          kind: 'doc',
          result_id: null,
          dataset_code: 'EMBARGOS',
          feature_id: '11',
        },
      ],
    });

    const redaction = await fetchPublicRedaction(
      prisma as any,
      'landwatch',
      'a1',
    );

    expect(redaction?.resultIds).toEqual(new Set(['r1']));
    expect(redaction?.docFeatureKeys).toEqual(new Set(['EMBARGOS:11']));
  });

  it('returns null when the captured laudo matches no feature', async () => {
    const prisma = makePrisma({ rows: [] });

    await expect(
      fetchPublicRedaction(prisma as any, 'landwatch', 'a1'),
    ).resolves.toBeNull();
  });

  it('builds an exclusion filter only when rows are hidden', () => {
    expect(hiddenResultsFilterSql(null).sql).toBe('');
    const filter = hiddenResultsFilterSql({
      resultIds: new Set(['r1']),
      docFeatureKeys: new Set(),
    });
    expect(filter.sql).toContain('NOT (r.id = ANY(');
    expect(filter.values).toEqual([['r1']]);
  });
});
