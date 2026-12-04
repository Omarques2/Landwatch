import type { AnalysisCategoryRule, DatasetFamily } from "@/api/analysis-categories";

export type FamilySelection = Record<string, { selected: boolean; minYear: number | null }>;

export function selectionFromCategory(
  families: DatasetFamily[],
  category: { rules: AnalysisCategoryRule[] } | null,
): FamilySelection {
  const rules = new Map((category?.rules ?? []).map((rule) => [rule.familyCode, rule]));
  const selection: FamilySelection = {};
  for (const family of families) {
    const rule = rules.get(family.familyCode);
    selection[family.familyCode] = {
      selected: Boolean(rule),
      minYear: rule?.minYear ?? family.years[0] ?? null,
    };
  }
  return selection;
}

export function rulesFromSelection(
  families: DatasetFamily[],
  selection: FamilySelection,
): AnalysisCategoryRule[] {
  return families
    .filter((family) => selection[family.familyCode]?.selected)
    .map((family) => ({
      familyCode: family.familyCode,
      minYear: family.years.length ? (selection[family.familyCode]?.minYear ?? null) : null,
    }));
}

export function groupFamilies(
  families: DatasetFamily[],
): Array<{ categoryCode: string; families: DatasetFamily[] }> {
  const groups = new Map<string, DatasetFamily[]>();
  for (const family of families) {
    groups.set(family.categoryCode, [...(groups.get(family.categoryCode) ?? []), family]);
  }
  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([categoryCode, items]) => ({ categoryCode, families: items }));
}
