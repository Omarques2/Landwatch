import { BadRequestException } from '@nestjs/common';
import { AnalysesService } from './analyses.service';
import { AnalysisCategoryResolver } from '../analysis-categories/analysis-category-resolver';
import { AnalysisKind } from '@prisma/client';
import { ANALYSIS_CACHE_VERSION } from './analysis-cache.constants';
import type { ParsedAnalysisSubject } from './analysis-subject-parser.service';

// Org-scoped tenant actor used by create tests (analysis creation is always
// org-scoped now). Farm mocks carry the same orgId so the cross-org guard
// passes and the public-farm copy path is not triggered.
const tenantActor = {
  userId: 'user-1',
  subject: 'entra-1',
  orgId: 'org-1',
  orgRole: 'member',
  isPlatformAdmin: false,
  isPlatformOrgAdmin: false,
  source: 'user',
} as any;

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
  jest.restoreAllMocks();
  jest
    .spyOn(AnalysisCategoryResolver.prototype, 'resolve')
    .mockResolvedValue(TIER1_RESOLVED as any);
  jest
    .spyOn(AnalysisCategoryResolver.prototype, 'persistSnapshot')
    .mockResolvedValue(undefined);
});

function makePrismaMock() {
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue({ id: 'user-1' }),
      upsert: jest
        .fn()
        .mockResolvedValue({ id: 'm2m-user-1', status: 'active' }),
    },
    farm: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    farmDocument: {
      upsert: jest.fn(),
    },
    analysis: {
      create: jest.fn().mockResolvedValue({
        id: 'analysis-1',
        status: 'pending',
        analysisKind: AnalysisKind.STANDARD,
      }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  prisma.$transaction = jest.fn(async (input: any) => {
    if (typeof input === 'function') {
      return input(prisma);
    }
    return Promise.all(input);
  });
  return prisma;
}

describe('AnalysesService', () => {
  const now = new Date('2026-02-01T00:00:00Z');

  function makeDeps() {
    return {
      runner: { enqueue: jest.fn() },
      detail: {
        getById: jest.fn(),
        getMapById: jest.fn(),
        getGeoJsonById: jest.fn(),
        listIndigenaPhases: jest.fn(),
      },
      cache: {
        get: jest.fn(),
        set: jest.fn(),
        invalidate: jest.fn(),
      },
      vectorMap: {
        getVectorMapMetadataById: jest.fn(),
        getVectorTileById: jest.fn(),
      },
      postprocess: {
        enqueue: jest.fn(),
        enqueueOverlapMetrics: jest.fn().mockResolvedValue(undefined),
      },
      pdf: {
        generateForUser: jest.fn(),
        generateForAutomation: jest.fn(),
      },
      landwatchStatus: {
        assertNotRefreshing: jest.fn().mockResolvedValue(undefined),
      },
      subjectParser: {
        parse: jest.fn(),
      },
    };
  }

  it('creates a pending analysis and enqueues async processing', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
    const deps = makeDeps();

    const service = new AnalysesService(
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
    const result = await service.createForActor(tenantActor, {
      carKey: 'CAR-1',
      documents: ['52998224725', '04252011000110'],
    });

    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'pending',
          analysisKind: AnalysisKind.STANDARD,
          analysisDocs: [
            { docType: 'CPF', docNormalized: '52998224725' },
            { docType: 'CNPJ', docNormalized: '04252011000110' },
          ],
        }),
      }),
    );
    expect(deps.runner.enqueue).toHaveBeenCalledWith('analysis-1');
    expect(result.status).toBe('pending');
    expect(deps.postprocess.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        jobType: 'CNPJ_REFRESH',
        docNormalized: '04252011000110',
        dedupeKey: 'cnpj:04252011000110',
      }),
    );
    expect(prisma.farmDocument.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          farmId_docNormalized: {
            farmId: 'farm-1',
            docNormalized: '52998224725',
          },
        }),
      }),
    );
    expect(prisma.farmDocument.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          farmId_docNormalized: {
            farmId: 'farm-1',
            docNormalized: '04252011000110',
          },
        }),
      }),
    );
  });

  it('creates a platform user analysis in the foreign farm organization without mutating the farm', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    prisma.farm.findUnique.mockResolvedValue({
      id: 'farm-merola',
      name: 'Fazenda Merola',
      orgId: 'org-merola',
      org: { kind: 'TENANT', status: 'active' },
    });
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await service.createForActor(
      {
        ...tenantActor,
        orgId: 'org-sigfarm',
        orgKind: 'PLATFORM',
        isPlatformUser: true,
      },
      {
        carKey: 'CAR-1',
        farmId: 'farm-merola',
        farmName: 'Nome informado na análise',
        documents: ['04252011000110'],
      },
    );

    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: 'org-merola',
          farmId: 'farm-merola',
          farmNameSnapshot: 'Nome informado na análise',
        }),
      }),
    );
    expect(prisma.farm.update).not.toHaveBeenCalled();
    expect(prisma.farmDocument.upsert).not.toHaveBeenCalled();
  });

  it('creates a geometry analysis and persists the normalized subject geometry', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const parsed: ParsedAnalysisSubject = {
      sourceFormat: 'KML',
      featureCount: 2,
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-49.2, -22.0],
              [-49.1, -22.0],
              [-49.1, -21.9],
              [-49.2, -21.9],
              [-49.2, -22.0],
            ],
          ],
        ],
      },
    };
    deps.subjectParser.parse.mockResolvedValue(parsed);
    prisma.analysis.create.mockResolvedValue({
      id: 'analysis-geometry-1',
      analysisDate: new Date('2026-02-01T00:00:00Z'),
      status: 'pending',
      analysisKind: AnalysisKind.STANDARD,
      subjectType: 'GEOMETRY',
    });

    const service = new AnalysesService(
      prisma,
      deps.runner as any,
      deps.detail as any,
      deps.cache as any,
      deps.vectorMap as any,
      deps.postprocess as any,
      deps.pdf as any,
      deps.landwatchStatus as any,
      () => now,
      deps.subjectParser as any,
    );

    const result = await service.createGeometryForActor(tenantActor, {
      name: 'Fazendas do arquivo',
      file: {
        buffer: Buffer.from('kml'),
        originalname: 'fazendas.kml',
        mimetype: 'application/vnd.google-earth.kml+xml',
        size: 3,
      },
    });

    expect(deps.subjectParser.parse).toHaveBeenCalledWith(
      Buffer.from('kml'),
      'fazendas.kml',
      'application/vnd.google-earth.kml+xml',
    );
    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subjectType: 'GEOMETRY',
          carKey: null,
          farmId: null,
          farmNameSnapshot: 'Fazendas do arquivo',
        }),
      }),
    );
    expect(prisma.$executeRaw).toHaveBeenCalled();
    expect(deps.runner.enqueue).toHaveBeenCalledWith('analysis-geometry-1');
    expect(result.subjectType).toBe('GEOMETRY');
    expect(result.sourceFormat).toBe('KML');
  });

  it('does not update farm when requested name matches current name after trim', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    prisma.farm.findFirst.mockResolvedValue({
      id: 'farm-1',
      orgId: 'org-1',
      name: 'Fazenda Atual',
    });
    const deps = makeDeps();

    const service = new AnalysesService(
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
    await service.createForActor(tenantActor, {
      carKey: 'CAR-1',
      farmName: '  Fazenda Atual  ',
    });

    expect(prisma.farm.update).not.toHaveBeenCalled();
    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          farmNameSnapshot: 'Fazenda Atual',
        }),
      }),
    );
  });

  it('updates farm name when edited and stores updated snapshot in new analysis', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    prisma.farm.findFirst.mockResolvedValue({
      id: 'farm-1',
      orgId: 'org-1',
      name: 'Fazenda Antiga',
    });
    prisma.farm.update.mockResolvedValue({
      id: 'farm-1',
      name: 'Fazenda Nova',
    });
    const deps = makeDeps();

    const service = new AnalysesService(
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
    await service.createForActor(tenantActor, {
      carKey: 'CAR-1',
      farmName: '  Fazenda Nova  ',
    });

    expect(prisma.analysis.updateMany).toHaveBeenCalledWith({
      where: {
        farmId: 'farm-1',
        farmNameSnapshot: null,
      },
      data: {
        farmNameSnapshot: 'Fazenda Antiga',
      },
    });
    expect(prisma.farm.update).toHaveBeenCalledWith({
      where: { id: 'farm-1' },
      data: { name: 'Fazenda Nova' },
      select: { id: true, name: true },
    });
    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          farmNameSnapshot: 'Fazenda Nova',
        }),
      }),
    );
  });

  it('rejects existing-farm create when requested farmName is blank after trim', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    prisma.farm.findFirst.mockResolvedValue({
      id: 'farm-1',
      orgId: 'org-1',
      name: 'Fazenda Antiga',
    });
    const deps = makeDeps();

    const service = new AnalysesService(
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

    await expect(
      service.createForActor(tenantActor, {
        carKey: 'CAR-1',
        farmName: '   ',
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'INVALID_FARM_NAME',
      },
    });
  });

  it('persists DETER analysis kind and skips docs for DETER analyses', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
    const deps = makeDeps();

    const service = new AnalysesService(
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
    await service.createForActor(tenantActor, {
      carKey: 'CAR-1',
      documents: ['04252011000110'],
      analysisKind: AnalysisKind.DETER,
    });

    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          analysisKind: AnalysisKind.DETER,
          analysisDocs: [],
        }),
      }),
    );
    expect(deps.postprocess.enqueue).not.toHaveBeenCalled();
  });

  it('creates analysis for an org-scoped actor and propagates orgId', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
    const deps = makeDeps();

    const service = new AnalysesService(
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
    await service.createForActor(
      {
        userId: 'm2m-user-1',
        subject: 'm2m:client-1',
        orgId: 'org-1',
        orgRole: null,
        isPlatformAdmin: false,
        isPlatformOrgAdmin: false,
        source: 'apiKey',
      } as any,
      {
        carKey: 'CAR-1',
      },
    );

    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          createdByUserId: 'm2m-user-1',
          orgId: 'org-1',
        }),
      }),
    );
    expect(deps.runner.enqueue).toHaveBeenCalledWith('analysis-1');
  });

  it('rejects analysis creation without a resolved org', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await expect(
      service.createForActor(
        {
          userId: 'm2m-user-1',
          subject: 'm2m:client-1',
          orgId: null,
          orgRole: null,
          isPlatformAdmin: true,
          isPlatformOrgAdmin: false,
          source: 'apiKey',
        } as any,
        { carKey: 'CAR-1' },
      ),
    ).rejects.toMatchObject({ response: { code: 'ORG_REQUIRED' } });
  });

  it('does not inject farm documents when input does not provide documents', async () => {
    const prisma = makePrismaMock();
    prisma.farm.findFirst.mockResolvedValue({ id: 'farm-1', orgId: 'org-1' });
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    const deps = makeDeps();

    const service = new AnalysesService(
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
    await service.createForActor(tenantActor, { carKey: 'CAR-1' });

    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          analysisDocs: [],
          farmId: 'farm-1',
        }),
      }),
    );
    expect(prisma.farmDocument.upsert).not.toHaveBeenCalled();
  });

  it('rejects invalid CPF/CNPJ input', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    const deps = makeDeps();

    const service = new AnalysesService(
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

    await expect(
      service.createForActor(tenantActor, {
        carKey: 'CAR-1',
        documents: ['52998224724'],
      }),
    ).rejects.toMatchObject({
      response: { code: 'INVALID_CPF_CNPJ' },
    });
  });

  it('rejects when CAR is not found', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([]);
    const deps = makeDeps();

    const service = new AnalysesService(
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

    await expect(
      service.createForActor(tenantActor, { carKey: 'CAR-404' }),
    ).rejects.toMatchObject({
      response: {
        code: 'CAR_NOT_FOUND',
      },
    });
  });

  it('blocks analysis creation when MV is refreshing for current date', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    const deps = makeDeps();
    deps.landwatchStatus.assertNotRefreshing.mockRejectedValue(
      Object.assign(new Error('busy'), {
        response: { code: 'MV_REFRESHING' },
      }),
    );

    const service = new AnalysesService(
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

    await expect(
      service.createForActor(tenantActor, {
        carKey: 'CAR-1',
      }),
    ).rejects.toMatchObject({
      response: { code: 'MV_REFRESHING' },
    });
  });

  it('returns cached detail payload when available', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    deps.cache.get.mockResolvedValue({
      cacheVersion: ANALYSIS_CACHE_VERSION,
      detail: { id: 'analysis-1' },
    });

    const service = new AnalysesService(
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

    const result = await service.getById('analysis-1');

    expect(result).toEqual({ id: 'analysis-1' });
    expect(deps.detail.getById).not.toHaveBeenCalled();
  });

  it('invalidates legacy ready detail without legend metrics and enqueues its upgrade', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    deps.cache.get.mockResolvedValue({
      cacheVersion: 20,
      detail: { id: 'analysis-1', overlapStatus: 'ready' },
    });
    prisma.analysis.findUnique.mockResolvedValue({ status: 'completed' });
    deps.detail.getById.mockResolvedValue({
      id: 'analysis-1',
      overlapStatus: 'pending',
    });
    const service = new AnalysesService(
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

    expect(await service.getById('analysis-1')).toEqual({
      id: 'analysis-1',
      overlapStatus: 'pending',
    });
    expect(deps.cache.invalidate).toHaveBeenCalledWith('analysis-1');
    expect(deps.cache.set).not.toHaveBeenCalled();
    expect(deps.postprocess.enqueueOverlapMetrics).toHaveBeenCalledWith(
      'analysis-1',
    );
  });

  it('does not cache detail while overlap metrics are pending and enqueues them', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    deps.cache.get.mockResolvedValue(null);
    prisma.analysis.findUnique.mockResolvedValue({ status: 'completed' });
    deps.detail.getById.mockResolvedValue({
      id: 'analysis-1',
      overlapStatus: 'pending',
    });
    const service = new AnalysesService(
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

    await service.getById('analysis-1');

    expect(deps.cache.set).not.toHaveBeenCalled();
    expect(deps.postprocess.enqueueOverlapMetrics).toHaveBeenCalledWith(
      'analysis-1',
    );
  });

  it('caches completed detail once overlap metrics are ready', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    deps.cache.get.mockResolvedValue(null);
    prisma.analysis.findUnique.mockResolvedValue({ status: 'completed' });
    deps.detail.getById.mockResolvedValue({
      id: 'analysis-1',
      overlapStatus: 'ready',
    });
    const service = new AnalysesService(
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

    await service.getById('analysis-1');

    expect(deps.cache.set).toHaveBeenCalledWith(
      'analysis-1',
      expect.objectContaining({ cacheVersion: ANALYSIS_CACHE_VERSION }),
    );
    expect(deps.postprocess.enqueueOverlapMetrics).not.toHaveBeenCalled();
  });

  it('returns cached map when tolerance matches', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const mapRows = [
      {
        categoryCode: 'SICAR',
        datasetCode: 'SICAR',
        snapshotDate: null,
        featureId: '1',
        geom: { type: 'Point', coordinates: [0, 0] },
        isSicar: true,
      },
    ];
    deps.cache.get.mockResolvedValue({
      cacheVersion: ANALYSIS_CACHE_VERSION,
      map: { tolerance: 0.0001, rows: mapRows },
    });

    const service = new AnalysesService(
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

    const result = await service.getMapById('analysis-1');

    expect(result).toEqual(mapRows);
    expect(deps.detail.getMapById).not.toHaveBeenCalled();
  });

  it('returns cached geojson when tolerance matches', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const geojson = {
      type: 'FeatureCollection',
      features: [],
      properties: { analysisId: 'analysis-1' },
    };
    deps.cache.get.mockResolvedValue({
      cacheVersion: ANALYSIS_CACHE_VERSION,
      geojson: { tolerance: 0.0001, collection: geojson },
    });

    const service = new AnalysesService(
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

    const result = await service.getGeoJsonById('analysis-1');

    expect(result).toEqual(geojson);
    expect(deps.detail.getGeoJsonById).not.toHaveBeenCalled();
  });

  it('serves public views from the internal path unless a laudo hides features', async () => {
    const prisma: any = makePrismaMock();
    const deps = makeDeps();
    prisma.analysis.findUnique = jest
      .fn()
      .mockResolvedValue({ status: 'completed', publicRedactionEnabled: true });
    prisma.analysisAttachmentEffective = {
      count: jest.fn().mockResolvedValue(0),
    };
    deps.cache.get.mockResolvedValue(null);
    deps.detail.getById.mockResolvedValue({
      id: 'analysis-1',
      overlapStatus: 'ready',
    });
    const service = new AnalysesService(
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

    await service.getPublicById('analysis-1');
    expect(deps.detail.getById).toHaveBeenLastCalledWith('analysis-1');

    prisma.analysisAttachmentEffective.count.mockResolvedValue(1);
    await service.getPublicById('analysis-1');
    expect(deps.detail.getById).toHaveBeenLastCalledWith(
      'analysis-1',
      'public',
    );
    expect(deps.cache.set).toHaveBeenCalledTimes(1);
  });

  it('includes carBounds in vector map contract when metadata provides them', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    deps.cache.get.mockResolvedValue(null);
    deps.vectorMap.getVectorMapMetadataById.mockResolvedValue({
      renderMode: 'mvt',
      bounds: [-50, -15, -49, -14],
      carBounds: [-49.5, -14.8, -49.2, -14.2],
      minzoom: 0,
      maxzoom: 14,
      sourceLayer: 'analysis_features',
      promoteId: 'analysis_result_id',
      legendItems: [],
    });

    const service = new AnalysesService(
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

    const result = await service.getVectorMapById(
      'analysis-1',
      '/v1/analyses/analysis-1/tiles',
    );

    expect(result).toEqual({
      renderMode: 'mvt',
      vectorSource: {
        tiles: ['/v1/analyses/analysis-1/tiles/{z}/{x}/{y}.mvt?v=2'],
        bounds: [-50, -15, -49, -14],
        carBounds: [-49.5, -14.8, -49.2, -14.2],
        minzoom: 0,
        maxzoom: 14,
        sourceLayer: 'analysis_features',
        promoteId: 'analysis_result_id',
      },
      legendItems: [],
    });
  });

  it('delegates geojson to detail service when cache is missing', async () => {
    const prisma = makePrismaMock();
    const deps = makeDeps();
    const geojson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'UCS:1',
          geometry: { type: 'Point', coordinates: [0, 0] },
          properties: {},
        },
      ],
      properties: { analysisId: 'analysis-1' },
    };
    deps.cache.get.mockResolvedValue(null);
    deps.detail.getGeoJsonById.mockResolvedValue(geojson);

    const service = new AnalysesService(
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

    const result = await service.getGeoJsonById('analysis-1', 0.002);

    expect(result).toEqual(geojson);
    expect(deps.detail.getGeoJsonById).toHaveBeenCalledWith(
      'analysis-1',
      0.002,
    );
  });

  it('filters analyses by farmId when provided', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.count.mockResolvedValue(1);
    prisma.analysis.findMany.mockResolvedValue([]);
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await service.list({ isPlatformAdmin: true } as any, {
      page: 1,
      pageSize: 10,
      farmId: 'farm-1',
    });

    expect(prisma.analysis.count).toHaveBeenCalledWith({
      where: { farmId: 'farm-1' },
    });
    expect(prisma.analysis.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { farmId: 'farm-1' },
      }),
    );
  });

  it('lists analyses of all orgs for a platform operator (no org filter)', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.count.mockResolvedValue(0);
    prisma.analysis.findMany.mockResolvedValue([]);
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await service.list(
      {
        isPlatformAdmin: false,
        isPlatformUser: true,
        orgId: 'org-platform',
      } as any,
      { page: 1, pageSize: 10 },
    );

    expect(prisma.analysis.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });

  it('restricts analyses to the active org for a tenant user', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.count.mockResolvedValue(0);
    prisma.analysis.findMany.mockResolvedValue([]);
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await service.list(
      { isPlatformAdmin: false, isPlatformUser: false, orgId: 'org-1' } as any,
      { page: 1, pageSize: 10 },
    );

    expect(prisma.analysis.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: 'org-1' } }),
    );
  });

  it('filters analyses by date range when provided', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.count.mockResolvedValue(1);
    prisma.analysis.findMany.mockResolvedValue([]);
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await service.list({ isPlatformAdmin: true } as any, {
      page: 1,
      pageSize: 10,
      startDate: '2026-02-01',
      endDate: '2026-02-10',
    });

    expect(prisma.analysis.count).toHaveBeenCalledWith({
      where: {
        analysisDate: {
          gte: new Date('2026-02-01T00:00:00.000Z'),
          lte: new Date('2026-02-10T23:59:59.999Z'),
        },
      },
    });
    expect(prisma.analysis.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          analysisDate: {
            gte: new Date('2026-02-01T00:00:00.000Z'),
            lte: new Date('2026-02-10T23:59:59.999Z'),
          },
        },
      }),
    );
  });

  it('filters analyses to a specific org when an operator passes orgId', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.count.mockResolvedValue(0);
    prisma.analysis.findMany.mockResolvedValue([]);
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await service.list({ isPlatformUser: true, orgId: 'org-platform' } as any, {
      page: 1,
      pageSize: 10,
      orgId: 'org-client',
    });

    expect(prisma.analysis.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: 'org-client' } }),
    );
  });

  it('ignores the orgId filter for non-operator tenants', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.count.mockResolvedValue(0);
    prisma.analysis.findMany.mockResolvedValue([]);
    const deps = makeDeps();
    const service = new AnalysesService(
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

    await service.list(
      { isPlatformAdmin: false, isPlatformUser: false, orgId: 'org-1' } as any,
      { page: 1, pageSize: 10, orgId: 'org-other' },
    );

    expect(prisma.analysis.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: 'org-1' } }),
    );
  });

  it('creates a RADIUS analysis without CAR/farm and enqueues the runner', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.create.mockResolvedValue({
      id: 'an-radius',
      analysisDate: new Date('2026-07-01'),
      status: 'pending',
      analysisKind: 'STANDARD',
      subjectType: 'RADIUS',
    });
    const deps = makeDeps();
    const service = new AnalysesService(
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

    const res = await service.createRadiusForActor(
      { userId: 'u1', orgId: 'org-1' } as any,
      { lat: -15.8, lng: -47.9, radiusMeters: 5000, name: 'Área X' },
    );

    expect(res.analysisId).toBe('an-radius');
    expect(prisma.analysis.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          subjectType: 'RADIUS',
          carKey: null,
          farmId: null,
          radiusM: 5000,
          farmNameSnapshot: 'Área X',
        }),
      }),
    );
    expect(deps.runner.enqueue).toHaveBeenCalledWith('an-radius');
  });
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
      expect((result as any).analysisCategory).toEqual({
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
      (
        AnalysisCategoryResolver.prototype.resolve as jest.Mock
      ).mockRejectedValueOnce(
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
      expect((result as any).analysisCategory).toBeNull();
    });

    it('snapshots radius analyses inside a transaction', async () => {
      const prisma = makePrismaMock();
      const service = makeService(prisma, makeDeps());

      await service.createRadiusForActor(
        { userId: 'user-1', orgId: 'org-1' } as any,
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
      } as any);

      expect(AnalysisCategoryResolver.prototype.resolve).toHaveBeenCalledWith(
        prisma,
        'cat-2',
      );
      expect(
        AnalysisCategoryResolver.prototype.persistSnapshot,
      ).toHaveBeenCalledWith(prisma, 'analysis-1', TIER1_RESOLVED);
    });
  });
});
