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

const ANNUAL_CODE = /^(.*)_((?:19|20)\d{2})$/;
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
    .map((family) => ({
      ...family,
      years: [...family.years].sort((a, b) => a - b),
    }))
    .sort(
      (a, b) =>
        a.categoryCode.localeCompare(b.categoryCode) ||
        a.familyCode.localeCompare(b.familyCode),
    );
}
