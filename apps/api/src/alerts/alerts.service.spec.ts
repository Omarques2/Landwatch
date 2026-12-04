import { AnalysisKind } from '@prisma/client';
import { AlertsService } from './alerts.service';

describe('AlertsService', () => {
  function makePrismaMock() {
    return {
      analysis: {
        findFirst: jest.fn(),
      },
      analysisResult: {
        findMany: jest.fn(),
      },
      analysisAlert: {
        create: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
      },
      analysisDataset: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
    } as any;
  }

  function prodesRow(datasetCode: string, featureId: bigint) {
    return { datasetCode, featureId, categoryCode: 'PRODES', isSicar: false };
  }

  it('ignores datasets that existed but were outside the previous category', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findFirst.mockResolvedValue({
      id: 'analysis-prev',
      createdAt: new Date('2026-12-01T00:00:00Z'),
    });
    prisma.analysisResult.findMany
      .mockResolvedValueOnce([
        prodesRow('PRODES_2024', 10n),
        prodesRow('PRODES_2010', 20n),
      ])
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
    const sqlText = prisma.$queryRaw.mock.calls[0][0].strings.join(' ');
    expect(sqlText).toContain('SKIPPED_NO_CHANGES');
    expect(sqlText).toContain('least(');
    expect(prisma.analysisAlert.create).not.toHaveBeenCalled();
  });

  it('still alerts on datasets loaded after the previous analysis', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findFirst.mockResolvedValue({
      id: 'analysis-prev',
      createdAt: new Date('2026-12-01T00:00:00Z'),
    });
    prisma.analysisResult.findMany
      .mockResolvedValueOnce([
        prodesRow('PRODES_2024', 10n),
        prodesRow('PRODES_2026', 30n),
      ])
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

  it('creates alert when current analysis has new intersections vs previous run', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findFirst.mockResolvedValue({ id: 'analysis-prev' });
    prisma.analysisResult.findMany
      .mockResolvedValueOnce([
        {
          datasetCode: 'PRODES_2024',
          featureId: 10n,
          categoryCode: 'PRODES',
          isSicar: false,
        },
        {
          datasetCode: 'PRODES_2024',
          featureId: 11n,
          categoryCode: 'PRODES',
          isSicar: false,
        },
      ])
      .mockResolvedValueOnce([
        {
          datasetCode: 'PRODES_2024',
          featureId: 10n,
          categoryCode: 'PRODES',
          isSicar: false,
        },
      ]);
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
          analysisId: 'analysis-current',
          analysisKind: AnalysisKind.STANDARD,
          newIntersectionCount: 1,
          alertType: 'NEW_INTERSECTION',
          payload: expect.objectContaining({
            previousAnalysisId: 'analysis-prev',
            currentAnalysisId: 'analysis-current',
          }),
        }),
      }),
    );
  });

  it('does not create alert when there is no previous analysis', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findFirst.mockResolvedValue(null);

    const service = new AlertsService(prisma);
    const result = await service.createAlertForNovelIntersections({
      analysisId: 'analysis-current',
      farmId: 'farm-1',
      scheduleId: 'schedule-1',
      analysisKind: AnalysisKind.DETER,
    });

    expect(result).toBeNull();
    expect(prisma.analysisAlert.create).not.toHaveBeenCalled();
  });
});
