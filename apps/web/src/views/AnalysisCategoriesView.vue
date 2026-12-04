<template>
  <div class="flex h-full min-h-0 flex-col gap-4 overflow-auto p-4 md:p-6">
    <RouterLink to="/admin" class="text-sm text-primary hover:underline">← Admin</RouterLink>
    <div class="flex items-center justify-between gap-2">
      <div>
        <h1 class="text-lg font-semibold">Categorias de análise</h1>
        <p class="text-sm text-muted-foreground">
          Cada categoria define quais datasets uma análise consulta. Mudanças valem só para análises novas.
        </p>
      </div>
      <UiButton data-testid="new-category" :disabled="loading" @click="openModal(null)">Nova categoria</UiButton>
    </div>

    <div v-if="loadError" class="flex items-center gap-2 text-sm text-red-500" data-testid="load-error">
      {{ loadError }}
      <UiButton variant="outline" size="sm" data-testid="retry-load" @click="load">Tentar novamente</UiButton>
    </div>
    <div v-else-if="loading" class="text-sm text-muted-foreground">Carregando...</div>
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
          <UiInput v-model="name" data-testid="category-name" maxlength="80" :disabled="editing?.isSystem" />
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
              <option v-for="year in yearOptions(allYears, allFamiliesMinYearText)" :key="year" :value="String(year)">{{ year }}</option>
            </UiSelect>
          </label>
        </div>

        <div v-if="unknownFamilies.length" class="text-xs text-amber-600" data-testid="unknown-families">
          Famílias fora do catálogo serão removidas ao salvar: {{ unknownFamilies.join(", ") }}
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
                  :checked="entry(family.familyCode).selected"
                  type="checkbox"
                  :data-testid="`family-${family.familyCode}`"
                  @change="setSelected(family.familyCode, ($event.target as HTMLInputElement).checked)"
                />
                {{ family.familyCode }}
              </label>
              <template v-if="family.years.length && entry(family.familyCode).selected">
                <span class="text-xs text-muted-foreground">a partir de</span>
                <UiSelect
                  :model-value="String(entry(family.familyCode).minYear ?? '')"
                  class="w-32"
                  @update:model-value="setMinYear(family.familyCode, $event)"
                >
                  <option value="">Todos os anos</option>
                  <option
                    v-for="year in yearOptions(family.years, entry(family.familyCode).minYear)"
                    :key="year"
                    :value="String(year)"
                  >
                    {{ year }}
                  </option>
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
import { computed, onMounted, ref, watch } from "vue";
import { RouterLink } from "vue-router";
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
const loadError = ref("");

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

const unknownFamilies = computed(() => {
  const known = new Set(families.value.map((family) => family.familyCode));
  return (editing.value?.rules ?? []).map((rule) => rule.familyCode).filter((code) => !known.has(code));
});

function entry(code: string) {
  return selection.value[code] ?? { selected: false, minYear: null };
}

function setSelected(code: string, selected: boolean) {
  selection.value = { ...selection.value, [code]: { ...entry(code), selected } };
}

function setMinYear(code: string, value: string) {
  selection.value = { ...selection.value, [code]: { ...entry(code), minYear: value ? Number(value) : null } };
}

function yearOptions(years: number[], current: number | string | null) {
  const value = current === null || current === "" ? null : Number(current);
  if (value === null || Number.isNaN(value) || years.includes(value)) return years;
  return [...years, value].sort((a, b) => a - b);
}

// Families can arrive after the modal opened; keep what the user already chose.
watch(families, (list) => {
  if (!modalOpen.value) return;
  selection.value = { ...selectionFromCategory(list, editing.value), ...selection.value };
});

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    [categories.value, families.value] = await Promise.all([
      listAdminAnalysisCategories(),
      listDatasetFamilies(),
    ]);
  } catch {
    loadError.value = "Não foi possível carregar as categorias.";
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
  if (trimmed.length < 2 || trimmed.length > 80) {
    formError.value = "Informe um nome com 2 a 80 caracteres.";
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
  let saved = false;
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
    saved = true;
  } catch (err: any) {
    formError.value =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao salvar a categoria.";
  } finally {
    saving.value = false;
  }
  if (saved) await load();
}

onMounted(load);
</script>
