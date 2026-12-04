<script setup lang="ts">
import { onMounted, ref } from "vue";
import { Select as UiSelect } from "@/components/ui";
import { listAnalysisCategories, type AnalysisCategory } from "@/api/analysis-categories";

const props = defineProps<{ modelValue: string; id?: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();

const categories = ref<AnalysisCategory[]>([]);
const loadError = ref("");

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
    <UiSelect
      :id="props.id"
      :model-value="props.modelValue"
      data-testid="analysis-category-select"
      @update:model-value="emit('update:modelValue', $event)"
    >
      <option v-for="category in categories" :key="category.id" :value="category.id">
        {{ category.name }}
      </option>
    </UiSelect>
    <div v-if="loadError" class="text-xs text-muted-foreground">{{ loadError }}</div>
  </div>
</template>
