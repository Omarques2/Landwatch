import { Logger } from '@nestjs/common';
import { AnalysisKind, Prisma } from '@prisma/client';
import { AnalysisRunnerService } from './analysis-runner.service';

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

function makePrismaMock() {
  const analysis = {
    updateMany: jest.fn(),
    update: jest.fn(),
    findUnique: jest.fn(),
  };
  const analysisResult = {
    deleteMany: jest.fn(),
    createMany: jest.fn(),
  };
  const analysisAttachmentEffective = {
    deleteMany: jest.fn(),
    createMany: jest.fn(),
  };
  const analysisDataset = {
    findMany: jest.fn().mockResolvedValue(DEFAULT_SNAPSHOT),
  };
  return {
    analysis,
    analysisDataset,
    analysisResult,
    analysisAttachmentEffective,
    $queryRaw: jest.fn(),
    $transaction: jest.fn(async (fn: any) =>
      fn({
        analysis,
        analysisResult,
        analysisAttachmentEffective,
        $queryRaw: jest.fn().mockResolvedValue([]),
      }),
    ),
  };
}

describe('AnalysisRunnerService', () => {
  const now = new Date('2026-02-01T00:00:00Z');

  afterEach(() => {
    delete process.env.ANALYSIS_STANDARD_CURRENT_USE_FAST_INTERSECTIONS;
    delete process.env.ANALYSIS_STANDARD_ASOF_USE_LEGACY_AREA;
    jest.restoreAllMocks();
  });

  function extractSqlText(query: any): string {
    if (!query) return '';
    if (typeof query.sql === 'string') return query.sql;
    if (Array.isArray(query.strings)) {
      return query.strings.join(' ');
    }
    return '';
  }

  function makeDeps() {
    return {
      landwatchStatus: {
        assertNotRefreshing: jest.fn().mockResolvedValue(undefined),
      },
      attachments: {
        captureEffectiveSnapshotForAnalysisTx: jest.fn().mockResolvedValue(0),
        findApprovedJustifiedIntersectionKeys: jest
          .fn()
          .mockResolvedValue(new Set()),
      },
      postprocess: {
        enqueueAnalysisCompletionJobs: jest.fn().mockResolvedValue(undefined),
      },
    };
  }

  it('marks analysis failed when no intersections are found', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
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

    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({ status: 'failed' }),
      }),
    );
  });

  it('stores results and flags intersections when they exist', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        geometry_type: 'ST_Polygon',
        sicar_area_m2: '100',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_AMZ_2024',
        snapshot_date: '2026-01-31',
        feature_id: 2n,
        geom_id: 202n,
        geometry_type: 'ST_MultiPolygon',
        sicar_area_m2: '100',
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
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

    expect(prisma.analysisResult.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            categoryCode: 'SICAR',
            isSicar: true,
            geomId: 101n,
          }),
          expect.objectContaining({
            categoryCode: 'PRODES',
            isSicar: false,
            geomId: 202n,
          }),
        ]),
      }),
    );
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'completed',
          attachmentsSnapshotCapturedAt: now,
          hasIntersections: true,
          intersectionCount: 1,
          overlapSummary: Prisma.DbNull,
        }),
      }),
    );
    expect(
      deps.attachments.captureEffectiveSnapshotForAnalysisTx,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisResult: prisma.analysisResult,
        analysisAttachmentEffective: prisma.analysisAttachmentEffective,
      }),
      expect.objectContaining({
        analysisId: 'analysis-1',
        analysisDate: '2026-01-31',
        cutoffAt: now,
        capturedAt: now,
      }),
    );
  });

  it('skips processing when another worker already claimed the analysis', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 0 });
    const deps = makeDeps();

    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-1');

    expect(prisma.analysis.findUnique).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('defers processing when MV refresh is in progress for current date', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-02-01'),
      status: 'pending',
      analysisDocs: [],
    });
    const deps = makeDeps();
    deps.landwatchStatus.assertNotRefreshing.mockRejectedValue(
      new Error('busy'),
    );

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
        data: expect.objectContaining({ status: 'pending' }),
      }),
    );
  });

  it('swallows queue failures triggered from enqueue', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );
    const loggerSpy = jest
      .spyOn((runner as any).logger, 'error')
      .mockImplementation(() => undefined);
    jest
      .spyOn(runner as any, 'processQueue')
      .mockRejectedValue(new Error('db timeout'));

    runner.enqueue('analysis-1');
    await new Promise((resolve) => setImmediate(resolve));

    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('"event":"analysis.queue.failed"'),
    );
  });

  it('swallows unexpected poll failures from the scheduler wrapper', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );
    const loggerSpy = jest
      .spyOn((runner as any).logger, 'error')
      .mockImplementation(() => undefined);
    jest
      .spyOn(runner as any, 'pollPending')
      .mockRejectedValue(new Error('unexpected'));

    await (runner as any).runPollPendingSafely('interval');
    await new Promise((resolve) => setImmediate(resolve));

    expect(loggerSpy).toHaveBeenCalledWith(
      expect.stringContaining('"event":"analysis.poll.unhandled"'),
    );
  });

  it('enqueues postprocess jobs after completion', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        sicar_area_m2: '100',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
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

    expect(deps.postprocess.enqueueAnalysisCompletionJobs).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisId: 'analysis-1',
        analysisKind: AnalysisKind.STANDARD,
      }),
    );
  });

  it('falls back to current area query when fast standard-current query fails', async () => {
    process.env.ANALYSIS_STANDARD_CURRENT_USE_FAST_INTERSECTIONS = 'true';
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-02-01'),
      analysisKind: AnalysisKind.STANDARD,
    });
    prisma.$queryRaw
      .mockRejectedValueOnce(new Error('fast path failed'))
      .mockResolvedValueOnce([
        {
          category_code: 'SICAR',
          dataset_code: 'SICAR',
          snapshot_date: null,
          feature_id: 1n,
          geom_id: 101n,
          geometry_type: 'ST_Polygon',
          sicar_area_m2: '100',
          feature_area_m2: null,
          overlap_area_m2: null,
          overlap_pct_of_sicar: null,
        },
        {
          category_code: 'PRODES',
          dataset_code: 'PRODES_AMZ_2024',
          snapshot_date: '2026-02-01',
          feature_id: 2n,
          geom_id: 202n,
          geometry_type: 'ST_Polygon',
          sicar_area_m2: '100',
          feature_area_m2: '20',
          overlap_area_m2: '5',
          overlap_pct_of_sicar: '5',
        },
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

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    const firstSql = extractSqlText(prisma.$queryRaw.mock.calls[0][0]);
    const secondSql = extractSqlText(prisma.$queryRaw.mock.calls[1][0]);
    expect(firstSql).toContain('"fn_intersections_current_simple"');
    expect(secondSql).toContain('"fn_intersections_current_area"');
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'completed',
          attachmentsSnapshotCapturedAt: now,
          hasIntersections: true,
          intersectionCount: 1,
        }),
      }),
    );
    expect(
      deps.attachments.captureEffectiveSnapshotForAnalysisTx,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisResult: prisma.analysisResult,
        analysisAttachmentEffective: prisma.analysisAttachmentEffective,
      }),
      expect.objectContaining({
        analysisId: 'analysis-1',
        analysisDate: '2026-02-01',
        cutoffAt: now,
        capturedAt: now,
      }),
    );
  });

  it('keeps intersections covered by approved justifications in persisted results', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      orgId: 'org-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        geometry_type: 'ST_Polygon',
        sicar_area_m2: '100',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_CERRADO_NB_2021',
        snapshot_date: '2026-01-31',
        feature_id: 7426006n,
        geom_id: 202n,
        geometry_type: 'ST_Polygon',
        sicar_area_m2: '100',
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
      {
        category_code: 'UCS',
        dataset_code: 'UNIDADES_CONSERVACAO',
        snapshot_date: '2026-01-31',
        feature_id: 10n,
        geom_id: 303n,
        geometry_type: 'ST_MultiPolygon',
        sicar_area_m2: '100',
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
    ]);
    const deps = makeDeps();
    deps.attachments.findApprovedJustifiedIntersectionKeys.mockResolvedValue(
      new Set(['PRODES_CERRADO_NB_2021:7426006']),
    );

    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-1');

    expect(prisma.analysisResult.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            datasetCode: 'PRODES_CERRADO_NB_2021',
            featureId: 7426006n,
          }),
        ]),
      }),
    );
    expect(prisma.analysisResult.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ datasetCode: 'SICAR' }),
          expect.objectContaining({ datasetCode: 'UNIDADES_CONSERVACAO' }),
        ]),
      }),
    );
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'completed',
          attachmentsSnapshotCapturedAt: now,
          hasIntersections: true,
          intersectionCount: 2,
        }),
      }),
    );
    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringContaining(
        'analysis.intersections.justification_lookup.failed',
      ),
    );
  });

  it('marks analysis failed without completedAt when attachment snapshot capture fails', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      orgId: 'org-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
      attachmentsSnapshotCutoffAt: now,
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        sicar_area_m2: '100',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
    ]);
    const deps = makeDeps();
    deps.attachments.captureEffectiveSnapshotForAnalysisTx.mockRejectedValue(
      new Error('snapshot failed'),
    );

    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-1');

    expect(prisma.analysis.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'failed',
          completedAt: null,
          attachmentsSnapshotCapturedAt: null,
        }),
      }),
    );
    expect(
      deps.postprocess.enqueueAnalysisCompletionJobs,
    ).not.toHaveBeenCalled();
  });

  it('logs a structured completion event', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        sicar_area_m2: '100',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_AMZ_2024',
        snapshot_date: '2026-01-31',
        feature_id: 2n,
        geom_id: 202n,
        geometry_type: 'ST_MultiPolygon',
        sicar_area_m2: '100',
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
    ]);
    const deps = makeDeps();

    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-1');

    const completion = logSpy.mock.calls
      .map((call) => call[0])
      .find(
        (msg) =>
          typeof msg === 'string' &&
          msg.includes('"event":"analysis.completed"'),
      );

    expect(completion).toBeTruthy();
    const parsed = JSON.parse(completion as string);
    expect(parsed).toMatchObject({
      event: 'analysis.completed',
      analysisId: 'analysis-1',
      intersectionCount: 1,
    });

    logSpy.mockRestore();
  });

  it('keeps DETER intersections for DETER analyses and enqueues postprocess follow-up', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.DETER,
      farmId: 'farm-1',
      scheduleId: 'schedule-1',
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        geometry_type: 'ST_Polygon',
        sicar_area_m2: '100',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_AMZ_2024',
        snapshot_date: '2026-01-31',
        feature_id: 2n,
        geom_id: 202n,
        geometry_type: 'ST_Polygon',
        sicar_area_m2: '100',
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
      {
        category_code: 'DETER',
        dataset_code: 'DETER_AMZ_2024',
        snapshot_date: '2026-01-31',
        feature_id: 3n,
        geom_id: 303n,
        geometry_type: 'ST_MultiPolygon',
        sicar_area_m2: '100',
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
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

    expect(prisma.analysisResult.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ datasetCode: 'SICAR' }),
          expect.objectContaining({ datasetCode: 'DETER_AMZ_2024' }),
        ]),
      }),
    );
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'completed',
          hasIntersections: true,
          intersectionCount: 1,
        }),
      }),
    );
    expect(deps.postprocess.enqueueAnalysisCompletionJobs).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisId: 'analysis-1',
        analysisKind: AnalysisKind.DETER,
        farmId: 'farm-1',
        scheduleId: 'schedule-1',
      }),
    );
  });

  it('filters line intersections but keeps geometry collections in STANDARD current fast', async () => {
    process.env.ANALYSIS_STANDARD_CURRENT_USE_FAST_INTERSECTIONS = 'true';
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-02-01'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        geometry_type: 'ST_MultiPolygon',
        sicar_area_m2: '100',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_MATA_ATLANTICA_NB_2020',
        snapshot_date: '2026-02-01',
        feature_id: 16136325n,
        geom_id: 202n,
        geometry_type: 'ST_LineString',
        sicar_area_m2: null,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_MATA_ATLANTICA_NB_2020',
        snapshot_date: '2026-02-01',
        feature_id: 15685424n,
        geom_id: 303n,
        geometry_type: 'ST_GeometryCollection',
        sicar_area_m2: null,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_LEGAL_AMZ_2023',
        snapshot_date: '2026-02-01',
        feature_id: 19614419n,
        geom_id: 404n,
        geometry_type: 'ST_Polygon',
        sicar_area_m2: null,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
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

    expect(prisma.analysisResult.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            categoryCode: 'SICAR',
            featureId: 1n,
          }),
          expect.objectContaining({
            categoryCode: 'PRODES',
            featureId: 15685424n,
          }),
          expect.objectContaining({
            categoryCode: 'PRODES',
            featureId: 19614419n,
          }),
        ],
      }),
    );
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'completed',
          hasIntersections: true,
          intersectionCount: 2,
        }),
      }),
    );
  });

  it('fails analysis when only non-polygonal intersection rows remain', async () => {
    process.env.ANALYSIS_STANDARD_CURRENT_USE_FAST_INTERSECTIONS = 'true';
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-02-01'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_MATA_ATLANTICA_NB_2020',
        snapshot_date: '2026-02-01',
        feature_id: 16136325n,
        geom_id: 202n,
        geometry_type: 'ST_LineString',
        sicar_area_m2: null,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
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

    expect(prisma.analysisResult.createMany).not.toHaveBeenCalled();
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'failed',
          hasIntersections: false,
          intersectionCount: 0,
        }),
      }),
    );
  });

  it('runs RADIUS analysis against current-area geom function and stores results', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: null,
      subjectType: 'RADIUS',
      radiusCenterLat: -15.5,
      radiusCenterLng: -47.8,
      radiusM: 1000,
      analysisDate: new Date('2026-02-01'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_AMZ_2024',
        snapshot_date: '2026-02-01',
        feature_id: 2n,
        geom_id: 202n,
        geometry_type: 'ST_MultiPolygon',
        sicar_area_m2: null,
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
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

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const radiusSql = extractSqlText(prisma.$queryRaw.mock.calls[0][0]);
    expect(radiusSql).toContain('"fn_intersections_current_area_geom"');
    expect(radiusSql).not.toContain('"fn_intersections_asof_area_geom"');
    expect(radiusSql).toContain('ST_Buffer');
    expect(prisma.analysisResult.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            categoryCode: 'PRODES',
            isSicar: false,
            geomId: 202n,
          }),
        ]),
      }),
    );
    expect(prisma.analysis.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'analysis-1' },
        data: expect.objectContaining({
          status: 'completed',
          hasIntersections: true,
          intersectionCount: 1,
        }),
      }),
    );
  });

  it('runs GEOMETRY analysis using the persisted subject geometry', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-geometry-1',
      carKey: null,
      subjectType: 'GEOMETRY',
      analysisDate: new Date('2026-02-01'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'pending',
      analysisDocs: [],
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_AMZ_2024',
        snapshot_date: '2026-02-01',
        feature_id: 3n,
        geom_id: 303n,
        geometry_type: 'ST_MultiPolygon',
        sicar_area_m2: '1000',
        feature_area_m2: '20',
        overlap_area_m2: '5',
        overlap_pct_of_sicar: '5',
      },
    ]);
    const deps = makeDeps();

    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    await runner.processAnalysis('analysis-geometry-1');

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const geometrySql = extractSqlText(prisma.$queryRaw.mock.calls[0][0]);
    expect(geometrySql).toContain('analysis_subject_geometry');
    expect(geometrySql).toContain('"fn_intersections_current_area_geom"');
    expect(geometrySql).not.toContain('ST_Buffer');
    expect(prisma.analysisResult.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            categoryCode: 'PRODES',
            geomId: 303n,
          }),
        ]),
      }),
    );
  });

  it('builds DETER current query using mv_feature_geom_active for current date', () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    const query = (runner as any).buildIntersectionsQuery(
      'landwatch',
      'CAR-1',
      '2026-02-01',
      AnalysisKind.DETER,
    );
    const sqlText = extractSqlText(query);

    expect(sqlText).toContain('"mv_feature_geom_active"');
    expect(sqlText).toContain("c.code = 'DETER'");
    expect(sqlText).not.toContain('"fn_intersections_asof_area"');
  });

  it('builds STANDARD current query using fast simple intersections when feature flag is enabled', () => {
    process.env.ANALYSIS_STANDARD_CURRENT_USE_FAST_INTERSECTIONS = 'true';
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    const query = (runner as any).buildIntersectionsQuery(
      'landwatch',
      'CAR-1',
      '2026-02-01',
      AnalysisKind.STANDARD,
    );
    const sqlText = extractSqlText(query);

    expect(sqlText).toContain('"fn_intersections_current_simple"');
    expect(sqlText).toContain('ST_GeometryType(i.geom) AS geometry_type');
    expect(sqlText).toContain('ST_Area(i.geom::geography)');
    expect(sqlText).toContain('NULL::numeric AS feature_area_m2');
    expect(sqlText).toContain('NULL::numeric AS overlap_area_m2');
  });

  it('keeps STANDARD current query on fn_intersections_current_area when feature flag is disabled', () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    const query = (runner as any).buildIntersectionsQuery(
      'landwatch',
      'CAR-1',
      '2026-02-01',
      AnalysisKind.STANDARD,
    );
    const sqlText = extractSqlText(query);

    expect(sqlText).toContain('"fn_intersections_current_area"');
    expect(sqlText).not.toContain('"fn_intersections_current_simple"');
    expect(sqlText).toContain('ST_GeometryType(i.geom) AS geometry_type');
  });

  it('builds DETER as-of query using lw_feature_geom_hist for past date', () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    const query = (runner as any).buildIntersectionsQuery(
      'landwatch',
      'CAR-1',
      '2026-01-31',
      AnalysisKind.DETER,
    );
    const sqlText = extractSqlText(query);

    expect(sqlText).toContain('"lw_feature_geom_hist"');
    expect(sqlText).toContain("c.code = 'DETER'");
    expect(sqlText).not.toContain('"fn_intersections_asof_area"');
  });

  it('builds STANDARD as-of query using optimized area function by default', () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    const query = (runner as any).buildIntersectionsQuery(
      'landwatch',
      'CAR-1',
      '2026-01-31',
      AnalysisKind.STANDARD,
    );
    const sqlText = extractSqlText(query);

    expect(sqlText).toContain('"fn_intersections_asof_area"');
    expect(sqlText).not.toContain('"fn_intersections_asof_area_legacy"');
  });

  it('builds STANDARD as-of query using legacy area function when rollback flag is enabled', () => {
    process.env.ANALYSIS_STANDARD_ASOF_USE_LEGACY_AREA = 'true';
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    const query = (runner as any).buildIntersectionsQuery(
      'landwatch',
      'CAR-1',
      '2026-01-31',
      AnalysisKind.STANDARD,
    );
    const sqlText = extractSqlText(query);

    expect(sqlText).toContain('"fn_intersections_asof_area_legacy"');
  });

  it('selects explicit columns from area functions so unused geometries are not transferred', () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const runner = new AnalysisRunnerService(
      prisma as any,
      deps.landwatchStatus as any,
      deps.attachments as any,
      deps.postprocess as any,
      () => now,
    );

    const queries = [
      (runner as any).buildStandardCurrentAreaQuery('landwatch', 'CAR-1'),
      (runner as any).buildStandardAsofAreaQuery(
        'landwatch',
        'CAR-1',
        '2026-01-31',
      ),
      (runner as any).buildRadiusCurrentAreaQuery('landwatch', -10, -50, 1000),
      (runner as any).buildRadiusAsofAreaQuery(
        'landwatch',
        -10,
        -50,
        1000,
        '2026-01-31',
      ),
      (runner as any).buildGeometryCurrentAreaQuery('landwatch', 'analysis-1'),
      (runner as any).buildGeometryAsofAreaQuery(
        'landwatch',
        'analysis-1',
        '2026-01-31',
      ),
    ];

    for (const query of queries) {
      const sqlText = extractSqlText(query);
      expect(sqlText).not.toContain('i.*');
      expect(sqlText).toContain('i.overlap_pct_of_sicar');
      expect(sqlText).toContain('ST_GeometryType(i.geom) AS geometry_type');
    }
  });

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
        dataset_code: 'CAR_MT',
        snapshot_date: null,
        feature_id: 1n,
        geom_id: 101n,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
      },
      {
        ...base,
        category_code: 'PRODES',
        dataset_code: 'PRODES_AMZ_2024',
        feature_id: 2n,
        geom_id: 102n,
      },
      {
        ...base,
        category_code: 'UCS',
        dataset_code: 'UNIDADES_CONSERVACAO',
        feature_id: 3n,
        geom_id: 103n,
      },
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
      'CAR_MT',
      'PRODES_AMZ_2024',
    ]);
    expect(prisma.$queryRaw.mock.calls[0][0].values).toContainEqual(['2']);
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
      runner.buildStandardAsofAreaQuery(
        'landwatch',
        'CAR-1',
        '2026-01-31',
        ids,
      ),
      runner.buildStandardCurrentFastQuery('landwatch', 'CAR-1', ids),
      runner.buildRadiusCurrentAreaQuery('landwatch', -10, -50, 1000, ids),
      runner.buildRadiusAsofAreaQuery(
        'landwatch',
        -10,
        -50,
        1000,
        '2026-01-31',
        ids,
      ),
      runner.buildGeometryCurrentAreaQuery('landwatch', 'analysis-1', ids),
      runner.buildGeometryAsofAreaQuery(
        'landwatch',
        'analysis-1',
        '2026-01-31',
        ids,
      ),
      runner.buildAreaFallbackQuery('landwatch', 'CAR-1', undefined, ids),
    ];
    process.env.ANALYSIS_STANDARD_ASOF_USE_LEGACY_AREA = 'true';
    const legacy = runner.buildStandardAsofAreaQuery(
      'landwatch',
      'CAR-1',
      '2026-01-31',
      ids,
    );
    expect(extractSqlText(legacy)).toContain(
      'fn_intersections_asof_area_legacy',
    );
    queries.push(legacy);
    for (const query of queries) {
      expect(extractSqlText(query)).toContain('p_dataset_ids =>');
      expect(query.values).toContainEqual(ids);
    }
    expect(
      extractSqlText(
        runner.buildStandardCurrentAreaQuery('landwatch', 'CAR-1'),
      ),
    ).not.toContain('p_dataset_ids');
  });
});
