<template>
  <div class="flex h-full min-h-0 flex-col gap-4 overflow-auto p-4 md:p-6">
    <div class="flex items-center justify-between gap-2">
      <div>
        <h1 class="text-lg font-semibold">Categorias de análise</h1>
        <p class="text-sm text-muted-foreground">
          Cada categoria define quais datasets uma análise consulta. Mudanças valem só para análises novas.
        </p>
      </div>
      <UiButton data-testid="new-category" @click="openModal(null)">Nova categoria</UiButton>
    </div>

    <div v-if="loading" class="text-sm text-muted-foreground">Carregando...</div>
    <div v-else class="grid gap-2">
      <div
        v-for="category in categories"
        :key="category.id"
        class="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3"
      >
        <div class="grid gap-1">
          <div class="flex flex-wrap items-center gap-2 font-medium">
            {{ category.name }}
            <span v-if="category.isDefault" class="rounded-full bg-emerald-100 px-2 text-xs text-emerald-800">Padrão</span>
            <span v-if="category.isSystem" class="rounded-full bg-muted px-2 text-xs">Sistema</span>
            <span v-if="!category.isActive" class="rounded-full bg-red-100 px-2 text-xs text-red-800">Inativa</span>
          </div>
          <div class="text-xs text-muted-foreground">{{ summary(category) }}</div>
        </div>
        <UiButton variant="outline" size="sm" @click="openModal(category)">Editar</UiButton>
      </div>
    </div>

    <UiDialog :open="modalOpen" max-width-class="max-w-2xl" @close="modalOpen = false">
      <div class="grid max-h-[80vh] gap-4 overflow-auto p-5">
        <h2 class="text-base font-semibold">{{ editing ? "Editar categoria" : "Nova categoria" }}</h2>

        <label class="grid gap-1 text-sm">
          Nome
          <UiInput v-model="name" data-testid="category-name" :disabled="editing?.isSystem" />
        </label>

        <label v-if="editing && !editing.isSystem" class="flex items-center gap-2 text-sm">
          <input v-model="isActive" type="checkbox" />
          Ativa
        </label>

        <div class="grid gap-2 rounded-xl border border-border p-3">
          <label class="flex items-center gap-2 text-sm">
            <input v-model="includeAllFamilies" type="checkbox" data-testid="include-all" />
            Incluir todas as famílias, inclusive as que forem criadas no futuro
          </label>
          <label v-if="includeAllFamilies" class="flex items-center gap-2 text-sm">
            Bases anuais a partir de
            <UiSelect v-model="allFamiliesMinYearText" class="w-32">
              <option value="">todos os anos</option>
              <option v-for="year in allYears" :key="year" :value="String(year)">{{ year }}</option>
            </UiSelect>
          </label>
        </div>

        <div class="grid gap-3">
          <div class="text-sm font-medium">
            {{ includeAllFamilies ? "Exceções por família (opcional)" : "Famílias incluídas" }}
          </div>
          <div v-for="group in groups" :key="group.categoryCode" class="grid gap-1">
            <div class="text-xs font-semibold uppercase text-muted-foreground">{{ group.categoryCode }}</div>
            <div
              v-for="family in group.families"
              :key="family.familyCode"
              class="flex flex-wrap items-center gap-2 text-sm"
            >
              <label class="flex items-center gap-2">
                <input
                  v-model="selection[family.familyCode]!.selected"
                  type="checkbox"
                  :data-testid="`family-${family.familyCode}`"
                />
                {{ family.familyCode }}
              </label>
              <template v-if="family.years.length && selection[family.familyCode]!.selected">
                <span class="text-xs text-muted-foreground">a partir de</span>
                <UiSelect
                  :model-value="String(selection[family.familyCode]!.minYear ?? '')"
                  class="w-28"
                  @update:model-value="selection[family.familyCode]!.minYear = $event ? Number($event) : null"
                >
                  <option v-for="year in family.years" :key="year" :value="String(year)">{{ year }}</option>
                </UiSelect>
              </template>
            </div>
          </div>
        </div>

        <div v-if="formError" class="text-xs text-red-500">{{ formError }}</div>
        <div class="flex justify-end gap-2">
          <UiButton variant="outline" @click="modalOpen = false">Cancelar</UiButton>
          <UiButton data-testid="save-category" :disabled="saving" @click="save">Salvar</UiButton>
        </div>
      </div>
    </UiDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { Button as UiButton, Dialog as UiDialog, Input as UiInput, Select as UiSelect, useToast } from "@/components/ui";
import {
  createAnalysisCategory,
  listAdminAnalysisCategories,
  listDatasetFamilies,
  updateAnalysisCategory,
  type AnalysisCategory,
  type DatasetFamily,
} from "@/api/analysis-categories";
import {
  groupFamilies,
  rulesFromSelection,
  selectionFromCategory,
  type FamilySelection,
} from "@/features/analysis-categories/category-form";

const toast = useToast();
const categories = ref<AnalysisCategory[]>([]);
const families = ref<DatasetFamily[]>([]);
const loading = ref(true);

const modalOpen = ref(false);
const editing = ref<AnalysisCategory | null>(null);
const name = ref("");
const isActive = ref(true);
const includeAllFamilies = ref(false);
const allFamiliesMinYearText = ref("");
const selection = ref<FamilySelection>({});
const formError = ref("");
const saving = ref(false);

const groups = computed(() => groupFamilies(families.value));
const allYears = computed(() =>
  Array.from(new Set(families.value.flatMap((family) => family.years))).sort((a, b) => a - b),
);

function summary(category: AnalysisCategory) {
  if (category.includeAllFamilies) {
    return category.allFamiliesMinYear
      ? `Todas as famílias, bases anuais desde ${category.allFamiliesMinYear}`
      : "Todas as famílias";
  }
  return `${category.rules.length} família(s)`;
}

async function load() {
  loading.value = true;
  try {
    [categories.value, families.value] = await Promise.all([
      listAdminAnalysisCategories(),
      listDatasetFamilies(),
    ]);
  } finally {
    loading.value = false;
  }
}

function openModal(category: AnalysisCategory | null) {
  editing.value = category;
  name.value = category?.name ?? "";
  isActive.value = category?.isActive ?? true;
  includeAllFamilies.value = category?.includeAllFamilies ?? false;
  allFamiliesMinYearText.value = category?.allFamiliesMinYear ? String(category.allFamiliesMinYear) : "";
  selection.value = selectionFromCategory(families.value, category);
  formError.value = "";
  modalOpen.value = true;
}

async function save() {
  const trimmed = name.value.trim();
  const rules = rulesFromSelection(families.value, selection.value);
  if (trimmed.length < 2) {
    formError.value = "Informe um nome com ao menos 2 caracteres.";
    return;
  }
  if (!includeAllFamilies.value && rules.length === 0) {
    formError.value = "Selecione ao menos uma família.";
    return;
  }
  const payload = {
    includeAllFamilies: includeAllFamilies.value,
    allFamiliesMinYear: includeAllFamilies.value && allFamiliesMinYearText.value
      ? Number(allFamiliesMinYearText.value)
      : null,
    rules,
  };
  saving.value = true;
  formError.value = "";
  try {
    if (editing.value) {
      await updateAnalysisCategory(editing.value.id, {
        ...payload,
        ...(editing.value.isSystem ? {} : { name: trimmed, isActive: isActive.value }),
      });
    } else {
      await createAnalysisCategory({ name: trimmed, ...payload });
    }
    modalOpen.value = false;
    toast.push({ kind: "success", title: "Categoria salva" });
    await load();
  } catch (err: any) {
    formError.value =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao salvar a categoria.";
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>
