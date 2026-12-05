import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import AnalysisCategorySelect from "@/components/analyses/AnalysisCategorySelect.vue";
import { listAnalysisCategories } from "@/api/analysis-categories";

vi.mock("@/api/analysis-categories", () => ({ listAnalysisCategories: vi.fn() }));

const category = (id: string, name: string, isDefault = false) => ({
  id,
  code: name.toUpperCase(),
  name,
  isDefault,
  isSystem: true,
  isActive: true,
  includeAllFamilies: false,
  allFamiliesMinYear: null,
  rules: [],
});

describe("AnalysisCategorySelect", () => {
  it("preselects the default category", async () => {
    (listAnalysisCategories as ReturnType<typeof vi.fn>).mockResolvedValue([
      category("c-full", "Completa"),
      category("c-tier1", "Tier 1", true),
    ]);
    const wrapper = mount(AnalysisCategorySelect, { props: { modelValue: "" } });
    await flushPromises();

    expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["c-tier1"]);
    expect(wrapper.findAll("option").map((o) => o.text())).toEqual(["Completa", "Tier 1"]);
  });

  it("lists the datasets of every category in the info tooltip", async () => {
    (listAnalysisCategories as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        ...category("c-tier1", "Tier 1", true),
        rules: [
          { familyCode: "PRODES_CERRADO_NB", minYear: 2020 },
          { familyCode: "UCS", minYear: null },
        ],
      },
      { ...category("c-amz", "Amazônia"), includeAllFamilies: true, allFamiliesMinYear: 2008 },
    ]);
    const wrapper = mount(AnalysisCategorySelect, { props: { modelValue: "" } });
    await flushPromises();

    const tooltip = wrapper.get('[data-testid="analysis-category-tooltip"]');
    expect(tooltip.text()).toContain("Tier 1");
    expect(tooltip.text()).toContain("PRODES_CERRADO_NB (desde 2020)");
    expect(tooltip.text()).toContain("UCS");
    expect(tooltip.text()).toContain("Amazônia");
    expect(tooltip.text()).toContain("Todos os datasets desde 2008");
    expect(tooltip.text()).toContain("CAR e Biomas (sempre)");
  });

  it("keeps working when categories cannot be loaded", async () => {
    (listAnalysisCategories as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("x"));
    const wrapper = mount(AnalysisCategorySelect, { props: { modelValue: "" } });
    await flushPromises();

    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    expect(wrapper.text()).toContain("categoria padrão será usada");
  });
});
