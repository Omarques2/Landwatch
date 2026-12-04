import { AnalysisKind } from '@prisma/client';

// Doc (CPF/CNPJ) matches are computed when the analysis is opened; keep only
// those from datasets the analysis was run against.
export function scopeDocMatchesToDatasets<T extends { dataset_code: string }>(
  matches: T[],
  datasets: Array<{ dataset_code: string }>,
  analysisKind: AnalysisKind,
): T[] {
  if (analysisKind === AnalysisKind.DETER) return matches;
  const codes = new Set(datasets.map((row) => row.dataset_code));
  return matches.filter((row) => codes.has(row.dataset_code));
}
