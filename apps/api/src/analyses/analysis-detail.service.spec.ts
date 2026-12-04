import { AnalysisDetailService } from './analysis-detail.service';
import { AnalysisKind } from '@prisma/client';

function makePrismaMock() {
  return {
    analysis: {
      findUnique: jest.fn(),
    },
    analysisAttachmentEffective: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    $queryRaw: jest.fn(),
  };
}

describe('AnalysisDetailService', () => {
  const now = new Date('2026-02-01T00:00:00Z');

  it('lists only the datasets frozen for a STANDARD analysis', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValue([]);
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => new Date('2026-02-01T00:00:00Z'),
    );

    await (service as any).fetchDatasets(
      'landwatch',
      'analysis-1',
      AnalysisKind.STANDARD,
    );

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

    await (service as any).fetchDatasets(
      'landwatch',
      'analysis-1',
      AnalysisKind.DETER,
    );

    const query = prisma.$queryRaw.mock.calls[0][0];
    expect(query.strings.join(' ')).not.toContain('analysis_dataset');
  });

  it('applies justification coverage to dataset groups with full and partial states', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const groups = [
      {
        title: 'Ambiental',
        items: [
          { datasetCode: 'PRODES_CERRADO_NB_2021', hit: true },
          { datasetCode: 'UCS_AREA_DE_PROTECAO_AMBIENTAL', hit: true },
          { datasetCode: 'INDIGENAS_DECLARADA', hit: true },
          { datasetCode: 'LDI_SEMAS', hit: true },
          { datasetCode: 'PRODES_CERRADO_NB_2024', hit: false },
        ],
      },
    ];
    const coverage = new Map([
      [
        'PRODES_CERRADO_NB_2021',
        { totalHits: 3, justifiedHits: 1, justificationStatus: 'partial' },
      ],
      [
        'UCS_AREA_DE_PROTECAO_AMBIENTAL',
        { totalHits: 1, justifiedHits: 1, justificationStatus: 'full' },
      ],
      [
        'INDIGENAS_DECLARADA',
        { totalHits: 2, justifiedHits: 0, justificationStatus: 'none' },
      ],
      [
        'LDI_SEMAS',
        { totalHits: 4, justifiedHits: 4, justificationStatus: 'full' },
      ],
    ]);

    const result = (service as any).applyJustificationCoverage(
      groups,
      coverage,
    );
    const items = result[0].items;

    expect(items[0]).toEqual(
      expect.objectContaining({
        datasetCode: 'PRODES_CERRADO_NB_2021',
        hasJustification: false,
        justificationStatus: 'partial',
        totalHits: 3,
        justifiedHits: 1,
      }),
    );
    expect(items[1]).toEqual(
      expect.objectContaining({
        datasetCode: 'UCS_AREA_DE_PROTECAO_AMBIENTAL',
        hasJustification: true,
        justificationStatus: 'full',
        totalHits: 1,
        justifiedHits: 1,
      }),
    );
    expect(items[2]).toEqual(
      expect.objectContaining({
        datasetCode: 'INDIGENAS_DECLARADA',
        hasJustification: false,
        justificationStatus: 'none',
        totalHits: 2,
        justifiedHits: 0,
      }),
    );
    expect(items[3]).toEqual(
      expect.objectContaining({
        datasetCode: 'LDI_SEMAS',
        hasJustification: true,
        justificationStatus: 'full',
        totalHits: 4,
        justifiedHits: 4,
      }),
    );
    expect(items[4]).toEqual(
      expect.objectContaining({
        datasetCode: 'PRODES_CERRADO_NB_2024',
        hasJustification: false,
        justificationStatus: 'none',
        totalHits: 0,
        justifiedHits: 0,
      }),
    );
  });

  it('builds doc infos for multiple documents', async () => {
    const prisma = makePrismaMock();
    const docInfo = {
      buildDocInfo: jest
        .fn()
        .mockResolvedValueOnce({
          type: 'CPF',
          cpf: '52998224725',
          isValid: true,
        })
        .mockResolvedValueOnce({
          type: 'CNPJ',
          cnpj: '04252011000110',
          nome: 'Empresa',
          fantasia: null,
          situacao: 'ATIVA',
        }),
    };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const result = await (service as any).buildDocInfos([
      '52998224725',
      '04252011000110',
    ]);

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'CPF',
          cpf: '52998224725',
          isValid: true,
        }),
        expect.objectContaining({
          type: 'CNPJ',
          cnpj: '04252011000110',
          nome: 'Empresa',
          fantasia: null,
          situacao: 'ATIVA',
        }),
      ]),
    );
    expect(docInfo.buildDocInfo).toHaveBeenCalledTimes(2);
  });

  it('includes the owning organization in an incomplete analysis detail', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-02-01'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'pending',
      farmNameSnapshot: 'Fazenda Teste',
      farm: { name: 'Fazenda Teste' },
      org: { id: 'org-teste', name: 'Teste' },
      results: [],
    });
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => now,
    );

    await expect(service.getById('analysis-1')).resolves.toEqual(
      expect.objectContaining({ orgName: 'Teste' }),
    );
    expect(prisma.analysis.findUnique).toHaveBeenCalledWith({
      where: { id: 'analysis-1' },
      include: {
        results: true,
        farm: { select: { name: true } },
        org: { select: { id: true, name: true } },
      },
    });
  });

  it('filters BIOMAS/DETER from map results and stringifies featureId', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      status: 'completed',
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'BIOMAS',
        dataset_code: 'BIOMAS',
        dataset_label: 'Biomas',
        snapshot_date: null,
        feature_id: 1,
        geom_id: 10,
        feature_key: null,
        display_name: null,
        natural_id: null,
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
      {
        category_code: 'DETER',
        dataset_code: 'DETER_2024',
        dataset_label: 'DETER 2024',
        snapshot_date: null,
        feature_id: 2,
        geom_id: 20,
        feature_key: null,
        display_name: null,
        natural_id: null,
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_2024',
        dataset_label: 'PRODES 2024',
        snapshot_date: null,
        feature_id: 3,
        geom_id: 30,
        feature_key: 'feat-3',
        display_name: null,
        natural_id: null,
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
    ]);

    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const result = await service.getMapById('analysis-1');

    const sqlArg = prisma.$queryRaw.mock.calls[0]?.[0] as { sql?: string };
    expect(sqlArg?.sql ?? '').toContain('"analysis_result"');
    expect(result).toHaveLength(1);
    expect(result[0].datasetCode).toBe('PRODES_2024');
    expect(result[0].datasetLabel).toBe('PRODES 2024');
    expect(result[0].featureId).toBe('3');
    expect(result[0].displayName).toBeNull();
    expect(result[0].naturalId).toBeNull();
    expect(result[0].featureKey).toBe('feat-3');
  });

  it('keeps DETER rows in map for DETER analyses', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.DETER,
      status: 'completed',
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'DETER',
        dataset_code: 'DETER_AMZ_2024',
        dataset_label: 'DETER Amazonia 2024',
        snapshot_date: null,
        feature_id: 2,
        geom_id: 20,
        feature_key: 'deter-2',
        display_name: null,
        natural_id: null,
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
    ]);

    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const result = await service.getMapById('analysis-1');

    expect(result).toHaveLength(1);
    expect(result[0].datasetCode).toBe('DETER_AMZ_2024');
    expect(result[0].datasetLabel).toBe('DETER Amazonia 2024');
    expect(result[0].displayName).toBeNull();
    expect(result[0].naturalId).toBeNull();
    expect(result[0].featureKey).toBe('deter-2');
  });

  it('returns display metadata for UCS and non-UCS datasets in map rows', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'completed',
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        category_code: 'UCS',
        dataset_code: 'UNIDADES_CONSERVACAO',
        dataset_label: 'Unidades de Conservacao',
        snapshot_date: null,
        feature_id: 10,
        geom_id: 101,
        feature_key: 'uc-10',
        display_name: 'Parque Nacional Teste',
        natural_id: '1234.56.7890',
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
      {
        category_code: 'PRODES',
        dataset_code: 'PRODES_2024',
        dataset_label: 'PRODES 2024',
        snapshot_date: null,
        feature_id: 20,
        geom_id: 202,
        feature_key: 'prodes-20',
        display_name: 'Talhao PRODES',
        natural_id: 'PRODES-20',
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
    ]);

    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const result = await service.getMapById('analysis-1');

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual(
      expect.objectContaining({
        datasetCode: 'UNIDADES_CONSERVACAO',
        datasetLabel: 'Unidades de Conservacao',
        featureKey: 'uc-10',
        displayName: 'Parque Nacional Teste',
        naturalId: '1234.56.7890',
      }),
    );
    expect(result[1]).toEqual(
      expect.objectContaining({
        datasetCode: 'PRODES_2024',
        datasetLabel: 'PRODES 2024',
        featureKey: 'prodes-20',
        displayName: 'Talhao PRODES',
        naturalId: 'PRODES-20',
      }),
    );
  });

  it('builds enriched geojson with totals and fallback identifiers', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'completed',
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        analysis_result_id: 'result-1',
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        dataset_label: 'SICAR',
        snapshot_date: null,
        feature_id: 1,
        feature_key: 'CAR-1',
        natural_id: 'CAR-1',
        natural_id_key: 'feature_key',
        display_name: 'CAR-1',
        display_name_key: 'feature_key',
        ucs_categoria: null,
        sicar_area_m2: '1000',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
      {
        analysis_result_id: 'result-2',
        category_code: 'UCS',
        dataset_code: 'UNIDADES_CONSERVACAO',
        dataset_label: 'Unidades de Conservacao',
        snapshot_date: '2026-01-31',
        feature_id: 2,
        feature_key: null,
        natural_id: '1234.56.7890',
        natural_id_key: 'cnuc_code',
        display_name: 'Parque Nacional Teste',
        display_name_key: 'nome_uc',
        ucs_categoria: 'Parque Nacional',
        sicar_area_m2: '1000',
        feature_area_m2: '200',
        overlap_area_m2: '50',
        overlap_pct_of_sicar: '5',
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
    ]);

    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const result = await service.getGeoJsonById('analysis-1');

    expect(result.type).toBe('FeatureCollection');
    expect(result.properties.analysisId).toBe('analysis-1');
    expect(result.properties.geomMode).toBe('feature_geom');
    expect(result.properties.totals).toEqual({
      features: 2,
      intersections: 1,
      datasets: 2,
      overlapAreaM2: 50,
    });
    expect(result.features[1].properties).toEqual(
      expect.objectContaining({
        naturalId: '1234.56.7890',
        naturalIdKey: 'cnuc_code',
        displayName: 'Parque Nacional Teste',
        displayNameKey: 'nome_uc',
        ucsCategoria: 'Parque Nacional',
        overlapAreaHa: 0.005,
        featureAreaHa: 0.02,
        hasIntersection: true,
      }),
    );
  });

  it('treats current STANDARD rows with null area fields as intersections in geojson', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-02-01'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'completed',
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        analysis_result_id: 'result-2',
        category_code: 'PRODES',
        dataset_code: 'PRODES_AMZ_2024',
        dataset_label: 'PRODES 2024',
        snapshot_date: '2026-02-01',
        feature_id: 2,
        feature_key: null,
        natural_id: null,
        natural_id_key: null,
        display_name: null,
        display_name_key: null,
        ucs_categoria: null,
        sicar_area_m2: null,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
      {
        analysis_result_id: 'result-1',
        category_code: 'SICAR',
        dataset_code: 'SICAR',
        dataset_label: 'SICAR',
        snapshot_date: null,
        feature_id: 1,
        feature_key: 'CAR-1',
        natural_id: 'CAR-1',
        natural_id_key: 'feature_key',
        display_name: 'CAR-1',
        display_name_key: 'feature_key',
        ucs_categoria: null,
        sicar_area_m2: '1000',
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
        geom: '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}',
      },
    ]);

    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const result = await service.getGeoJsonById('analysis-1');

    expect(result.properties.totals).toEqual({
      features: 2,
      intersections: 1,
      datasets: 2,
      overlapAreaM2: 0,
    });
    expect(result.features[0].properties).toEqual(
      expect.objectContaining({
        datasetCode: 'SICAR',
        isSicar: true,
      }),
    );
    expect(result.features[1].properties).toEqual(
      expect.objectContaining({
        datasetCode: 'PRODES_AMZ_2024',
        featureAreaM2: null,
        overlapAreaM2: null,
        hasIntersection: true,
      }),
    );
  });

  it('builds geojson query with DETER filter for DETER analyses', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.DETER,
      status: 'completed',
    });
    prisma.$queryRaw.mockResolvedValueOnce([]);

    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    await service.getGeoJsonById('analysis-1');

    const sqlArg = prisma.$queryRaw.mock.calls[0]?.[0] as { sql?: string };
    expect(sqlArg?.sql ?? '').toContain("r.category_code = 'DETER'");
    expect(sqlArg?.sql ?? '').toContain('"analysis_result"');
  });

  it('normalizes geometry collections to polygonal geojson geometries', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
      status: 'completed',
    });
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        analysis_result_id: 'result-1',
        category_code: 'PRODES',
        dataset_code: 'PRODES_CERRADO_NB_2020',
        dataset_label: 'PRODES Cerrado 2020',
        snapshot_date: null,
        feature_id: 10,
        feature_key: null,
        natural_id: null,
        natural_id_key: null,
        display_name: null,
        display_name_key: null,
        ucs_categoria: null,
        sicar_area_m2: null,
        feature_area_m2: null,
        overlap_area_m2: null,
        overlap_pct_of_sicar: null,
        geom: JSON.stringify({
          type: 'GeometryCollection',
          geometries: [
            {
              type: 'Polygon',
              coordinates: [
                [
                  [0, 0],
                  [0, 1],
                  [1, 1],
                  [1, 0],
                  [0, 0],
                ],
              ],
            },
            {
              type: 'LineString',
              coordinates: [
                [0, 0],
                [1, 1],
              ],
            },
          ],
        }),
      },
    ]);

    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const result = await service.getGeoJsonById('analysis-1');

    expect(result.features).toHaveLength(1);
    expect(result.features[0]?.geometry).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [0, 1],
          [1, 1],
          [1, 0],
          [0, 0],
        ],
      ],
    });
  });

  it('splits UCS datasets into a dedicated group without showing the raw UCS dataset', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const datasets = [
      {
        dataset_code: 'UNIDADES_CONSERVACAO',
        category_code: 'UCS',
        description: null,
        is_spatial: true,
      },
      {
        dataset_code: 'TERRAS_INDIGENAS_BASE',
        category_code: 'INDIGENAS',
        description: null,
        is_spatial: true,
      },
    ];

    const groups = (service as any).buildDatasetGroups(
      datasets,
      new Set<string>(),
      new Set<string>(),
      {
        indigenaPhases: ['Declarada'],
        indigenaHits: new Set<string>(),
        ucsCategories: ['Área de Proteção Ambiental'],
        ucsHits: new Set<string>(['Área de Proteção Ambiental']),
      },
    );

    const environmental = groups.find(
      (group: { title: string }) => group.title === 'Análise Ambiental',
    );
    const ucsGroup = groups.find(
      (group: { title: string }) => group.title === 'Unidades de conservação',
    );

    expect(ucsGroup?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'Área de Proteção Ambiental',
        }),
      ]),
    );
    expect(
      environmental?.items.some(
        (item: { datasetCode: string }) =>
          item.datasetCode === 'UNIDADES_CONSERVACAO',
      ),
    ).toBe(false);
  });

  it('fetches indigenous phases even when dataset list is empty', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValueOnce([]);
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    await (service as any).fetchIndigenaPhases('landwatch', '2026-02-01', []);

    expect(prisma.$queryRaw).toHaveBeenCalled();
  });

  it('recognizes indigenous datasets with TI codes when building groups', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const datasets = [
      {
        dataset_code: 'TI_2024',
        category_code: 'TI',
        description: null,
        is_spatial: true,
      },
    ];

    const groups = (service as any).buildDatasetGroups(
      datasets,
      new Set<string>(),
      new Set<string>(),
      {
        indigenaPhases: ['Declarada'],
        indigenaHits: new Set<string>(['Declarada']),
        ucsCategories: [],
        ucsHits: new Set<string>(),
      },
    );

    const environmental = groups.find(
      (group: { title: string }) => group.title === 'Análise Ambiental',
    );

    expect(
      environmental?.items.some((item: { label?: string }) =>
        item.label?.includes('Terra Indigena'),
      ),
    ).toBe(true);
  });

  it('treats TI category codes as indigenous datasets', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const isIndigena = (service as any).isIndigenaDataset('TI', 'TI_2024');

    expect(isIndigena).toBe(true);
  });

  it('keeps social datasets together and collapses LDI into a single item', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const datasets = [
      {
        dataset_code: 'CADASTRO_EMPREGADORES',
        category_code: 'CADASTRO_EMPREGADORES',
        description: null,
        is_spatial: false,
      },
      {
        dataset_code: 'LISTA_EMBARGOS_IBAMA',
        category_code: 'LISTA_EMBARGOS_IBAMA',
        description: null,
        is_spatial: false,
      },
      {
        dataset_code: 'LDI_SEMAS_AUTOMATIZADO',
        category_code: 'LDI_AUTOMATIZADO',
        description: null,
        is_spatial: true,
      },
      {
        dataset_code: 'LDI_SEMAS_MANUAL',
        category_code: 'LDI_MANUAL',
        description: null,
        is_spatial: true,
      },
    ];

    const groups = (service as any).buildDatasetGroups(
      datasets,
      new Set<string>(),
      new Set<string>(),
      {
        indigenaPhases: [],
        indigenaHits: new Set<string>(),
        ucsCategories: [],
        ucsHits: new Set<string>(),
      },
    );

    const social = groups.find(
      (group: { title: string }) => group.title === 'Análise Social',
    );

    expect(social?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ datasetCode: 'CADASTRO_EMPREGADORES' }),
        expect.objectContaining({ datasetCode: 'LISTA_EMBARGOS_IBAMA' }),
        expect.objectContaining({ datasetCode: 'LDI_SEMAS' }),
      ]),
    );

    const socialCodes = new Set(
      (social?.items ?? []).map(
        (item: { datasetCode: string }) => item.datasetCode,
      ),
    );
    expect(socialCodes.has('LDI_SEMAS_AUTOMATIZADO')).toBe(false);
    expect(socialCodes.has('LDI_SEMAS_MANUAL')).toBe(false);
  });

  it('excludes CAR/DETER datasets even when category is misconfigured and keeps non-hit datasets', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const datasets = [
      {
        dataset_code: 'CAR_GO',
        category_code: 'OUTROS',
        description: null,
        is_spatial: true,
      },
      {
        dataset_code: 'DETER-AMZ_ALLYEARS',
        category_code: 'OUTROS',
        description: null,
        is_spatial: true,
      },
      {
        dataset_code: 'PRODES_TEST_2024',
        category_code: 'PRODES',
        description: null,
        is_spatial: true,
      },
    ];

    const groups = (service as any).buildDatasetGroups(
      datasets,
      new Set<string>(),
      new Set<string>(),
      {
        indigenaPhases: [],
        indigenaHits: new Set<string>(),
        ucsCategories: [],
        ucsHits: new Set<string>(),
      },
    );

    const allCodes = groups.flatMap((group: any) =>
      group.items.map((item: any) => item.datasetCode),
    );

    expect(allCodes).toContain('PRODES_TEST_2024');
    expect(allCodes).not.toContain('CAR_GO');
    expect(allCodes).not.toContain('DETER-AMZ_ALLYEARS');
  });

  it('requests fase_ti when fetching indigenous phases', async () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const spy = jest
      .spyOn(service as any, 'fetchDistinctAttrValues')
      .mockResolvedValue([]);

    await (service as any).fetchIndigenaPhases('landwatch', '2026-01-31');

    expect(spy).toHaveBeenCalledWith(
      'landwatch',
      '2026-01-31',
      expect.objectContaining({
        keys: expect.arrayContaining(['fase_ti']),
      }),
    );
  });

  it('requests categoria_uc/categoria when fetching UCS categories', async () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const spy = jest
      .spyOn(service as any, 'fetchDistinctAttrValues')
      .mockResolvedValue([]);

    await (service as any).fetchUcsCategories('landwatch', '2026-01-31');

    expect(spy).toHaveBeenCalledWith(
      'landwatch',
      '2026-01-31',
      expect.objectContaining({
        keys: expect.arrayContaining(['categoria', 'sigla_categ']),
      }),
    );
  });

  it('falls back to attr history keys when mv_ucs_sigla_active has no categoria_uc', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockRejectedValueOnce(
      new Error('column categoria_uc does not exist'),
    );
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const fallbackSpy = jest
      .spyOn(service as any, 'fetchDistinctAttrValues')
      .mockResolvedValue(['APA']);

    const result = await (service as any).fetchUcsCategories(
      'landwatch',
      '2026-02-01',
      ['UNIDADES_CONSERVACAO'],
    );

    expect(result).toEqual(['APA']);
    expect(fallbackSpy).toHaveBeenCalledWith(
      'landwatch',
      '2026-02-01',
      expect.objectContaining({
        keys: expect.arrayContaining(['sigla_categ']),
      }),
    );
  });

  it('uses UCS hit values as fallback labels when categories list is empty', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const items = (service as any).buildUcsItems([], new Set<string>(['APA']));

    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'APA',
          hit: true,
        }),
      ]),
    );
  });

  it('returns biomas for DETER preventive analysis detail', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-deter-1',
      carKey: 'CAR-1',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.DETER,
      analysisDocs: [],
      status: 'completed',
      farm: { name: 'Farm 1' },
      results: [
        {
          id: 'result-sicar',
          categoryCode: 'SICAR',
          datasetCode: 'CAR_MT',
          featureId: BigInt(1),
          geomId: BigInt(10),
          isSicar: true,
          sicarAreaM2: null,
          featureAreaM2: null,
          overlapAreaM2: null,
          overlapPctOfSicar: null,
        },
        {
          id: 'result-deter',
          categoryCode: 'DETER',
          datasetCode: 'DETER_MT',
          featureId: BigInt(2),
          geomId: BigInt(11),
          isSicar: false,
          sicarAreaM2: null,
          featureAreaM2: null,
          overlapAreaM2: null,
          overlapPctOfSicar: null,
        },
      ],
    });
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    jest
      .spyOn(service as any, 'fetchSicarCoordinates')
      .mockResolvedValue({ lat: -15.7, lng: -47.9 });
    jest.spyOn(service as any, 'fetchSicarMeta').mockResolvedValue({
      municipio: 'Brasilia',
      uf: 'DF',
      status: 'AT',
    });
    jest
      .spyOn(service as any, 'fetchBiomas')
      .mockResolvedValue(['Cerrado', 'Amazonia']);

    const detail = await service.getById('analysis-deter-1');

    expect(detail.analysisKind).toBe(AnalysisKind.DETER);
    expect(detail.biomas).toEqual(['Cerrado', 'Amazonia']);
  });

  it('exposes subjectType and radius for RADIUS analyses without SICAR meta lookup', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-radius-1',
      carKey: null,
      subjectType: 'RADIUS',
      radiusCenterLat: -15.7,
      radiusCenterLng: -47.9,
      radiusM: 5000,
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
      analysisDocs: [],
      status: 'completed',
      farm: null,
      results: [],
    });
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    jest.spyOn(service as any, 'fetchSicarCoordinates').mockResolvedValue(null);
    jest.spyOn(service as any, 'fetchBiomas').mockResolvedValue([]);
    const sicarMetaSpy = jest.spyOn(service as any, 'fetchSicarMeta');
    jest.spyOn(service as any, 'fetchDatasets').mockResolvedValue([]);
    jest
      .spyOn(service as any, 'fetchJustificationCoverage')
      .mockResolvedValue(new Map());
    jest.spyOn(service as any, 'fetchIndigenaPhases').mockResolvedValue([]);
    jest.spyOn(service as any, 'fetchUcsCategories').mockResolvedValue([]);
    jest
      .spyOn(service as any, 'fetchIndigenaPhaseHits')
      .mockResolvedValue(new Set());
    jest
      .spyOn(service as any, 'fetchUcsCategoryHits')
      .mockResolvedValue(new Set());

    const detail = await service.getById('analysis-radius-1');

    expect(detail.subjectType).toBe('RADIUS');
    expect(detail.radius).toEqual({ lat: -15.7, lng: -47.9, m: 5000 });
    expect(sicarMetaSpy).not.toHaveBeenCalled();
    expect(detail.municipio).toBeNull();
    expect(detail.uf).toBeNull();
    expect(detail.sicarStatus).toBeNull();
  });

  describe('public audience (Laudo técnico)', () => {
    const resultRow = (id: string, datasetCode: string, featureId: bigint) => ({
      id,
      categoryCode: 'PRODES',
      datasetCode,
      featureId,
      geomId: featureId,
      isSicar: false,
      snapshotDate: null,
      sicarAreaM2: null,
      featureAreaM2: '10',
      overlapAreaM2: '5',
      overlapPctOfSicar: '1',
    });

    function setup() {
      const prisma = makePrismaMock();
      const analysis = {
        id: 'analysis-laudo-1',
        carKey: null,
        subjectType: 'RADIUS',
        radiusCenterLat: -15.7,
        radiusCenterLng: -47.9,
        radiusM: 5000,
        analysisDate: new Date('2026-01-31'),
        analysisKind: AnalysisKind.STANDARD,
        analysisDocs: [],
        status: 'completed',
        farm: null,
        intersectionCount: 2,
        hasIntersections: true,
        publicRedactionEnabled: true,
        overlapSummary: {
          version: 2,
          subjectAreaM2: 10,
          items: { PRODES_HIDDEN: { overlapAreaM2: 5, overlapPct: 50 } },
          legend: { PRODES_HIDDEN: { overlapAreaM2: 5, overlapPct: 50 } },
          publicView: {
            items: { PRODES_SHOWN: { overlapAreaM2: 2, overlapPct: 20 } },
            legend: { PRODES_SHOWN: { overlapAreaM2: 2, overlapPct: 20 } },
          },
        },
        results: [
          resultRow('result-hidden', 'PRODES_HIDDEN', 1n),
          resultRow('result-shown', 'PRODES_SHOWN', 2n),
        ],
      };
      prisma.analysis.findUnique.mockResolvedValue(analysis);
      prisma.analysisAttachmentEffective.count.mockResolvedValue(1);
      prisma.$queryRaw.mockResolvedValue([
        {
          kind: 'result',
          result_id: 'result-hidden',
          dataset_code: 'PRODES_HIDDEN',
          feature_id: '1',
        },
      ]);
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );
      jest.spyOn(service as any, 'fetchDatasets').mockResolvedValue([
        {
          dataset_code: 'PRODES_HIDDEN',
          category_code: 'PRODES',
          description: null,
          is_spatial: true,
        },
        {
          dataset_code: 'PRODES_SHOWN',
          category_code: 'PRODES',
          description: null,
          is_spatial: true,
        },
      ]);
      const coverageSpy = jest
        .spyOn(service as any, 'fetchJustificationCoverage')
        .mockResolvedValue(new Map());
      jest.spyOn(service as any, 'fetchIndigenaPhases').mockResolvedValue([]);
      jest.spyOn(service as any, 'fetchUcsCategories').mockResolvedValue([]);
      jest
        .spyOn(service as any, 'fetchIndigenaPhaseHits')
        .mockResolvedValue(new Set());
      jest
        .spyOn(service as any, 'fetchUcsCategoryHits')
        .mockResolvedValue(new Set());
      return { service, coverageSpy };
    }

    const findItem = (detail: any, code: string) =>
      detail.datasetGroups
        .flatMap((group: any) => group.items)
        .find((item: any) => item.datasetCode === code);

    it('hides laudo-covered features from the public detail', async () => {
      const { service, coverageSpy } = setup();

      const detail: any = await service.getById('analysis-laudo-1', 'public');

      expect(detail.results.map((row: any) => row.id)).toEqual([
        'result-shown',
      ]);
      expect(detail.intersectionCount).toBe(1);
      expect(detail.hasIntersections).toBe(true);
      expect(findItem(detail, 'PRODES_HIDDEN').hit).toBe(false);
      expect(findItem(detail, 'PRODES_SHOWN').hit).toBe(true);
      expect(detail.legendOverlap).toEqual({ PRODES_SHOWN: 20 });
      expect(coverageSpy.mock.calls[0][3]?.resultIds).toEqual(
        new Set(['result-hidden']),
      );
    });

    it('keeps every feature in the internal detail', async () => {
      const { service, coverageSpy } = setup();

      const detail: any = await service.getById('analysis-laudo-1');

      expect(detail.results.map((row: any) => row.id)).toEqual([
        'result-hidden',
        'result-shown',
      ]);
      expect(detail.intersectionCount).toBe(2);
      expect(findItem(detail, 'PRODES_HIDDEN').hit).toBe(true);
      expect(detail.legendOverlap).toEqual({ PRODES_HIDDEN: 50 });
      expect(coverageSpy.mock.calls[0][3]).toBeNull();
    });

    it('does not fetch indigenous/UCS families the frozen list lacks', async () => {
      const { service } = setup();

      await service.getById('analysis-laudo-1');

      expect((service as any).fetchIndigenaPhases).not.toHaveBeenCalled();
      expect((service as any).fetchUcsCategories).not.toHaveBeenCalled();
      expect((service as any).fetchIndigenaPhaseHits).not.toHaveBeenCalled();
      expect((service as any).fetchUcsCategoryHits).not.toHaveBeenCalled();
    });

    it('still fetches indigenous/UCS families present in the frozen list', async () => {
      const { service } = setup();
      jest.spyOn(service as any, 'fetchDatasets').mockResolvedValue([
        {
          dataset_code: 'TI_FUNAI',
          category_code: 'INDIGENAS',
          description: null,
          is_spatial: true,
        },
        {
          dataset_code: 'UCS_X',
          category_code: 'UCS',
          description: null,
          is_spatial: true,
        },
      ]);

      await service.getById('analysis-laudo-1');

      expect((service as any).fetchIndigenaPhases).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        ['TI_FUNAI'],
      );
      expect((service as any).fetchUcsCategories).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        ['UCS_X'],
      );
    });

    it('reports the public overlap as pending until its public view exists', async () => {
      const { service } = setup();
      const { overlapSummary } = await (
        service as any
      ).prisma.analysis.findUnique();
      delete overlapSummary.publicView;

      const detail: any = await service.getById('analysis-laudo-1', 'public');

      expect(detail.overlapStatus).toBe('pending');
    });
  });

  it('applies stored overlap percentages to hit items only', () => {
    const prisma = makePrismaMock();
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => now,
    );

    const result = (service as any).applyOverlapSummary(
      [
        {
          title: 'Ambiental',
          items: [
            { datasetCode: 'PRODES_CERRADO_NB_2021', hit: true },
            { datasetCode: 'UCS_PARQUE_NACIONAL', hit: true },
            { datasetCode: 'PRODES_CERRADO_NB_2024', hit: false },
            { datasetCode: 'CADASTRO_EMPREGADORES', hit: true },
          ],
        },
      ],
      {
        version: 2,
        subjectAreaM2: 1000,
        legend: {},
        items: {
          PRODES_CERRADO_NB_2021: { overlapAreaM2: 120, overlapPct: 12 },
          UCS_PARQUE_NACIONAL: { overlapAreaM2: 1000, overlapPct: 100 },
          PRODES_CERRADO_NB_2024: { overlapAreaM2: 1, overlapPct: 0.1 },
        },
      },
    );

    expect(result[0].items).toEqual([
      {
        datasetCode: 'PRODES_CERRADO_NB_2021',
        hit: true,
        overlapAreaM2: 120,
        overlapPct: 12,
      },
      {
        datasetCode: 'UCS_PARQUE_NACIONAL',
        hit: true,
        overlapAreaM2: 1000,
        overlapPct: 100,
      },
      { datasetCode: 'PRODES_CERRADO_NB_2024', hit: false },
      { datasetCode: 'CADASTRO_EMPREGADORES', hit: true },
    ]);
  });

  it('reports overlapStatus pending until the overlap summary is stored', async () => {
    const prisma = makePrismaMock();
    const baseAnalysis = {
      id: 'analysis-radius-1',
      carKey: null,
      subjectType: 'RADIUS',
      radiusCenterLat: -15.7,
      radiusCenterLng: -47.9,
      radiusM: 5000,
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
      analysisDocs: [],
      status: 'completed',
      farm: null,
      results: [],
    };
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => now,
    );
    jest.spyOn(service as any, 'fetchDatasets').mockResolvedValue([]);
    jest
      .spyOn(service as any, 'fetchJustificationCoverage')
      .mockResolvedValue(new Map());
    jest.spyOn(service as any, 'fetchIndigenaPhases').mockResolvedValue([]);
    jest.spyOn(service as any, 'fetchUcsCategories').mockResolvedValue([]);
    jest
      .spyOn(service as any, 'fetchIndigenaPhaseHits')
      .mockResolvedValue(new Set());
    jest
      .spyOn(service as any, 'fetchUcsCategoryHits')
      .mockResolvedValue(new Set());

    prisma.analysis.findUnique.mockResolvedValueOnce({
      ...baseAnalysis,
      overlapSummary: null,
    });
    const pending = await service.getById('analysis-radius-1');
    expect(pending.overlapStatus).toBe('pending');
    expect(pending).not.toHaveProperty('overlapSummary');

    prisma.analysis.findUnique.mockResolvedValueOnce({
      ...baseAnalysis,
      overlapSummary: { version: 1, subjectAreaM2: 10, items: {} },
    });
    const outdated = await service.getById('analysis-radius-1');
    expect(outdated.overlapStatus).toBe('pending');
    expect(outdated.legendOverlap).toEqual({});

    prisma.analysis.findUnique.mockResolvedValueOnce({
      ...baseAnalysis,
      overlapSummary: {
        version: 2,
        subjectAreaM2: 10,
        items: {},
        legend: {
          PRODES_2020: { overlapAreaM2: 1, overlapPct: 10 },
          'UCS_parque x': { overlapAreaM2: 10, overlapPct: 100 },
        },
      },
    });
    const ready = await service.getById('analysis-radius-1');
    expect(ready.overlapStatus).toBe('ready');
    expect(ready.legendOverlap).toEqual({
      PRODES_2020: 10,
      'UCS_parque x': 100,
    });
    expect(ready).not.toHaveProperty('overlapSummary');
  });

  it('exposes the persisted subject geometry for GEOMETRY analyses', async () => {
    const prisma = makePrismaMock();
    prisma.analysis.findUnique.mockResolvedValue({
      id: 'analysis-geometry-1',
      carKey: null,
      subjectType: 'GEOMETRY',
      analysisDate: new Date('2026-01-31'),
      analysisKind: AnalysisKind.STANDARD,
      analysisDocs: [],
      status: 'completed',
      farm: { name: 'Fazendas KML' },
      results: [],
    });
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );
    jest.spyOn(service as any, 'fetchSubjectGeometry').mockResolvedValue({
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
    });
    jest.spyOn(service as any, 'fetchGeometryMetadata').mockResolvedValue({
      center: { lat: -21.95, lng: -49.15 },
      municipalities: [
        { municipio: 'Agudos', uf: 'SP' },
        { municipio: 'Bauru', uf: 'SP' },
      ],
    });
    jest.spyOn(service as any, 'fetchDatasets').mockResolvedValue([]);
    jest
      .spyOn(service as any, 'fetchJustificationCoverage')
      .mockResolvedValue(new Map());
    jest.spyOn(service as any, 'fetchIndigenaPhases').mockResolvedValue([]);
    jest.spyOn(service as any, 'fetchUcsCategories').mockResolvedValue([]);
    jest
      .spyOn(service as any, 'fetchIndigenaPhaseHits')
      .mockResolvedValue(new Set());
    jest
      .spyOn(service as any, 'fetchUcsCategoryHits')
      .mockResolvedValue(new Set());

    const detail = await service.getById('analysis-geometry-1');

    expect(detail.subjectType).toBe('GEOMETRY');
    expect(detail.subjectGeometry?.type).toBe('MultiPolygon');
    expect(detail.subjectGeometry?.coordinates[0]?.[0]?.[0]).toEqual([
      -49.2, -22,
    ]);
    expect(detail.geometryCenter).toEqual({ lat: -21.95, lng: -49.15 });
    expect(detail.municipalities).toEqual([
      { municipio: 'Agudos', uf: 'SP' },
      { municipio: 'Bauru', uf: 'SP' },
    ]);
    expect(detail.municipio).toBe('Agudos');
    expect(detail.uf).toBe('SP');
  });

  it('returns unique municipalities and an interior center for a geometry analysis', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw
      .mockResolvedValueOnce([{ lat: '-21.9501', lng: '-49.1502' }])
      .mockResolvedValueOnce([
        { pack_json: { municipio: 'Bauru', uf: 'SP' } },
        { pack_json: { municipio: 'Agudos', cod_estado: 'SP' } },
        { pack_json: { municipio: 'Bauru', uf: 'SP' } },
      ]);
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => now,
    );

    const metadata = await (service as any).fetchGeometryMetadata(
      'landwatch',
      'analysis-geometry-1',
      '2026-01-31',
    );

    expect(metadata).toEqual({
      center: { lat: -21.9501, lng: -49.1502 },
      municipalities: [
        { municipio: 'Agudos', uf: 'SP' },
        { municipio: 'Bauru', uf: 'SP' },
      ],
    });
    expect(prisma.$queryRaw.mock.calls[0][0].strings.join('')).toContain(
      'ST_PointOnSurface',
    );
  });

  it('returns subject geometry as canonical GeoJSON without PostGIS foreign members', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValue([
      {
        geom: JSON.stringify({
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
          crs: {
            type: 'name',
            properties: { name: 'EPSG:4674' },
          },
        }),
      },
    ]);
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => now,
    );

    await expect(
      (service as any).fetchSubjectGeometry('analysis-geometry-1'),
    ).resolves.toEqual({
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
    });
  });

  it('normalizes object-shaped PostGIS GeoJSON values as well', async () => {
    const prisma = makePrismaMock();
    prisma.$queryRaw.mockResolvedValue([
      {
        geom: {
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
          crs: { type: 'name', properties: { name: 'EPSG:4674' } },
        },
      },
    ]);
    const service = new AnalysisDetailService(
      prisma as any,
      { buildDocInfo: jest.fn() } as any,
      () => now,
    );

    await expect(
      (service as any).fetchSubjectGeometry('analysis-geometry-1'),
    ).resolves.toEqual({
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
    });
  });

  describe('biomas for every subject type', () => {
    function stubDetailFetchers(service: AnalysisDetailService) {
      jest.spyOn(service as any, 'fetchDatasets').mockResolvedValue([]);
      jest
        .spyOn(service as any, 'fetchJustificationCoverage')
        .mockResolvedValue(new Map());
      jest.spyOn(service as any, 'fetchIndigenaPhases').mockResolvedValue([]);
      jest.spyOn(service as any, 'fetchUcsCategories').mockResolvedValue([]);
      jest
        .spyOn(service as any, 'fetchIndigenaPhaseHits')
        .mockResolvedValue(new Set());
      jest
        .spyOn(service as any, 'fetchUcsCategoryHits')
        .mockResolvedValue(new Set());
    }

    it('fetches biomas for a RADIUS analysis using the radius subject', async () => {
      const prisma = makePrismaMock();
      prisma.analysis.findUnique.mockResolvedValue({
        id: 'analysis-radius-bioma',
        carKey: null,
        subjectType: 'RADIUS',
        radiusCenterLat: '-15.7',
        radiusCenterLng: '-47.9',
        radiusM: 5000,
        analysisDate: new Date('2026-01-31'),
        analysisKind: AnalysisKind.STANDARD,
        analysisDocs: [],
        status: 'completed',
        farm: null,
        results: [],
      });
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );
      stubDetailFetchers(service);
      const biomasSpy = jest
        .spyOn(service as any, 'fetchBiomas')
        .mockResolvedValue(['Cerrado']);

      const detail = await service.getById('analysis-radius-bioma');

      expect(biomasSpy).toHaveBeenCalledWith(
        'landwatch',
        { kind: 'radius', lat: -15.7, lng: -47.9, radiusM: 5000 },
        '2026-01-31',
      );
      expect(detail.biomas).toEqual(['Cerrado']);
    });

    it('fetches biomas for a GEOMETRY analysis using the stored subject geometry', async () => {
      const prisma = makePrismaMock();
      prisma.analysis.findUnique.mockResolvedValue({
        id: 'analysis-geometry-bioma',
        carKey: null,
        subjectType: 'GEOMETRY',
        analysisDate: new Date('2026-01-31'),
        analysisKind: AnalysisKind.STANDARD,
        analysisDocs: [],
        status: 'completed',
        farm: null,
        results: [],
      });
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );
      stubDetailFetchers(service);
      jest
        .spyOn(service as any, 'fetchSubjectGeometry')
        .mockResolvedValue(null);
      jest
        .spyOn(service as any, 'fetchGeometryMetadata')
        .mockResolvedValue({ center: null, municipalities: [] });
      const biomasSpy = jest
        .spyOn(service as any, 'fetchBiomas')
        .mockResolvedValue(['Mata Atlântica', 'Cerrado']);

      const detail = await service.getById('analysis-geometry-bioma');

      expect(biomasSpy).toHaveBeenCalledWith(
        'landwatch',
        { kind: 'geometry', analysisId: 'analysis-geometry-bioma' },
        '2026-01-31',
      );
      expect(detail.biomas).toEqual(['Mata Atlântica', 'Cerrado']);
    });

    it('keeps fetching biomas for CAR analyses by car key', async () => {
      const prisma = makePrismaMock();
      prisma.analysis.findUnique.mockResolvedValue({
        id: 'analysis-car-bioma',
        carKey: 'MT-123',
        subjectType: 'CAR',
        analysisDate: new Date('2026-01-31'),
        analysisKind: AnalysisKind.STANDARD,
        analysisDocs: [],
        status: 'completed',
        farm: null,
        results: [],
      });
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );
      stubDetailFetchers(service);
      jest
        .spyOn(service as any, 'fetchSicarCoordinates')
        .mockResolvedValue(null);
      const biomasSpy = jest
        .spyOn(service as any, 'fetchBiomas')
        .mockResolvedValue(['Amazônia']);

      const detail = await service.getById('analysis-car-bioma');

      expect(biomasSpy).toHaveBeenCalledWith(
        'landwatch',
        { kind: 'car', carKey: 'MT-123' },
        '2026-01-31',
      );
      expect(detail.biomas).toEqual(['Amazônia']);
    });

    function biomasQuery(prisma: ReturnType<typeof makePrismaMock>) {
      const query = prisma.$queryRaw.mock.calls[0][0] as {
        strings: string[];
        values: unknown[];
      };
      return { text: query.strings.join('?'), values: query.values };
    }

    it('intersects BIOMAS with the buffered radius circle in SIRGAS 2000', async () => {
      const prisma = makePrismaMock();
      prisma.$queryRaw.mockResolvedValue([
        { code: null, label: 'Cerrado' },
        { code: null, label: ' Cerrado ' },
        { code: 'AM', label: 'Amazônia' },
      ]);
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );

      const biomas = await (service as any).fetchBiomas(
        'landwatch',
        { kind: 'radius', lat: -15.7, lng: -47.9, radiusM: 5000 },
        '2026-01-31',
      );

      expect(biomas).toEqual(['Cerrado', 'Amazônia']);
      const { text, values } = biomasQuery(prisma);
      expect(text).toContain('ST_Buffer');
      expect(text).toContain('ST_MakePoint');
      expect(text).toContain('4674');
      expect(text).not.toContain('fn_sicar_feature_asof');
      expect(text).toContain("c.code = 'BIOMAS'");
      expect(text).toContain('ST_Intersects(subject.geom, s.geom)');
      expect(values).toEqual(
        expect.arrayContaining([-47.9, -15.7, 5000, '2026-01-31']),
      );
    });

    it('intersects BIOMAS with the stored analysis subject geometry', async () => {
      const prisma = makePrismaMock();
      prisma.$queryRaw.mockResolvedValue([{ code: null, label: 'Pampa' }]);
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );

      const biomas = await (service as any).fetchBiomas(
        'landwatch',
        { kind: 'geometry', analysisId: 'analysis-geometry-bioma' },
        '2026-01-31',
      );

      expect(biomas).toEqual(['Pampa']);
      const { text, values } = biomasQuery(prisma);
      expect(text).toContain('"app"."analysis_subject_geometry"');
      expect(text).toContain('4674');
      expect(text).not.toContain('fn_sicar_feature_asof');
      expect(text).toContain('ST_Intersects(subject.geom, s.geom)');
      expect(values).toEqual(
        expect.arrayContaining(['analysis-geometry-bioma', '2026-01-31']),
      );
    });

    it('intersects BIOMAS with the CAR geometry as of the analysis date', async () => {
      const prisma = makePrismaMock();
      prisma.$queryRaw.mockResolvedValue([{ code: null, label: 'Caatinga' }]);
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );

      const biomas = await (service as any).fetchBiomas(
        'landwatch',
        { kind: 'car', carKey: 'BA-1' },
        '2026-01-31',
      );

      expect(biomas).toEqual(['Caatinga']);
      const { text, values } = biomasQuery(prisma);
      expect(text).toContain('"landwatch"."fn_sicar_feature_asof"');
      expect(values).toEqual(expect.arrayContaining(['BA-1', '2026-01-31']));
    });

    it('returns no biomas without querying when the radius subject is incomplete', async () => {
      const prisma = makePrismaMock();
      prisma.analysis.findUnique.mockResolvedValue({
        id: 'analysis-radius-incomplete',
        carKey: null,
        subjectType: 'RADIUS',
        radiusCenterLat: null,
        radiusCenterLng: null,
        radiusM: null,
        analysisDate: new Date('2026-01-31'),
        analysisKind: AnalysisKind.STANDARD,
        analysisDocs: [],
        status: 'completed',
        farm: null,
        results: [],
      });
      const service = new AnalysisDetailService(
        prisma as any,
        { buildDocInfo: jest.fn() } as any,
        () => now,
      );
      stubDetailFetchers(service);
      const biomasSpy = jest.spyOn(service as any, 'fetchBiomas');

      const detail = await service.getById('analysis-radius-incomplete');

      expect(biomasSpy).not.toHaveBeenCalled();
      expect(detail.biomas).toEqual([]);
    });
  });

  it('keeps DETER dataset labels distinct by dataset code', () => {
    const prisma = makePrismaMock();
    const docInfo = { buildDocInfo: jest.fn() };
    const service = new AnalysisDetailService(
      prisma as any,
      docInfo as any,
      () => now,
    );

    const groups = (service as any).buildDeterDatasetGroups([
      { datasetCode: 'DETER-AMZ_ALLYEARS', categoryCode: 'DETER' },
      { datasetCode: 'DETER-CERRADO-NB_ALLYEARS', categoryCode: 'DETER' },
    ]);

    const labels = (groups[0]?.items ?? []).map(
      (item: { label?: string }) => item.label,
    );

    expect(labels).toEqual(
      expect.arrayContaining([
        'DETER-AMZ_ALLYEARS',
        'DETER-CERRADO-NB_ALLYEARS',
      ]),
    );
  });
});
