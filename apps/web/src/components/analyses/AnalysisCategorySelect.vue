<script setup lang="ts">
import { onMounted, ref } from "vue";
import { Info } from "lucide-vue-next";
import { Select as UiSelect } from "@/components/ui";
import { listAnalysisCategories, type AnalysisCategory } from "@/api/analysis-categories";

const props = defineProps<{ modelValue: string; id?: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();

const categories = ref<AnalysisCategory[]>([]);
const loadError = ref("");

// Mirrors the API rule resolver: CAR/SICAR and BIOMAS are always used, DETER never.
function describeDatasets(category: AnalysisCategory): string[] {
  const lines = [...category.rules]
    .sort((a, b) => a.familyCode.localeCompare(b.familyCode))
    .map((rule) => (rule.minYear ? `${rule.familyCode} (desde ${rule.minYear})` : rule.familyCode));
  if (category.includeAllFamilies) {
    lines.unshift(
      category.allFamiliesMinYear
        ? `Todos os datasets desde ${category.allFamiliesMinYear}`
        : "Todos os datasets, todos os anos",
    );
  }
  lines.push("CAR e Biomas (sempre)");
  return lines;
}

onMounted(async () => {
  try {
    categories.value = await listAnalysisCategories();
    if (!props.modelValue) {
      const fallback = categories.value.find((c) => c.isDefault) ?? categories.value[0];
      if (fallback) emit("update:modelValue", fallback.id);
    }
  } catch {
    // Without a category the API uses the default one (Tier 1).
    loadError.value = "Não foi possível carregar as categorias; a categoria padrão será usada.";
  }
});
</script>

<template>
  <div class="grid gap-1">
    <div class="flex items-center gap-2">
      <UiSelect
        :id="props.id"
        :model-value="props.modelValue"
        class="flex-1"
        data-testid="analysis-category-select"
        @update:model-value="emit('update:modelValue', $event)"
      >
        <option v-for="category in categories" :key="category.id" :value="category.id">
          {{ category.name }}
        </option>
      </UiSelect>
      <div v-if="categories.length" class="group relative">
        <button
          type="button"
          class="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Datasets usados por cada categoria"
          data-testid="analysis-category-info"
        >
          <Info class="h-4 w-4" />
        </button>
        <div
          role="tooltip"
          class="invisible absolute right-0 top-full z-50 mt-1 max-h-96 w-80 overflow-y-auto rounded-md border bg-popover p-3 text-xs text-popover-foreground shadow-md group-focus-within:visible group-hover:visible"
          data-testid="analysis-category-tooltip"
        >
          <div v-for="category in categories" :key="category.id" class="mb-2 last:mb-0">
            <div class="font-semibold">{{ category.name }}</div>
            <ul class="mt-0.5 list-disc pl-4 text-muted-foreground">
              <li v-for="line in describeDatasets(category)" :key="line">{{ line }}</li>
            </ul>
          </div>
          <div class="mt-2 border-t pt-2 text-muted-foreground">DETER não entra em nenhuma categoria.</div>
        </div>
      </div>
    </div>
    <div v-if="loadError" class="text-xs text-muted-foreground">{{ loadError }}</div>
  </div>
</template>
