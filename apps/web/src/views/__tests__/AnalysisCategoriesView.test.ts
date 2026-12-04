import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AnalysisCategoriesView from "@/views/AnalysisCategoriesView.vue";
import {
  createAnalysisCategory,
  listAdminAnalysisCategories,
  listDatasetFamilies,
} from "@/api/analysis-categories";

vi.mock("@/api/analysis-categories", () => ({
  listAdminAnalysisCategories: vi.fn(),
  listDatasetFamilies: vi.fn(),
  createAnalysisCategory: vi.fn(),
  updateAnalysisCategory: vi.fn(),
}));

vi.mock("@/components/ui", () => ({
  Button: {
    props: ["disabled"],
    emits: ["click"],
    template: `<button :disabled="disabled" @click="$emit('click')"><slot /></button>`,
  },
  Dialog: { props: ["open"], emits: ["close"], template: `<div v-if="open"><slot /></div>` },
  Input: {
    props: ["modelValue", "disabled"],
    emits: ["update:modelValue"],
    template: `<input :value="modelValue" :disabled="disabled" @input="$emit('update:modelValue', $event.target.value)" />`,
  },
  Select: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)"><slot /></select>`,
  },
  useToast: () => ({ push: vi.fn() }),
}));

const mountOpts = { global: { stubs: { RouterLink: RouterLinkStub } } };

describe("AnalysisCategoriesView", () => {
  beforeEach(() => {
    (listAdminAnalysisCategories as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "c-tier1",
        code: "TIER_1",
        name: "Tier 1",
        isDefault: true,
        isSystem: true,
        isActive: true,
        includeAllFamilies: false,
        allFamiliesMinYear: null,
        rules: [],
      },
    ]);
    (listDatasetFamilies as ReturnType<typeof vi.fn>).mockResolvedValue([
      { familyCode: "PRODES_CERRADO_NB", categoryCode: "PRODES", years: [2010, 2021], datasetCount: 2 },
      { familyCode: "UNIDADES_CONSERVACAO", categoryCode: "UCS", years: [], datasetCount: 1 },
    ]);
    (createAnalysisCategory as ReturnType<typeof vi.fn>).mockResolvedValue({});
  });

  it("lists categories with their badges", async () => {
    const wrapper = mount(AnalysisCategoriesView, mountOpts);
    await flushPromises();
    expect(wrapper.text()).toContain("Tier 1");
    expect(wrapper.text()).toContain("Padrão");
  });

  it("creates a category from the modal", async () => {
    const wrapper = mount(AnalysisCategoriesView, mountOpts);
    await flushPromises();

    await wrapper.get('[data-testid="new-category"]').trigger("click");
    await wrapper.get('[data-testid="category-name"]').setValue("Só UCs");
    await wrapper.get('[data-testid="family-UNIDADES_CONSERVACAO"]').setValue(true);
    await wrapper.get('[data-testid="save-category"]').trigger("click");
    await flushPromises();

    expect(createAnalysisCategory).toHaveBeenCalledWith({
      name: "Só UCs",
      includeAllFamilies: false,
      allFamiliesMinYear: null,
      rules: [{ familyCode: "UNIDADES_CONSERVACAO", minYear: null }],
    });
  });

  it("does not crash when the modal is opened before the load resolves", async () => {
    let resolveFamilies!: (value: unknown) => void;
    (listDatasetFamilies as ReturnType<typeof vi.fn>).mockReturnValue(
      new Promise((resolve) => {
        resolveFamilies = resolve;
      }),
    );
    const wrapper = mount(AnalysisCategoriesView, mountOpts);
    await flushPromises();
    expect(wrapper.get('[data-testid="new-category"]').attributes("disabled")).toBeDefined();
    await wrapper.get('[data-testid="new-category"]').trigger("click");

    resolveFamilies([
      { familyCode: "UNIDADES_CONSERVACAO", categoryCode: "UCS", years: [], datasetCount: 1 },
    ]);
    await flushPromises();
    await wrapper.get('[data-testid="new-category"]').trigger("click");
    expect(wrapper.find('[data-testid="family-UNIDADES_CONSERVACAO"]').exists()).toBe(true);
  });

  it("shows a retry button when loading fails", async () => {
    (listAdminAnalysisCategories as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("x"));
    const wrapper = mount(AnalysisCategoriesView, mountOpts);
    await flushPromises();
    expect(wrapper.get('[data-testid="load-error"]').text()).toContain("Não foi possível");

    await wrapper.get('[data-testid="retry-load"]').trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="load-error"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("Tier 1");
  });

  it("warns about rules whose family is not in the catalog", async () => {
    (listAdminAnalysisCategories as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "c-x", code: "X", name: "X cat", isDefault: false, isSystem: false, isActive: true,
        includeAllFamilies: false, allFamiliesMinYear: null,
        rules: [{ familyCode: "OLD_FAMILY", minYear: null }],
      },
    ]);
    const wrapper = mount(AnalysisCategoriesView, mountOpts);
    await flushPromises();
    await wrapper.findAll("button").find((b) => b.text() === "Editar")!.trigger("click");
    expect(wrapper.get('[data-testid="unknown-families"]').text()).toContain("OLD_FAMILY");
  });
});
