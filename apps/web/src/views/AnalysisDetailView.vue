<template>
  <div
    class="analysis-report-root relative mx-auto flex max-w-6xl flex-col gap-6 px-4 py-4 sm:px-6 sm:py-6 overflow-hidden"
  >
    <div class="relative z-10">
      <header class="screen-only flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="text-2xl font-semibold">{{ pageTitle }}</div>
          <div v-if="isLoading" class="mt-2 space-y-2">
            <div class="h-4 w-72 animate-pulse rounded-full bg-muted"></div>
            <div class="h-3 w-52 animate-pulse rounded-full bg-muted"></div>
          </div>
          <div v-else-if="loadError" class="mt-2 text-sm text-destructive">
            {{ loadError }}
          </div>
          <div v-else class="text-sm text-muted-foreground">
            <span>Estabelecimento {{ displayFarmName }}</span>
            <template v-if="analysis?.sicarStatus">
              <span class="mx-1 text-muted-foreground/70">-</span>
              <span
                class="inline-flex items-center gap-2 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                :class="sicarStatusOk ? 'bg-emerald-500/15 text-emerald-700' : 'bg-destructive/15 text-destructive'"
              >
                {{ sicarBadgeText }}
                <span class="text-[10px]">{{ sicarStatusOk ? "✓" : "!" }}</span>
              </span>
            </template>
          </div>
          <div v-if="!isLoading && docInfos.length" class="mt-1 flex flex-col gap-2 text-xs text-muted-foreground">
            <div v-for="info in docInfos" :key="docKey(info)" class="flex items-center gap-2">
              <span class="whitespace-nowrap">{{ docPrefix(info) }}</span>
              <span
                class="inline-flex items-center gap-2 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                :class="
                  docBadgeOk(info)
                    ? 'border-emerald-300 text-emerald-700 bg-emerald-500/5'
                    : 'border-destructive/50 text-destructive bg-destructive/5'
                "
              >
                {{ docBadgeText(info) }}
                <span class="text-[10px]">{{ docBadgeOk(info) ? "✓" : "!" }}</span>
              </span>
              <div v-if="docFlagBadges(info).length" class="flex items-center gap-1">
                <span
                  v-for="flag in docFlagBadges(info)"
                  :key="flag"
                  class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap border-destructive/50 bg-destructive/5 text-destructive"
                >
                  {{ flag }}
                  <span class="text-[10px]">!</span>
                </span>
              </div>
            </div>
          </div>
          <div
            v-if="!isLoading && isPreventiveDeter"
            class="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            Análise preventiva DETER. Esta visão é voltada para prevenção e não substitui a análise socioambiental
            completa.
          </div>
        </div>
        <div class="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          <span
            v-if="analysis?.orgName"
            data-testid="analysis-owner-org-badge"
            class="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700"
            :title="`Organização proprietária: ${analysis.orgName}`"
          >
            {{ analysis.orgName }}
          </span>
          <UiButton variant="outline" size="sm" @click="loadAnalysis">Atualizar</UiButton>
          <UiButton v-if="hasAnalysisAttachments" variant="outline" size="sm" @click="openAttachmentsModal">
            Anexos
          </UiButton>
          <UiButton variant="outline" size="sm" :disabled="!canDownloadGeoJson" @click="downloadGeoJson">
            Baixar GeoJSON
          </UiButton>
          <UiButton
            size="sm"
            :disabled="!canDownloadPdf || pdfDownloading"
            :class="!canDownloadPdf || pdfDownloading ? 'opacity-50' : ''"
            @click="downloadPdf"
          >
            {{ pdfDownloading ? "Gerando PDF..." : "Baixar PDF" }}
          </UiButton>
          <UiButton v-if="hasAnalysisAttachments" variant="outline" size="sm" @click="downloadAnalysisAttachmentsZip">
            Baixar ZIP anexos
          </UiButton>
        </div>
      </header>

      <section class="report-card rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm">
        <div class="text-lg font-semibold">{{ mapSectionTitle }}</div>
        <div v-if="displayStatus && displayStatus !== 'completed'" class="mt-2 text-sm text-muted-foreground">
          Status: {{ statusLabel(displayStatus) }}
        </div>
        <div v-if="showMetaSkeleton" class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div class="h-4 w-36 animate-pulse rounded-full bg-muted"></div>
          <div class="h-4 w-44 animate-pulse rounded-full bg-muted"></div>
          <div class="h-4 w-32 animate-pulse rounded-full bg-muted"></div>
          <div class="h-4 w-28 animate-pulse rounded-full bg-muted"></div>
        </div>
        <div v-else class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><span class="font-semibold">Data:</span> {{ formatDate(analysis?.analysisDate) }}</div>
          <div v-if="analysis?.profileName">
            <span class="font-semibold">Categoria:</span> {{ analysis.profileName }}
          </div>
          <div>
            <span class="font-semibold">{{ isGeometryAnalysis ? "Municípios:" : "Município:" }}</span>
            {{
              isGeometryAnalysis
                ? formatMunicipalities(analysis?.municipalities)
                : formatMunicipio(analysis?.municipio, analysis?.uf)
            }}
          </div>
          <div>
            <span class="font-semibold">Bioma(s):</span>
            {{ formatBiomas(analysis?.biomas) }}
          </div>
          <div>
            <span class="font-semibold">Interseções:</span> {{ analysis?.intersectionCount ?? 0 }}
            <template v-if="justifiedIntersectionsSummary">
              <span class="mx-1 text-muted-foreground">•</span>
              <span class="text-muted-foreground">
                <span class="font-semibold">Justificadas:</span> {{ justifiedIntersectionsSummary }}
              </span>
            </template>
          </div>
          <div v-if="isRadiusAnalysis">
            <span class="font-semibold">Centro:</span>
            {{
              formatCoordinates(
                analysis?.radius?.lat != null && analysis?.radius?.lng != null
                  ? { lat: analysis.radius.lat, lng: analysis.radius.lng }
                  : null,
              )
            }}
          </div>
          <div v-if="isRadiusAnalysis">
            <span class="font-semibold">Raio:</span>
            {{ formatRadiusKm(analysis?.radius?.m) }}
          </div>
          <div v-else-if="isGeometryAnalysis">
            <span class="font-semibold">Base:</span>
            Geometria enviada por arquivo
          </div>
          <div v-else>
            <span class="font-semibold">Coordenadas do CAR:</span>
            {{ formatCoordinates(analysis?.sicarCoordinates ?? null) }}
          </div>
          <div v-if="isGeometryAnalysis">
            <span class="font-semibold">Centro:</span>
            {{ formatCoordinates(analysis?.geometryCenter ?? null) }}
          </div>
          <div>
            <span class="font-semibold">Área (ha):</span>
            {{ formatAreaHa(sicarAreaHa) }}
          </div>
        </div>
        <div
          v-if="showSicarWarning"
          class="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        >
          A feição do imóvel no SICAR não está ativa (status: {{ formatStatus(analysis?.sicarStatus) }}).
        </div>
        <div
          data-test="map-fullscreen-container"
          :class="mapExpanded ? 'fixed inset-0 z-[60] flex flex-col gap-3 bg-background p-3 pb-safe-3' : ''"
        >
        <div :class="mapExpanded ? 'flex min-h-0 flex-1 flex-col' : 'report-map-row mt-4'">
          <div
            :class="
              mapExpanded
                ? 'relative min-h-0 flex-1'
                : 'analysis-map-frame report-map-col relative h-[420px] sm:h-[560px]'
            "
          >
            <div
              v-if="mapLoading"
              class="grid h-full place-items-center rounded-xl border border-dashed border-border bg-muted/20"
            >
              <div class="flex flex-col items-center gap-3">
                <div class="h-8 w-64 animate-pulse rounded-full bg-muted"></div>
                <div class="h-4 w-40 animate-pulse rounded-full bg-muted"></div>
                <div class="text-xs text-muted-foreground">Carregando mapa...</div>
              </div>
            </div>
            <AnalysisVectorMap
              v-else-if="vectorMap?.vectorSource"
              ref="mapRef"
              :vector-source="vectorMap?.vectorSource ?? null"
              :legend-items="vectorMap?.legendItems ?? []"
              :active-legend-code="activeLegendCode"
              :show-satellite="showSatellite"
              :car-key="analysis?.carKey ?? null"
              :radius="isRadiusAnalysis && analysis?.radius ? analysis.radius : null"
              :subject-geometry="isGeometryAnalysis ? analysis?.subjectGeometry : null"
              auth-mode="private"
              :enable-context-menu="true"
              @feature-contextmenu="onMapFeatureContextMenu"
              @feature-attachments="onMapFeatureAttachments"
            />
            <div
              v-else-if="analysis?.status === 'completed'"
              class="grid h-full place-items-center text-sm text-muted-foreground"
            >
              Nenhuma geometria disponível.
            </div>
            <div
              v-if="showAnalysisOverlay"
              class="absolute inset-0 grid place-items-center rounded-xl border border-dashed border-border bg-background/90 backdrop-blur-sm"
            >
              <div class="flex flex-col items-center gap-4 text-center">
                <div class="inline-flex items-center gap-3 text-2xl font-semibold">
                  <span
                    class="inline-flex h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/40 border-t-muted-foreground"
                  ></span>
                  {{ statusLabel(displayStatus) }}
                </div>
                <div class="max-w-xs text-sm text-muted-foreground">
                  Estamos processando sua análise. Assim que terminar, o mapa e os resultados serão exibidos.
                </div>
              </div>
            </div>
            <UiButton
              v-if="vectorMap?.vectorSource && !mapLoading"
              data-test="map-fullscreen-toggle"
              size="icon"
              variant="outline"
              class="absolute right-3 top-3 z-30 bg-background/92"
              :aria-label="mapExpanded ? 'Sair da tela cheia' : 'Abrir mapa em tela cheia'"
              :title="mapExpanded ? 'Sair da tela cheia (Esc)' : 'Tela cheia'"
              @click="toggleMapExpanded"
            >
              <Minimize2 v-if="mapExpanded" class="h-4 w-4" />
              <Maximize2 v-else class="h-4 w-4" />
            </UiButton>
          </div>
        </div>
        <div
          v-if="vectorMap?.vectorSource"
          :class="mapExpanded ? 'max-h-[35vh] shrink-0 overflow-y-auto' : 'screen-only mt-4'"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-sm font-semibold">Legenda</div>
            <button
              type="button"
              data-test="satellite-toggle"
              role="switch"
              :aria-checked="showSatellite"
              class="inline-flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground transition-colors hover:bg-muted"
              @click="showSatellite = !showSatellite"
            >
              <Satellite class="h-3.5 w-3.5" />
              <span>Imagem de satélite</span>
              <span
                class="relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors"
                :class="showSatellite ? 'bg-primary' : 'bg-muted-foreground/30'"
              >
                <span
                  class="inline-block h-3 w-3 rounded-full bg-background shadow transition-transform"
                  :class="showSatellite ? 'translate-x-3.5' : 'translate-x-0.5'"
                ></span>
              </span>
            </button>
          </div>
          <div class="analysis-screen-legend mt-2 flex flex-wrap gap-2 text-xs">
            <button
              v-for="item in legendEntries"
              :key="item.code"
              type="button"
              class="inline-flex max-w-full items-center gap-2 rounded-md border px-2 py-1 text-left transition-colors"
              :class="
                activeLegendCode === item.code
                  ? 'border-border bg-accent text-foreground'
                  : activeLegendCode
                    ? 'border-border/60 bg-background text-muted-foreground'
                    : 'border-border bg-background text-foreground hover:bg-muted'
              "
              @click="toggleLegendFilter(item.code)"
            >
              <span
                class="h-3 w-3 rounded-sm border"
                :style="{
                  backgroundColor: activeLegendCode && activeLegendCode !== item.code ? '#cbd5e1' : item.color,
                  borderColor: activeLegendCode && activeLegendCode !== item.code ? '#cbd5e1' : item.color,
                }"
              ></span>
              <span class="min-w-0 whitespace-normal break-words leading-snug">{{ item.label }}</span>
              <span
                v-if="getLegendOverlapLabel(analysis?.legendOverlap, item.code)"
                data-test="legend-overlap"
                class="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                >{{ getLegendOverlapLabel(analysis?.legendOverlap, item.code) }}</span
              >
            </button>
          </div>
        </div>
        </div>
      </section>

      <section class="report-card rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="text-lg font-semibold">{{ intersectionsSectionTitle }}</div>
            <div v-if="analysis?.overlapStatus === 'pending'" class="text-xs text-muted-foreground">
              Calculando % de sobreposição…
            </div>
          </div>
          <AnalysisDatasetStatusLegend :groups="analysis?.datasetGroups ?? null" class="ml-auto" />
        </div>
        <div v-if="showIntersectionsSkeleton" class="mt-4 grid gap-4">
          <div class="h-4 w-40 animate-pulse rounded-full bg-muted"></div>
          <div class="intersections-grid grid gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
            <div class="h-10 animate-pulse rounded-lg border border-border bg-muted/30"></div>
            <div class="h-10 animate-pulse rounded-lg border border-border bg-muted/30"></div>
            <div class="h-10 animate-pulse rounded-lg border border-border bg-muted/30"></div>
          </div>
        </div>
        <div v-else-if="(analysis?.datasetGroups?.length ?? 0) === 0" class="mt-3 text-sm text-muted-foreground">
          Sem interseções relevantes.
        </div>
        <div v-else class="mt-4 grid gap-6">
          <div v-for="group in analysis?.datasetGroups ?? []" :key="group.title">
            <div class="text-sm font-semibold text-muted-foreground">{{ group.title }}</div>
            <div class="intersections-grid mt-3 grid gap-1.5 sm:grid-cols-3 xl:grid-cols-4">
              <div
                v-for="item in group.items"
                :key="item.datasetCode"
                class="analysis-intersection-item flex items-start gap-2 rounded-lg border border-border px-2.5 py-1.5 text-[11px]"
              >
                <AnalysisDatasetStatusIcon
                  :kind="datasetStatusKind(item)"
                  :clickable="isDatasetJustificationClickable(item)"
                  :title="datasetStatusTitle(item)"
                  :aria-label="isDatasetJustificationClickable(item) ? 'Abrir justificativas do dataset' : null"
                  @click="isDatasetJustificationClickable(item) ? openAttachmentsModal() : undefined"
                />
                <div class="min-w-0 flex-1">
                  <span class="font-semibold">{{ formatDatasetLabelForMode(item) }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <footer
        v-if="isPreventiveDeter"
        class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900"
      >
        Esta análise preventiva usa alertas DETER para prevenção de possíveis desmatamentos no CAR. Use a análise
        completa para avaliação socioambiental oficial.
      </footer>

      <component
        :is="isCoarsePointer ? dynComponents.UiSheet : dynComponents.UiDialog"
        v-bind="
          isCoarsePointer
            ? { open: attachmentsOpen, side: 'bottom', label: 'Anexos da análise' }
            : { open: attachmentsOpen, maxWidthClass: 'max-w-3xl' }
        "
        @close="attachmentsOpen = false"
      >
        <div class="flex max-h-[82vh] min-h-[320px] flex-col">
          <div class="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-6 sm:py-5">
            <div class="text-lg font-semibold text-foreground">Anexos da análise</div>
            <UiButton variant="ghost" size="sm" @click="attachmentsOpen = false">Fechar</UiButton>
          </div>
          <div class="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6 sm:py-5">
            <div v-if="attachmentsLoading" class="text-sm text-muted-foreground">Carregando anexos...</div>
            <div
              v-else-if="analysisAttachments.length === 0"
              class="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground"
            >
              Nenhum anexo efetivo para esta análise.
            </div>
            <div v-else class="grid gap-3">
              <article
                v-for="attachment in analysisAttachments"
                :key="`${attachment.id}:${attachment.target.id}`"
                class="rounded-2xl border border-border bg-card p-4 text-sm"
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0">
                    <div class="line-clamp-2 break-words font-semibold text-foreground">
                      {{ attachment.originalFilename }}
                    </div>
                    <div class="mt-1 break-words text-xs text-muted-foreground">
                      {{ attachment.categoryName }} • {{ attachment.target.datasetCode }} • featureId={{
                        attachment.target.featureId ?? "-"
                      }}
                    </div>
                  </div>
                  <span
                    class="inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                    :class="
                      attachment.hidesInPublic
                        ? 'border-blue-200 bg-blue-50 text-blue-700'
                        : attachment.isJustification
                          ? 'border-amber-200 bg-amber-50 text-amber-700'
                          : 'border-sky-200 bg-sky-50 text-sky-700'
                    "
                  >
                    {{
                      attachment.hidesInPublic
                        ? "Laudo técnico"
                        : attachment.isJustification
                          ? "Justificativa"
                          : "Informativo"
                    }}
                  </span>
                </div>
                <div class="mt-3">
                  <UiButton
                    variant="outline"
                    size="sm"
                    @click="downloadAnalysisAttachment(attachment.id, attachment.originalFilename)"
                  >
                    Baixar
                  </UiButton>
                </div>
              </article>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-4 pb-safe-3 sm:px-6">
            <UiButton
              variant="outline"
              :disabled="analysisAttachments.length === 0"
              @click="downloadAnalysisAttachmentsZip"
            >
              Baixar ZIP
            </UiButton>
            <UiButton variant="outline" @click="goToAttachmentsFromAnalysisModal">
              Gerenciar no módulo de Anexos
            </UiButton>
          </div>
        </div>
      </component>
      <div
        v-if="featureContextMenu.open"
        ref="featureContextMenuEl"
        class="fixed z-[60] min-w-[180px] rounded-xl border border-border bg-background/95 p-1 shadow-lg backdrop-blur"
        :style="featureContextMenuStyle"
        @contextmenu.prevent
      >
        <button
          type="button"
          class="flex w-full items-center rounded-lg px-3 py-2 text-sm text-foreground hover:bg-muted"
          @click="goToAttachmentsFromContextMenu"
        >
          Ir para Anexos
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Button as UiButton, Dialog as UiDialog, Sheet as UiSheet } from "@/components/ui";
import { http } from "@/api/http";
import { unwrapData, type ApiEnvelope } from "@/api/envelope";
import { formatDatasetLabel } from "@/features/analyses/analysis-colors";
import AnalysisDatasetStatusIcon from "@/components/analyses/AnalysisDatasetStatusIcon.vue";
import AnalysisDatasetStatusLegend from "@/components/analyses/AnalysisDatasetStatusLegend.vue";
import { getAnalysisMapCache, setAnalysisMapCache } from "@/features/analyses/analysis-map-cache";
import {
  getLegendOverlapLabel,
  type AnalysisOverlapStatus,
} from "@/features/analyses/analysis-overlap";
import { useOverlapRefresh } from "@/composables/useOverlapRefresh";
import {
  getAnalysisDatasetCoverageSummary,
  getAnalysisDatasetStatusKind,
  getAnalysisJustificationCoverageSummary,
  type AnalysisJustificationStatus,
} from "@/features/analyses/analysis-dataset-status";
import {
  buildAnalysisLegendEntries,
  type AnalysisOverlapCandidate,
  type AnalysisVectorMap as AnalysisVectorMapPayload,
} from "@/features/analyses/analysis-vector-map";
import { toTitleCase } from "@/lib/formatters";
import { filenameFromContentDisposition, saveBlobAsFile } from "@/lib/downloads";
import AnalysisVectorMap from "@/components/maps/AnalysisVectorMap.vue";
import { Maximize2, Minimize2, Satellite } from "lucide-vue-next";
import { useCoarsePointer } from "@/composables/useCoarsePointer";
import type { AnalysisOverlapCandidate as OverlapCandidate } from "@/features/analyses/analysis-vector-map";

const dynComponents = { UiSheet, UiDialog };

type AnalysisResult = {
  id: string;
  categoryCode: string;
  datasetCode: string;
  isSicar: boolean;
  sicarAreaM2?: string | number | null;
  overlapAreaM2: string | number | null;
};

type DocInfo = {
  type: "CNPJ" | "CPF";
  cnpj?: string;
  cpf?: string;
  nome?: string | null;
  fantasia?: string | null;
  situacao?: string | null;
  isValid?: boolean;
  docFlags?: { mte: boolean; ibama: boolean };
};

type AnalysisDetail = {
  id: string;
  carKey: string;
  subjectType?: "CAR" | "RADIUS" | "GEOMETRY";
  radius?: { lat: number; lng: number; m: number } | null;
  subjectGeometry?: { type: "MultiPolygon"; coordinates: number[][][][] } | null;
  analysisKind?: "STANDARD" | "DETER";
  farmName?: string | null;
  orgName?: string | null;
  municipio?: string | null;
  uf?: string | null;
  municipalities?: Array<{ municipio: string; uf: string | null }>;
  geometryCenter?: { lat: number; lng: number } | null;
  sicarCoordinates?: { lat: number; lng: number } | null;
  biomas?: string[];
  sicarStatus?: string | null;
  datasetGroups?: Array<{
    title: string;
    items: Array<{
      datasetCode: string;
      hit: boolean;
      label?: string;
      hasJustification?: boolean;
      justificationStatus?: AnalysisJustificationStatus;
      totalHits?: number;
      justifiedHits?: number;
      laudoHits?: number;
      overlapPct?: number;
      overlapAreaM2?: number;
    }>;
  }>;
  overlapStatus?: AnalysisOverlapStatus | null;
  legendOverlap?: Record<string, number>;
  docInfos?: DocInfo[];
  profileName?: string | null;
  analysisDate: string;
  status: string;
  intersectionCount?: number;
  hasIntersections?: boolean;
  createdAt?: string;
  completedAt?: string | null;
  results: AnalysisResult[];
};

type AnalysisStatusPayload = {
  id: string;
  carKey: string;
  analysisDate: string;
  analysisKind: "STANDARD" | "DETER";
  farmName: string | null;
  orgName: string | null;
  status: string;
  intersectionCount: number;
  hasIntersections: boolean;
  createdAt: string;
  completedAt: string | null;
};

type GeoJsonCollection = {
  type: "FeatureCollection";
  properties?: Record<string, unknown>;
  features: Array<{
    type: "Feature";
    id?: string;
    geometry: unknown;
    properties?: Record<string, unknown>;
  }>;
};

type AnalysisAttachment = {
  id: string;
  categoryCode: string;
  categoryName: string;
  isJustification: boolean;
  hidesInPublic?: boolean;
  visibility: "PUBLIC" | "PRIVATE";
  originalFilename: string;
  contentType: string;
  sizeBytes: string;
  target: {
    id: string;
    datasetCode: string;
    featureId: string | null;
    featureKey: string | null;
    naturalId: string | null;
    carKey: string | null;
    scope: string;
    validFrom: string;
    validTo: string | null;
  };
};

const route = useRoute();
const router = useRouter();
const analysis = ref<AnalysisDetail | null>(null);
const vectorMap = ref<AnalysisVectorMapPayload | null>(null);
const mapLoading = ref(false);
const isLoading = ref(false);
const loadError = ref<string | null>(null);
let pollTimer: number | null = null;
let pollBackoffMs = 1000;
const featureContextMenuEl = ref<HTMLDivElement | null>(null);
const attachmentsOpen = ref(false);
const attachmentsLoading = ref(false);
const analysisAttachments = ref<AnalysisAttachment[]>([]);
const attachmentsResolved = ref(false);
const pdfDownloading = ref(false);
const activeLegendCode = ref<string | null>(null);
const showSatellite = ref(true);
const { isCoarsePointer } = useCoarsePointer();
const mapExpanded = ref(false);
const mapRef = ref<{ refresh: () => void } | null>(null);
function toggleMapExpanded() {
  mapExpanded.value = !mapExpanded.value;
  void nextTick(() => mapRef.value?.refresh());
}
function onMapExpandedKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && mapExpanded.value) toggleMapExpanded();
}
watch(mapExpanded, (expanded) => {
  if (typeof document === "undefined") return;
  document.body.style.overflow = expanded ? "hidden" : "";
  if (expanded) window.addEventListener("keydown", onMapExpandedKeydown);
  else window.removeEventListener("keydown", onMapExpandedKeydown);
});
onBeforeUnmount(() => {
  if (typeof document === "undefined") return;
  document.body.style.overflow = "";
  window.removeEventListener("keydown", onMapExpandedKeydown);
});
async function onMapFeatureAttachments(payload: {
  datasetCode: string;
  featureId: string | null;
  selectedFeatures: OverlapCandidate[];
}) {
  const analysisId = analysis.value?.id;
  if (!analysisId || !payload.datasetCode) return;
  await router.push({
    path: "/attachments",
    query: {
      tab: "explore",
      fromAnalysisId: analysisId,
      datasetCode: payload.datasetCode,
      featureId: payload.featureId ?? undefined,
      carKey: analysis.value?.carKey ?? undefined,
    },
  });
}
const featureContextMenu = ref<{
  open: boolean;
  x: number;
  y: number;
  datasetCode: string;
  featureId: string | null;
  selectedFeatures: AnalysisOverlapCandidate[];
}>({
  open: false,
  x: 0,
  y: 0,
  datasetCode: "",
  featureId: null,
  selectedFeatures: [],
});

const showAnalysisOverlay = computed(() => {
  const status = displayStatus.value;
  if (!status) return false;
  return status !== "completed";
});

const showSicarWarning = computed(() => {
  const status = analysis.value?.sicarStatus;
  if (!status) return false;
  return status.toUpperCase() !== "AT";
});

const justifiedIntersectionsSummary = computed(() =>
  getAnalysisJustificationCoverageSummary(analysis.value?.datasetGroups),
);

const sicarStatusOk = computed(() => {
  const status = analysis.value?.sicarStatus;
  if (!status) return true;
  return status.toUpperCase() === "AT";
});

const docInfos = computed(() => analysis.value?.docInfos ?? []);
const displayFarmName = computed(() => {
  return toTitleCase(analysis.value?.farmName) || "Fazenda sem cadastro";
});
const docFlagBadges = (info: DocInfo) => {
  const flags: string[] = [];
  if (info.docFlags?.mte) flags.push("MTE");
  if (info.docFlags?.ibama) flags.push("Ibama");
  return flags;
};

const showMetaSkeleton = computed(() => {
  if (isLoading.value) return true;
  const status = analysis.value?.status;
  if (!status) return true;
  return status !== "completed";
});

const showIntersectionsSkeleton = computed(() => {
  const status = analysis.value?.status;
  if (isLoading.value) return true;
  if (!status) return true;
  return status !== "completed";
});

const displayStatus = computed(() => {
  if (analysis.value?.status) return analysis.value.status;
  if (isLoading.value) return "pending";
  return null;
});

const isPreventiveDeter = computed(() => analysis.value?.analysisKind === "DETER");

const pageTitle = computed(() => (isPreventiveDeter.value ? "Análise preventiva DETER" : "Detalhe da análise"));

const mapSectionTitle = computed(() =>
  isPreventiveDeter.value ? "Mapa da análise preventiva DETER" : "Mapa da análise",
);

const intersectionsSectionTitle = computed(() =>
  isPreventiveDeter.value ? "Alertas DETER (preventivo)" : "Interseções",
);

const docKey = (info: DocInfo) => {
  return `${info.type}:${info.cnpj ?? info.cpf ?? ""}`;
};

const docPrefix = (info: DocInfo) => {
  return info.type === "CNPJ" ? "CNPJ - " : "CPF - ";
};

const docBadgeText = (info: DocInfo) => {
  if (info.type === "CNPJ") {
    const identifier = formatCnpj(info.cnpj ?? "") || info.cnpj?.trim() || "";
    const situacao = (info.situacao ?? "").toUpperCase();
    const status = situacao === "ATIVA" ? "Ativo" : "Inativo";
    const name = (info.nome ?? info.fantasia ?? "").trim();
    const base = [name, identifier].filter(Boolean).join(" - ");
    return [base, status].filter(Boolean).join(" ").trim();
  }
  if (info.type === "CPF") {
    const identifier = formatCpf(info.cpf ?? "") || info.cpf?.trim() || "";
    const status = info.isValid === false ? "Invalido" : "Valido";
    return `${identifier} ${status}`.trim();
  }
  return "";
};

const docBadgeOk = (info: DocInfo) => {
  if (info.type === "CNPJ") {
    return (info.situacao ?? "").toUpperCase() === "ATIVA";
  }
  if (info.type === "CPF") {
    return info.isValid !== false;
  }
  return true;
};

const sicarBadgeText = computed(() => {
  if (!analysis.value?.sicarStatus) return "";
  const carKey = analysis.value?.carKey ?? "-";
  const status = formatStatusLabel(analysis.value?.sicarStatus).toUpperCase();
  return ["SICAR", carKey, status].filter(Boolean).join(" ");
});

const hasAnalysisAttachments = computed(() => analysisAttachments.value.length > 0);
const canDownloadGeoJson = computed(() => analysis.value?.status === "completed");
const canDownloadPdf = computed(() => {
  if (isLoading.value) return false;
  if (mapLoading.value) return false;
  return analysis.value?.status === "completed";
});

const legendEntries = computed(() =>
  buildAnalysisLegendEntries(vectorMap.value, isRadiusAnalysis.value, isGeometryAnalysis.value),
);
const featureContextMenuStyle = computed(() => {
  const width = 196;
  const height = 56;
  const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1280;
  const viewportHeight = typeof window !== "undefined" ? window.innerHeight : 720;
  const left = Math.max(8, Math.min(featureContextMenu.value.x, viewportWidth - width - 8));
  const top = Math.max(8, Math.min(featureContextMenu.value.y, viewportHeight - height - 8));
  return {
    left: `${left}px`,
    top: `${top}px`,
  };
});

function formatDate(value?: string | null) {
  if (!value) return "-";
  const raw = value.slice(0, 10);
  const [y, m, d] = raw.split("-");
  if (y && m && d) return `${d}/${m}/${y}`;
  return raw;
}

function formatMunicipio(municipio?: string | null, uf?: string | null) {
  if (!municipio && !uf) return "-";
  if (municipio && uf) return `${municipio} - ${uf}`;
  return municipio ?? uf ?? "-";
}

function formatMunicipalities(municipalities?: Array<{ municipio: string; uf: string | null }> | null) {
  if (!municipalities?.length) return "-";
  return municipalities.map((item) => formatMunicipio(item.municipio, item.uf)).join(", ");
}

function formatBiomas(biomas?: string[] | null) {
  if (!biomas || biomas.length === 0) return "-";
  return biomas.map((bioma) => fixMojibake(bioma)).join(", ");
}

function formatCoordinates(coords?: { lat: number; lng: number } | null) {
  if (!coords) return "-";
  return `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`;
}

const isRadiusAnalysis = computed(() => analysis.value?.subjectType === "RADIUS");
const isGeometryAnalysis = computed(() => analysis.value?.subjectType === "GEOMETRY");

function formatRadiusKm(meters?: number | null) {
  if (typeof meters !== "number" || !Number.isFinite(meters)) return "-";
  return `${(meters / 1000).toFixed(meters % 1000 === 0 ? 0 : 1)} km`;
}

const sicarAreaHa = computed(() => {
  const results = analysis.value?.results ?? [];
  const row = results.find((item) => item.isSicar) ?? results.find((item) => item.sicarAreaM2);
  if (!row?.sicarAreaM2) return null;
  const value = typeof row.sicarAreaM2 === "string" ? Number(row.sicarAreaM2) : row.sicarAreaM2;
  if (!value || Number.isNaN(value)) return null;
  return value / 10000;
});

function formatAreaHa(value: number | null) {
  if (!value) return "-";
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatStatus(status?: string | null) {
  if (!status) return "-";
  if (status === "AT") return "Ativa";
  if (status === "IN") return "Inativa";
  return status;
}

function formatStatusLabel(status?: string | null) {
  if (!status) return "";
  if (status === "AT") return "Ativo";
  if (status === "PE") return "Pendente";
  if (status === "SU") return "Suspenso";
  if (status === "CA") return "Cancelado";
  return status;
}

function statusLabel(status?: string | null) {
  if (!status) return "...";
  if (status === "completed") return "Concluída";
  if (status === "failed") return "Falhou";
  if (status === "running") return "Em andamento";
  if (status === "pending") return "Pendente";
  return status;
}

function normalizeDigits(value: string) {
  return value.replace(/\D/g, "");
}

function formatCpf(value: string) {
  const digits = normalizeDigits(value);
  if (digits.length !== 11) return "";
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function formatCnpj(value: string) {
  const digits = normalizeDigits(value);
  if (!digits) return "";
  const padded = digits.length < 14 ? digits.padStart(14, "0") : digits;
  if (padded.length !== 14) return "";
  return `${padded.slice(0, 2)}.${padded.slice(2, 5)}.${padded.slice(5, 8)}/${padded.slice(8, 12)}-${padded.slice(12)}`;
}

function fixMojibake(value: string) {
  if (!value) return value;
  if (!/[ÃÂ]/.test(value)) return value;
  try {
    const bytes = Uint8Array.from(value, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return value;
  }
}

function formatDatasetLabelForMode(item: { datasetCode: string; label?: string; hasJustification?: boolean }) {
  if (item.label) return item.label;
  return formatDatasetLabel(item.datasetCode);
}

function datasetStatusKind(item: {
  hit: boolean;
  hasJustification?: boolean;
  justificationStatus?: AnalysisJustificationStatus;
}) {
  return getAnalysisDatasetStatusKind(item);
}

function isDatasetJustificationClickable(item: {
  hasJustification?: boolean;
  justificationStatus?: AnalysisJustificationStatus;
}) {
  return item.hasJustification || item.justificationStatus === "partial";
}

function datasetStatusTitle(item: {
  hit: boolean;
  hasJustification?: boolean;
  justificationStatus?: AnalysisJustificationStatus;
  totalHits?: number;
  justifiedHits?: number;
  laudoHits?: number;
}) {
  const summary = getAnalysisDatasetCoverageSummary(item);
  if (getAnalysisDatasetStatusKind(item) === "laudo") {
    return "Laudo técnico aprovado: esta área não aparece no PDF nem na página pública. Clique para abrir os anexos da análise.";
  }
  if (isDatasetJustificationClickable(item)) {
    return summary
      ? `${summary}. Clique para abrir os anexos da análise.`
      : "Existe justificativa aprovada para esta interseção. Clique para abrir os anexos da análise.";
  }
  return summary;
}

function buildPendingAnalysis(status: AnalysisStatusPayload): AnalysisDetail {
  return {
    id: status.id,
    carKey: status.carKey,
    analysisDate: status.analysisDate,
    analysisKind: status.analysisKind,
    farmName: status.farmName,
    orgName: status.orgName,
    status: status.status,
    intersectionCount: status.intersectionCount,
    hasIntersections: status.hasIntersections,
    createdAt: status.createdAt,
    completedAt: status.completedAt,
    municipio: null,
    uf: null,
    sicarCoordinates: null,
    biomas: [],
    sicarStatus: null,
    datasetGroups: [],
    docInfos: [],
    results: [],
  };
}

async function loadStatus(id: string) {
  const res = await http.get<ApiEnvelope<AnalysisStatusPayload>>(`/v1/analyses/${id}/status`);
  const statusPayload = unwrapData(res.data);
  if (analysis.value?.status === "completed" && statusPayload.status === "completed") {
    analysis.value = {
      ...analysis.value,
      ...statusPayload,
      analysisDate: statusPayload.analysisDate,
    };
  } else {
    analysis.value = buildPendingAnalysis(statusPayload);
  }
  if (statusPayload.status !== "completed") {
    vectorMap.value = null;
    activeLegendCode.value = null;
    closeFeatureContextMenu();
  }
  return statusPayload;
}

async function loadVectorMap(id: string, forceReload = false) {
  if (!forceReload) {
    const cached = getAnalysisMapCache<AnalysisVectorMapPayload>(id, undefined);
    if (cached) {
      vectorMap.value = cached;
      return cached;
    }
  }
  const res = await http.get<ApiEnvelope<AnalysisVectorMapPayload>>(`/v1/analyses/${id}/vector-map`);
  const payload = unwrapData(res.data);
  vectorMap.value = payload;
  setAnalysisMapCache(id, undefined, payload);
  return payload;
}

const overlapRefresh = useOverlapRefresh({
  fetchDetail: async () => {
    const id = String(route.params.id ?? "");
    const res = await http.get<ApiEnvelope<AnalysisDetail>>(`/v1/analyses/${id}`);
    return unwrapData(res.data);
  },
  onUpdate: (detail) => {
    if (!analysis.value || analysis.value.id !== detail.id) return;
    analysis.value = {
      ...analysis.value,
      datasetGroups: detail.datasetGroups,
      overlapStatus: detail.overlapStatus,
      legendOverlap: detail.legendOverlap,
    };
  },
});

async function loadCompletedAnalysis(id: string, forceReload = false) {
  mapLoading.value = true;
  attachmentsResolved.value = false;
  analysisAttachments.value = [];
  try {
    const [detailRes] = await Promise.all([
      http.get<ApiEnvelope<AnalysisDetail>>(`/v1/analyses/${id}`),
      loadVectorMap(id, forceReload),
      loadAnalysisAttachments(id),
    ]);
    analysis.value = unwrapData(detailRes.data);
    activeLegendCode.value = null;
    closeFeatureContextMenu();
    overlapRefresh.schedule(analysis.value);
  } finally {
    mapLoading.value = false;
  }
}

async function loadAnalysis(forceCompletedReload = false) {
  const id = route.params.id as string;
  isLoading.value = true;
  loadError.value = null;
  attachmentsResolved.value = false;
  analysisAttachments.value = [];
  try {
    if (!id) {
      loadError.value = "ID da análise inválido.";
      analysis.value = null;
      vectorMap.value = null;
      analysisAttachments.value = [];
      attachmentsResolved.value = true;
      return;
    }
    const status = await loadStatus(id);
    if (status.status === "completed") {
      await loadCompletedAnalysis(id, forceCompletedReload);
    } else {
      analysisAttachments.value = [];
      attachmentsResolved.value = true;
    }
  } catch (err: any) {
    analysis.value = null;
    vectorMap.value = null;
    analysisAttachments.value = [];
    attachmentsResolved.value = true;
    const apiMessage =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Não foi possível carregar a análise.";
    loadError.value = apiMessage;
  } finally {
    isLoading.value = false;
  }
}

function buildExportFileBase() {
  const farm = (analysis.value?.farmName || "Analise")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  const date = analysis.value?.analysisDate?.slice(0, 10) ?? "";
  const id = analysis.value?.id ?? "";
  const suffix = [farm, date, id].filter(Boolean).join("-");
  return suffix ? `Sigfarm-LandWatch-${suffix}` : "Sigfarm-LandWatch";
}

async function downloadGeoJson() {
  if (!analysis.value) {
    await loadAnalysis();
  }
  if (!analysis.value) return;
  if (analysis.value.status !== "completed") return;
  const res = await http.get<ApiEnvelope<GeoJsonCollection>>(`/v1/analyses/${analysis.value.id}/geojson`);
  const payload = unwrapData(res.data);
  if (!payload || !Array.isArray(payload.features)) {
    return;
  }
  const blob = new Blob([JSON.stringify(payload)], {
    type: "application/geo+json;charset=utf-8",
  });
  saveBlobAsFile(blob, `${buildExportFileBase()}.geojson`);
}

async function loadAnalysisAttachments(id = analysis.value?.id) {
  if (!id) return;
  attachmentsLoading.value = true;
  try {
    const res = await http.get<ApiEnvelope<AnalysisAttachment[]>>(`/v1/attachments/analysis/${id}`);
    analysisAttachments.value = unwrapData(res.data);
  } catch {
    analysisAttachments.value = [];
  } finally {
    attachmentsResolved.value = true;
    attachmentsLoading.value = false;
  }
}

async function openAttachmentsModal() {
  if (!attachmentsResolved.value) {
    await loadAnalysisAttachments();
  }
  attachmentsOpen.value = true;
}

async function downloadAnalysisAttachment(attachmentId: string, filename: string) {
  const id = analysis.value?.id;
  if (!id) return;
  // Analysis-scoped route: tenants can download attachments of analyses they
  // can read without platform-admin access (the global :id/download is admin).
  const res = await http.get(`/v1/attachments/analysis/${id}/${attachmentId}/download`, {
    responseType: "blob",
  });
  saveBlobAsFile(res.data as Blob, filename);
}

async function downloadAnalysisAttachmentsZip() {
  const id = analysis.value?.id;
  if (!id || !hasAnalysisAttachments.value) return;
  const res = await http.post(
    `/v1/attachments/analysis/${id}/zip`,
    {},
    {
      responseType: "blob",
    },
  );
  saveBlobAsFile(res.data as Blob, `analysis-${id}-attachments.zip`);
}

async function goToAttachmentsFromAnalysisModal() {
  const id = analysis.value?.id;
  if (!id) return;
  attachmentsOpen.value = false;
  await router.push({
    path: "/attachments",
    query: {
      tab: "explore",
      fromAnalysisId: id,
      carKey: analysis.value?.carKey ?? undefined,
    },
  });
}

async function downloadPdf() {
  if (!canDownloadPdf.value || pdfDownloading.value) return;
  const id = analysis.value?.id;
  if (!id) return;
  pdfDownloading.value = true;
  try {
    const res = await http.get(`/v1/analyses/${id}/pdf`, {
      responseType: "blob",
    });
    const headers = (res as { headers?: Record<string, unknown> }).headers ?? {};
    const filename = filenameFromContentDisposition(headers["content-disposition"]) || `${buildExportFileBase()}.pdf`;
    saveBlobAsFile(res.data as Blob, filename);
  } catch {
    loadError.value = "PDF indisponível.";
  } finally {
    pdfDownloading.value = false;
  }
}

async function onMapFeatureContextMenu(payload: {
  datasetCode: string;
  isSicar: boolean;
  featureId?: string | null;
  selectedFeatures?: AnalysisOverlapCandidate[];
  screen: { x: number; y: number };
}) {
  if (payload.isSicar) {
    closeFeatureContextMenu();
    return;
  }
  featureContextMenu.value = {
    open: true,
    x: payload.screen.x,
    y: payload.screen.y,
    datasetCode: payload.datasetCode,
    featureId: payload.featureId ?? null,
    selectedFeatures: payload.selectedFeatures ?? [],
  };
}

function toggleLegendFilter(code: string) {
  activeLegendCode.value = activeLegendCode.value === code ? null : code;
}

function closeFeatureContextMenu() {
  if (!featureContextMenu.value.open) return;
  featureContextMenu.value = {
    open: false,
    x: 0,
    y: 0,
    datasetCode: "",
    featureId: null,
    selectedFeatures: [],
  };
}

async function goToAttachmentsFromContextMenu() {
  const analysisId = analysis.value?.id;
  const datasetCode = featureContextMenu.value.datasetCode;
  if (!analysisId || !datasetCode) return;
  const featureId = featureContextMenu.value.featureId;
  const selectedFeatures = featureContextMenu.value.selectedFeatures;
  const selectedFeature = selectedFeatures[0];
  closeFeatureContextMenu();
  if (selectedFeatures.length > 1) {
    await router.push({
      path: "/attachments",
      query: {
        tab: "explore",
        fromAnalysisId: analysisId,
        datasetCode: Array.from(new Set(selectedFeatures.map((item) => item.datasetCode))),
        target: selectedFeatures.map((item) => `${item.datasetCode}:${item.featureId}`),
        carKey: analysis.value?.carKey ?? undefined,
      },
    });
    return;
  }
  const targetDatasetCode = selectedFeature?.datasetCode ?? datasetCode;
  const targetFeatureId = selectedFeature?.featureId ?? featureId;
  await router.push({
    path: "/attachments",
    query: {
      tab: "explore",
      fromAnalysisId: analysisId,
      datasetCode: targetDatasetCode,
      featureId: targetFeatureId ?? undefined,
      carKey: analysis.value?.carKey ?? undefined,
    },
  });
}

function handleGlobalPointerDown(event: MouseEvent) {
  const target = event.target as Node | null;
  if (featureContextMenuEl.value && target && featureContextMenuEl.value.contains(target)) {
    return;
  }
  closeFeatureContextMenu();
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    closeFeatureContextMenu();
  }
}

function handleVisibilityChange() {
  if (!analysis.value) return;
  if (document.visibilityState === "hidden") {
    clearPolling();
    return;
  }
  startPolling();
}

function clearPolling() {
  if (pollTimer) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function schedulePolling(delayMs = 1000) {
  clearPolling();
  pollTimer = window.setTimeout(() => {
    void tickPolling();
  }, delayMs);
}

async function tickPolling() {
  if (!analysis.value) return;
  if (analysis.value.status === "completed" || analysis.value.status === "failed") {
    clearPolling();
    return;
  }
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    schedulePolling(1000);
    return;
  }
  try {
    const id = String(route.params.id ?? "");
    const status = await loadStatus(id);
    pollBackoffMs = 1000;
    if (status.status === "completed") {
      await loadCompletedAnalysis(id, true);
      clearPolling();
      return;
    }
    if (status.status === "failed") {
      clearPolling();
      return;
    }
    schedulePolling(1000);
  } catch {
    pollBackoffMs = Math.min(pollBackoffMs * 2, 5000);
    schedulePolling(pollBackoffMs);
  }
}

function startPolling() {
  if (!analysis.value) return;
  if (analysis.value.status === "completed" || analysis.value.status === "failed") {
    clearPolling();
    return;
  }
  schedulePolling(1000);
}

onMounted(async () => {
  await loadAnalysis();
  startPolling();
  window.addEventListener("mousedown", handleGlobalPointerDown);
  window.addEventListener("keydown", handleGlobalKeydown);
  document.addEventListener("visibilitychange", handleVisibilityChange);
});

onBeforeUnmount(() => {
  clearPolling();
  window.removeEventListener("mousedown", handleGlobalPointerDown);
  window.removeEventListener("keydown", handleGlobalKeydown);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
});
</script>
