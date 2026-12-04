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
    datasetId: datasetCode,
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

  it('treats implausible years as non-annual', () => {
    expect(parseDatasetFamily('X_0001')).toEqual({
      familyCode: 'X_0001',
      year: null,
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

  it('keeps every year when includeAllFamilies has no minimum year', () => {
    const selected = selectProfileDatasets(
      { includeAllFamilies: true, allFamiliesMinYear: null },
      [],
      CATALOG,
    );
    expect(codes(selected)).toContain('PRODES_PAMPA_NB_2000');
  });

  it('keeps all years of an annual family whose rule has no minimum year', () => {
    const selected = selectProfileDatasets(
      { includeAllFamilies: false, allFamiliesMinYear: null },
      [{ familyCode: 'PRODES_CERRADO_NB', minYear: null }],
      CATALOG,
    );
    expect(codes(selected)).toEqual([
      'CAR_MT',
      'BIOMAS',
      'PRODES_CERRADO_NB_2010',
      'PRODES_CERRADO_NB_2021',
    ]);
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
