import { http } from "@/api/http";
import { unwrapData, type ApiEnvelope } from "@/api/envelope";

export type AnalysisCategoryRule = { familyCode: string; minYear: number | null };

export type AnalysisCategory = {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
  isSystem: boolean;
  isActive: boolean;
  includeAllFamilies: boolean;
  allFamiliesMinYear: number | null;
  rules: AnalysisCategoryRule[];
};

export type DatasetFamily = {
  familyCode: string;
  categoryCode: string;
  years: number[];
  datasetCount: number;
};

export type AnalysisCategoryInput = {
  name?: string;
  includeAllFamilies?: boolean;
  allFamiliesMinYear?: number | null;
  rules?: AnalysisCategoryRule[];
  isActive?: boolean;
};

export async function listAnalysisCategories(): Promise<AnalysisCategory[]> {
  const res = await http.get<ApiEnvelope<AnalysisCategory[]>>("/v1/analysis-categories");
  return unwrapData(res.data);
}

export async function listAdminAnalysisCategories(): Promise<AnalysisCategory[]> {
  const res = await http.get<ApiEnvelope<AnalysisCategory[]>>("/v1/admin/analysis-categories");
  return unwrapData(res.data);
}

export async function listDatasetFamilies(): Promise<DatasetFamily[]> {
  const res = await http.get<ApiEnvelope<DatasetFamily[]>>("/v1/admin/analysis-categories/families");
  return unwrapData(res.data);
}

export async function createAnalysisCategory(input: AnalysisCategoryInput): Promise<AnalysisCategory> {
  const res = await http.post<ApiEnvelope<AnalysisCategory>>("/v1/admin/analysis-categories", input);
  return unwrapData(res.data);
}

export async function updateAnalysisCategory(id: string, input: AnalysisCategoryInput): Promise<AnalysisCategory> {
  const res = await http.patch<ApiEnvelope<AnalysisCategory>>(`/v1/admin/analysis-categories/${id}`, input);
  return unwrapData(res.data);
}
