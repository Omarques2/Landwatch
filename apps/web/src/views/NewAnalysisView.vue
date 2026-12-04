<template>
  <div class="new-analysis-root mx-auto flex max-w-6xl flex-col gap-6 px-4 py-4 sm:px-6 sm:py-6">
    <section v-if="viewMode === 'analysis'" class="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="text-lg font-semibold">Nova análise</div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            data-testid="radius-mode-toggle"
            class="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition"
            :class="
              radiusMode
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-border bg-background text-foreground'
            "
            :aria-pressed="radiusMode"
            @click="toggleRadiusMode"
          >
            <MapPin class="h-4 w-4" />
            Análise de Raio
          </button>
          <button
            type="button"
            data-testid="gta-mode-toggle"
            class="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition"
            :class="
              gtaMode
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-border bg-background text-foreground'
            "
            :aria-pressed="gtaMode"
            @click="toggleGtaMode"
          >
            <FileText class="h-4 w-4" />
            Análise por GTA
          </button>
          <button
            type="button"
            data-testid="geometry-mode-toggle"
            class="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition"
            :class="
              geometryMode
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-border bg-background text-foreground'
            "
            :aria-pressed="geometryMode"
            @click="toggleGeometryMode"
          >
            <Upload class="h-4 w-4" />
            Análise por arquivo
          </button>
        </div>
      </div>
      <div
        v-if="mvBusy"
        class="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700"
      >
        Base geoespacial em atualização. Aguarde para gerar uma nova análise.
      </div>
      <div v-if="!gtaMode" class="mt-4 grid gap-3">
        <template v-if="geometryMode">
          <UiLabel for="geometry-name">Nome da análise</UiLabel>
          <UiInput
            id="geometry-name"
            v-model="geometryName"
            data-testid="geometry-name"
            placeholder="Nome da análise"
          />
          <label
            for="geometry-file"
            class="flex cursor-pointer flex-col gap-2 rounded-xl border border-dashed border-border bg-background p-4 transition hover:border-emerald-400"
          >
            <span class="flex items-center gap-2 text-sm font-medium">
              <Upload class="h-4 w-4" />
              Selecionar KML, KMZ ou shapefile ZIP
            </span>
            <span class="text-xs text-muted-foreground">
              O arquivo será usado somente para extrair a geometria e não será armazenado.
            </span>
            <span class="truncate text-xs font-medium text-foreground">
              {{ geometryFile?.name ?? "Nenhum arquivo selecionado" }}
            </span>
            <input
              id="geometry-file"
              data-testid="geometry-file"
              class="sr-only"
              type="file"
              accept=".kml,.kmz,.zip,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/zip"
              @change="onGeometryFileChange"
            />
          </label>
          <div v-if="geometryMessage" class="text-xs text-red-500">{{ geometryMessage }}</div>
        </template>
        <template v-else-if="!radiusMode">
          <UiLabel for="analysis-name">Nome da fazenda</UiLabel>
          <UiInput id="analysis-name" v-model="analysisForm.farmName" placeholder="Nome da fazenda" />
          <div class="text-xs text-muted-foreground">
            Se não informar o nome, a análise será feita apenas com o CAR (sem cadastro).
          </div>
          <div
            v-if="analysisForm.farmId && analysisForm.farmOrgName"
            data-testid="farm-owner-org"
            class="text-xs text-muted-foreground"
          >
            Organização proprietária:
            <span class="font-medium text-foreground">{{ analysisForm.farmOrgName }}</span>
          </div>
        </template>

        <template v-if="!radiusMode && !geometryMode">
          <UiLabel for="analysis-car">CAR (cod_imovel)</UiLabel>
          <div class="flex gap-2">
            <UiInput
              id="analysis-car"
              class="flex-1 font-mono"
              :model-value="analysisForm.carKey"
              placeholder="Selecione no mapa ou digite"
              inputmode="text"
              autocapitalize="characters"
              maxlength="64"
              @update:model-value="onCarInput"
              @blur="onCarCommit"
              @keydown.enter.prevent="onCarCommit"
            />
            <UiButton
              size="icon"
              variant="outline"
              class="shrink-0"
              data-testid="car-search-shortcut"
              title="Buscar CAR no mapa"
              aria-label="Buscar CAR no mapa"
              @click="router.push('/analyses/search')"
            >
              <MapPin class="h-4 w-4" />
            </UiButton>
          </div>
        </template>

        <template v-else-if="radiusMode">
          <UiLabel for="radius-name">Nome da análise</UiLabel>
          <UiInput
            id="radius-name"
            v-model="radiusName"
            data-testid="radius-name"
            placeholder="Nome da análise de raio"
          />

          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <UiLabel>Latitude</UiLabel>
              <UiInput
                :model-value="center.lat"
                data-testid="gps-lat"
                placeholder="-10.0000 ou 10° 00' 00&quot; S"
                @update:model-value="onSearchLatInput"
              />
            </div>
            <div>
              <UiLabel>Longitude</UiLabel>
              <div class="flex gap-2">
                <UiInput
                  :model-value="center.lng"
                  data-testid="gps-lng"
                  placeholder="-50.0000 ou 50° 00' 00&quot; W"
                  @update:model-value="onSearchLngInput"
                />
                <UiButton
                  size="icon"
                  variant="outline"
                  data-testid="gps-button"
                  class="shrink-0"
                  :disabled="mvBusy || gpsLoading"
                  title="Usar minha localização"
                  aria-label="Usar minha localização"
                  @click="useMyLocation"
                >
                  <Loader2 v-if="gpsLoading" class="h-4 w-4 animate-spin" />
                  <LocateFixed v-else class="h-4 w-4" />
                </UiButton>
              </div>
            </div>
          </div>

          <label class="flex min-w-0 flex-col gap-2">
            <span class="text-sm font-medium">Raio</span>
            <div class="search-radius-card">
              <input
                v-model.number="searchRadiusKm"
                data-testid="search-radius"
                class="search-radius-slider"
                type="range"
                min="0.1"
                max="5"
                step="0.1"
              />
              <span class="search-radius-pill">{{ radiusPillLabel }}</span>
            </div>
          </label>

          <div class="search-map-frame search-map-frame--radius mt-1">
            <CarSelectMap
              v-model:selected-car-key="radiusMapNoop"
              :center="centerValue"
              :radius-circle-meters="searchRadiusKm * 1000"
              :disabled="mvBusy"
              mode="radius"
              @center-change="updateCenter"
            />
          </div>
        </template>

        <UiLabel for="analysis-doc">Documentos (CPF/CNPJ, opcional)</UiLabel>
        <UiInput
          id="analysis-doc"
          :model-value="docInput"
          placeholder="Digite um CPF/CNPJ e pressione Enter"
          inputmode="numeric"
          maxlength="18"
          :class="docError ? 'border-red-500 focus-visible:ring-red-500/40' : ''"
          @update:model-value="onDocInput"
          @blur="onDocCommit"
          @keydown.enter.prevent="onDocCommit"
        />
        <div v-if="docError" class="text-xs text-red-500">{{ docError }}</div>
        <div v-if="analysisForm.documents.length" class="flex flex-wrap gap-2 text-xs">
          <div
            v-for="doc in analysisForm.documents"
            :key="doc"
            class="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1"
          >
            <span class="font-semibold">{{ formatDoc(doc) }}</span>
            <button
              type="button"
              class="text-muted-foreground transition hover:text-foreground"
              @click="removeDoc(doc)"
            >
              ✕
            </button>
          </div>
        </div>
        <div v-if="farmDocuments.length" class="grid gap-2">
          <div class="text-xs text-muted-foreground">Documentos cadastrados</div>
          <div class="flex flex-wrap gap-2">
            <UiButton
              v-for="doc in farmDocuments"
              :key="doc.id"
              size="sm"
              variant="outline"
              :class="isDocSelected(doc.docNormalized) ? 'border-emerald-200 text-emerald-700' : ''"
              @click="toggleFarmDoc(doc)"
            >
              {{ doc.docType }} · {{ formatDoc(doc.docNormalized) }}
            </UiButton>
          </div>
        </div>

        <UiLabel for="analysis-category">Categoria da análise</UiLabel>
        <AnalysisCategorySelect id="analysis-category" v-model="analysisCategoryId" />
        <UiLabel for="analysis-date">Data de referência (opcional)</UiLabel>
        <UiInput
          id="analysis-date"
          :model-value="analysisForm.analysisDate"
          placeholder="DD/MM/AAAA"
          inputmode="numeric"
          maxlength="10"
          :class="dateError ? 'border-red-500 focus-visible:ring-red-500/40' : ''"
          @update:model-value="onDateInput"
        />
        <div v-if="dateError" class="text-xs text-red-500">{{ dateError }}</div>
        <div v-if="!radiusMode && autoFillLoading" class="text-xs text-muted-foreground">
          Buscando dados da fazenda...
        </div>
        <div v-else-if="!radiusMode && autoFillMessage" class="text-xs text-muted-foreground">
          {{ autoFillMessage }}
        </div>

        <UiButton
          class="mt-2 inline-flex w-full items-center justify-center gap-2 sm:w-auto"
          data-testid="analysis-submit"
          :disabled="isSubmitting || mvBusy"
          @click="geometryMode ? submitGeometryAnalysis() : radiusMode ? submitRadiusAnalysis() : submitAnalysis()"
        >
          <span v-if="isSubmitting" class="inline-flex items-center gap-2">
            <span
              class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
            ></span>
            Gerando...
          </span>
          <span v-else>Gerar análise</span>
        </UiButton>
        <div v-if="message" class="text-xs text-muted-foreground">{{ message }}</div>
      </div>

      <div v-else class="mt-4" data-testid="gta-section">
        <GtaUploadPanel
          v-if="!gtaResult"
          :loading="gtaLoading"
          :error="gtaError"
          @file="onGtaFile"
          @invalid="onGtaInvalid"
        />
        <template v-else>
          <GtaReviewPanel
            :gta="gtaResult.gta"
            :match="gtaResult.match"
            :submitting="gtaSubmitting"
            @generate="onGtaGenerate"
          />
          <button
            type="button"
            class="mt-3 text-xs font-medium text-emerald-700 hover:underline"
            data-testid="gta-reset"
            @click="resetGta"
          >
            Enviar outra GTA
          </button>
        </template>
        <div v-if="gtaError && gtaResult" class="mt-2 text-xs text-red-500">
          {{ gtaError }}
        </div>
      </div>
    </section>

    <section v-else class="search-card rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6">
      <div
        v-if="mvBusy"
        class="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700 search-controls"
      >
        Base geoespacial em atualização. A busca por CARs está temporariamente indisponível.
      </div>

      <div class="mb-4 flex flex-wrap gap-2 search-controls">
        <UiButton
          size="sm"
          :variant="carSearchMode === 'radius' ? 'default' : 'outline'"
          data-testid="car-radius-search-mode"
          @click="setCarSearchMode('radius')"
        >
          <MapPin class="mr-2 h-4 w-4" /> Busca por coordenada
        </UiButton>
        <UiButton
          size="sm"
          :variant="carSearchMode === 'geometry' ? 'default' : 'outline'"
          data-testid="car-file-search-mode"
          @click="setCarSearchMode('geometry')"
        >
          <Upload class="mr-2 h-4 w-4" /> Busca por arquivo
        </UiButton>
      </div>

      <div v-if="carSearchMode === 'geometry'" class="mb-3 grid gap-3 search-controls">
        <label
          for="car-search-file"
          class="flex cursor-pointer flex-col gap-2 rounded-xl border border-dashed border-border bg-background p-4 transition hover:border-emerald-400"
        >
          <span class="flex items-center gap-2 text-sm font-medium">
            <Upload class="h-4 w-4" /> Selecionar KML, KMZ ou shapefile ZIP
          </span>
          <span class="text-xs text-muted-foreground">
            O arquivo será usado apenas para localizar os CARs intersectados. Se tiver só um ponto, a busca usa a
            coordenada com raio de {{ searchRadiusKm }} km.
          </span>
          <span class="truncate text-xs font-medium">
            {{ carSearchGeometryFile?.name ?? "Nenhum arquivo selecionado" }}
          </span>
          <input
            id="car-search-file"
            data-testid="car-search-file"
            class="sr-only"
            type="file"
            accept=".kml,.kmz,.zip,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/zip"
            @change="onCarSearchGeometryFileChange"
          />
        </label>
        <div v-if="carSearchGeometryMessage" class="text-xs text-red-500">
          {{ carSearchGeometryMessage }}
        </div>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="sm"
            data-testid="car-file-search-submit"
            :disabled="mvBusy || searchBusy || !carSearchGeometryFile"
            @click="searchCarsByFile"
          >
            <Loader2 v-if="searchBusy" class="mr-2 h-4 w-4 animate-spin" />
            Buscar CARs
          </UiButton>
          <UiButton size="sm" :disabled="!analysisForm.carKey || mvBusy || searchBusy" @click="goToAnalysisTab">
            Gerar análise
          </UiButton>
          <UiButton
            size="sm"
            variant="outline"
            :disabled="!canExportSearch || searchBusy || mapLoading || pngBusy"
            @click="downloadSearchPng"
          >
            <Loader2 v-if="pngBusy" class="mr-2 h-3.5 w-3.5 animate-spin" />
            {{ pngBusy ? "Gerando PNG" : "Baixar PNG" }}
          </UiButton>
          <UiButton
            size="sm"
            variant="outline"
            data-testid="download-search-csv"
            :disabled="!activeSearch || searchBusy || csvBusy"
            @click="downloadSearchCsv"
          >
            <Loader2 v-if="csvBusy" class="mr-2 h-3.5 w-3.5 animate-spin" />
            {{ csvBusy ? "Gerando CSV" : "Baixar CSV" }}
          </UiButton>
          <UiButton
            size="sm"
            variant="outline"
            data-testid="download-search-kml"
            :disabled="!activeSearch || searchBusy || kmlBusy"
            @click="openKmlDialog"
          >
            <Loader2 v-if="kmlBusy" class="mr-2 h-3.5 w-3.5 animate-spin" />
            {{ kmlBusy ? "Gerando KML" : "Baixar KML" }}
          </UiButton>
        </div>
      </div>

      <!-- DESKTOP controls (unchanged behavior) -->
      <div v-else class="hidden md:block">
        <div class="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(220px,280px)] search-controls">
          <div>
            <UiLabel>Latitude</UiLabel>
            <UiInput
              :model-value="center.lat"
              data-testid="gps-lat"
              placeholder="-10.0000 ou 10° 00' 00&quot; S"
              @update:model-value="onSearchLatInput"
            />
          </div>
          <div>
            <UiLabel>Longitude</UiLabel>
            <div class="flex gap-2">
              <UiInput
                :model-value="center.lng"
                data-testid="gps-lng"
                placeholder="-50.0000 ou 50° 00' 00&quot; W"
                @update:model-value="onSearchLngInput"
              />
              <UiButton
                size="icon"
                variant="outline"
                data-testid="gps-button"
                class="shrink-0"
                :disabled="mvBusy || gpsLoading || searchBusy"
                title="Usar minha localização"
                aria-label="Usar minha localização"
                @click="useMyLocation"
              >
                <Loader2 v-if="gpsLoading" class="h-4 w-4 animate-spin" />
                <LocateFixed v-else class="h-4 w-4" />
              </UiButton>
            </div>
          </div>
          <label class="flex min-w-0 flex-col gap-2">
            <span class="text-sm font-medium">Raio</span>
            <div class="search-radius-card">
              <input
                v-model.number="searchRadiusKm"
                data-testid="search-radius"
                class="search-radius-slider"
                type="range"
                min="1"
                max="50"
                step="1"
              />
              <span class="search-radius-pill">{{ searchRadiusKm }} km</span>
            </div>
          </label>
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-2 search-controls">
          <UiButton size="sm" :disabled="!canSearch || mvBusy || searchBusy" @click="searchCars">
            Buscar CARs
          </UiButton>
          <UiButton
            size="sm"
            class="shadow-sm"
            :class="!analysisForm.carKey || mvBusy || searchBusy ? 'opacity-50' : ''"
            :disabled="!analysisForm.carKey || mvBusy || searchBusy"
            @click="goToAnalysisTab"
          >
            Gerar análise
          </UiButton>
          <UiButton
            size="sm"
            variant="outline"
            :disabled="!canExportSearch || searchBusy || mapLoading || pngBusy"
            @click="downloadSearchPng"
          >
            <Loader2 v-if="pngBusy" class="mr-2 h-3.5 w-3.5 animate-spin" />
            {{ pngBusy ? "Gerando PNG" : "Baixar PNG" }}
          </UiButton>
          <UiButton
            size="sm"
            variant="outline"
            data-testid="download-search-csv"
            :disabled="!activeSearch || searchBusy || csvBusy"
            @click="downloadSearchCsv"
          >
            <Loader2 v-if="csvBusy" class="mr-2 h-3.5 w-3.5 animate-spin" />
            {{ csvBusy ? "Gerando CSV" : "Baixar CSV" }}
          </UiButton>
          <UiButton
            size="sm"
            variant="outline"
            data-testid="download-search-kml"
            :disabled="!activeSearch || searchBusy || kmlBusy"
            @click="openKmlDialog"
          >
            <Loader2 v-if="kmlBusy" class="mr-2 h-3.5 w-3.5 animate-spin" />
            {{ kmlBusy ? "Gerando KML" : "Baixar KML" }}
          </UiButton>
          <label
            class="ml-auto inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground"
            data-testid="hide-unselected-toggle"
          >
            <input v-model="hideUnselectedCars" type="checkbox" class="h-4 w-4 accent-emerald-600" />
            <span>Ocultar CARs não selecionados</span>
          </label>
          <label
            class="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground"
            data-testid="auto-zoom-toggle"
          >
            <input v-model="searchAutoZoom" type="checkbox" class="h-4 w-4 accent-emerald-600" />
            <span>Auto zoom</span>
          </label>
        </div>
        <div v-if="searchMessage" class="mt-2 text-xs text-muted-foreground search-controls">
          {{ searchMessage }}
        </div>
      </div>

      <!-- MOBILE: post-search header (only after the first results exist) -->
      <div v-if="hasSearchResults && carSearchMode === 'radius'" class="md:hidden">
        <div class="mb-2 flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <UiButton size="sm" variant="outline" class="gap-2" @click="adjustSheetOpen = true">
              <SlidersHorizontal class="h-4 w-4" /> Ajustar busca
            </UiButton>
            <UiButton
              size="icon"
              variant="outline"
              :disabled="mvBusy || gpsLoading || searchBusy"
              aria-label="Usar minha localização"
              @click="useMyLocation"
            >
              <Loader2 v-if="gpsLoading" class="h-4 w-4 animate-spin" />
              <LocateFixed v-else class="h-4 w-4" />
            </UiButton>
          </div>
          <span class="truncate text-xs text-muted-foreground">
            {{ center.lat && center.lng ? `${center.lat}, ${center.lng} · ${searchRadiusKm} km` : "" }}
          </span>
        </div>
        <p v-if="searchMessage" class="mb-2 text-xs text-muted-foreground">{{ searchMessage }}</p>
      </div>

      <!-- MAP (shared; expands to fullscreen on mobile) -->
      <div :class="mapExpanded ? 'fixed inset-0 z-[60] bg-background p-2 pb-safe-3' : 'search-map-frame mt-1 md:mt-3'">
        <!-- INITIAL location entry (mobile, before the first search) -->
        <div
          v-if="showLocationEntry"
          class="flex h-full w-full flex-col justify-center gap-4 rounded-xl border border-border bg-muted/10 p-5"
        >
          <div>
            <div class="text-base font-semibold">Onde buscar?</div>
            <div class="mt-1 text-xs text-muted-foreground">
              Use sua localização ou informe a coordenada para buscar CARs.
            </div>
          </div>
          <UiButton
            class="w-full gap-2"
            data-testid="entry-gps"
            :disabled="mvBusy || gpsLoading || searchBusy"
            @click="useMyLocation"
          >
            <Loader2 v-if="gpsLoading" class="h-4 w-4 animate-spin" />
            <LocateFixed v-else class="h-4 w-4" />
            Usar minha localização
          </UiButton>
          <div>
            <UiLabel for="entry-coord">Latitude, longitude</UiLabel>
            <UiInput
              id="entry-coord"
              :model-value="combinedCoord"
              inputmode="text"
              placeholder="-22.004475, -49.198096"
              @update:model-value="onCombinedCoordInput"
            />
          </div>
          <UiButton
            class="w-full gap-2"
            data-testid="entry-search"
            :disabled="!canSearch || mvBusy || searchBusy"
            @click="searchCars"
          >
            <Loader2 v-if="searchBusy" class="h-4 w-4 animate-spin" />
            Buscar CARs
          </UiButton>
          <p v-if="searchMessage" class="text-xs text-muted-foreground">{{ searchMessage }}</p>
        </div>

        <!-- MAP (desktop always; mobile after the first results) -->
        <div v-else class="relative h-full w-full">
          <CarSelectMap
            ref="searchMapRef"
            v-model:selected-car-key="analysisForm.carKey"
            :center="centerValue"
            :active-search="activeSearch"
            :fallback-features="fallbackCars"
            :disabled="mvBusy"
            :hide-unselected-cars="hideUnselectedCars"
            :loading="searchBusy"
            :auto-zoom-on-export="searchAutoZoom"
            @center-change="updateCenter"
            @search-here="searchCarsFromMap"
            @loading-change="onMapLoadingChange"
          />
          <!-- Expand / collapse toggle (touch only) -->
          <UiButton
            v-if="isCoarsePointer"
            size="icon"
            variant="outline"
            class="absolute right-3 top-3 z-30 bg-background/92"
            :aria-label="mapExpanded ? 'Recolher mapa' : 'Expandir mapa'"
            @click="toggleMapExpanded"
          >
            <Minimize2 v-if="mapExpanded" class="h-4 w-4" />
            <Maximize2 v-else class="h-4 w-4" />
          </UiButton>
        </div>
      </div>

      <!-- MOBILE sticky contextual CTA (only once the map/results exist) -->
      <div
        v-if="hasSearchResults"
        class="sticky bottom-0 z-30 -mx-4 mt-3 flex gap-2 border-t border-border bg-card/95 px-4 pb-safe-3 pt-3 backdrop-blur md:hidden"
        :class="mapExpanded ? 'hidden' : ''"
      >
        <UiButton
          v-if="!analysisForm.carKey && carSearchMode === 'radius'"
          class="flex-1 gap-2"
          data-testid="search-at-center"
          :disabled="mvBusy || searchBusy"
          @click="searchAtMapCenter"
        >
          <Loader2 v-if="searchBusy" class="h-4 w-4 animate-spin" />
          <Search v-else class="h-4 w-4" />
          Buscar neste ponto
        </UiButton>
        <UiButton
          v-else-if="analysisForm.carKey"
          class="flex-1"
          :disabled="mvBusy || searchBusy"
          @click="goToAnalysisTab"
        >
          Gerar análise
        </UiButton>
      </div>

      <!-- MOBILE "Ajustar busca" bottom sheet -->
      <UiSheet :open="adjustSheetOpen" side="bottom" label="Ajustar busca" @close="adjustSheetOpen = false">
        <div class="grid gap-3 px-4 pt-3">
          <div class="text-sm font-semibold">Ajustar busca</div>
          <div>
            <UiLabel for="adjust-coord">Latitude, longitude</UiLabel>
            <UiInput
              id="adjust-coord"
              :model-value="combinedCoord"
              inputmode="text"
              placeholder="-22.004475, -49.198096"
              @update:model-value="onCombinedCoordInput"
            />
          </div>
          <UiButton
            variant="outline"
            class="gap-2"
            :disabled="mvBusy || gpsLoading || searchBusy"
            @click="useMyLocation"
          >
            <Loader2 v-if="gpsLoading" class="h-4 w-4 animate-spin" />
            <LocateFixed v-else class="h-4 w-4" />
            Usar minha localização
          </UiButton>
          <label class="flex flex-col gap-2">
            <span class="text-sm font-medium">Raio: {{ searchRadiusKm }} km</span>
            <input
              v-model.number="searchRadiusKm"
              class="search-radius-slider"
              type="range"
              min="1"
              max="50"
              step="1"
            />
          </label>
          <div class="grid grid-cols-2 gap-2">
            <label class="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-3 text-xs font-medium">
              <input v-model="hideUnselectedCars" type="checkbox" class="h-5 w-5 accent-emerald-600" />
              <span>Ocultar não selec.</span>
            </label>
            <label class="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-3 text-xs font-medium">
              <input v-model="searchAutoZoom" type="checkbox" class="h-5 w-5 accent-emerald-600" />
              <span>Auto zoom</span>
            </label>
          </div>
          <UiButton
            class="mt-1"
            data-testid="sheet-search"
            :disabled="!canSearch || mvBusy || searchBusy"
            @click="searchCarsFromSheet"
          >
            Buscar CARs
          </UiButton>
          <UiButton
            variant="outline"
            :disabled="!canExportSearch || searchBusy || mapLoading || pngBusy"
            @click="downloadSearchPng"
          >
            <Loader2 v-if="pngBusy" class="mr-2 h-3.5 w-3.5 animate-spin" />
            {{ pngBusy ? "Gerando PNG" : "Baixar PNG" }}
          </UiButton>
        </div>
      </UiSheet>
    </section>

    <UiDialog :open="kmlDialogOpen" @close="kmlDialogOpen = false">
      <UiDialogHeader>
        <UiDialogTitle>Baixar KML</UiDialogTitle>
        <UiDialogDescription>
          {{
            analysisForm.carKey
              ? "O KML deve conter todos os CARs da busca ou só o CAR selecionado?"
              : "Nenhum CAR selecionado no mapa. O KML terá todos os CARs da busca."
          }}
        </UiDialogDescription>
      </UiDialogHeader>
      <UiDialogFooter class="flex flex-wrap items-center justify-end gap-2 p-4">
        <UiButton variant="outline" @click="kmlDialogOpen = false"> Cancelar </UiButton>
        <UiButton variant="outline" data-testid="download-kml-all" @click="downloadSearchKml('all')">
          Todos os CARs
        </UiButton>
        <UiButton
          v-if="analysisForm.carKey"
          data-testid="download-kml-selected"
          @click="downloadSearchKml('selected')"
        >
          Só o selecionado
        </UiButton>
      </UiDialogFooter>
    </UiDialog>

    <UiDialog :open="confirmMissingOpen" @close="confirmMissingOpen = false">
      <UiDialogHeader>
        <UiDialogTitle>Continuar sem dados?</UiDialogTitle>
        <UiDialogDescription>
          Você não preencheu Nome da fazenda nem documentos. Deseja continuar mesmo assim?
        </UiDialogDescription>
      </UiDialogHeader>
      <UiDialogFooter class="flex items-center justify-end gap-2 p-4">
        <UiButton variant="outline" :disabled="isSubmitting" @click="confirmMissingOpen = false"> Voltar </UiButton>
        <UiButton :disabled="isSubmitting" @click="confirmMissingAndSubmit"> Continuar </UiButton>
      </UiDialogFooter>
    </UiDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import type { Geometry } from "geojson";
import { useRoute, useRouter } from "vue-router";
import {
  FileText,
  LocateFixed,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Search,
  SlidersHorizontal,
  Upload,
} from "lucide-vue-next";
import {
  Button as UiButton,
  Dialog as UiDialog,
  DialogDescription as UiDialogDescription,
  DialogFooter as UiDialogFooter,
  DialogHeader as UiDialogHeader,
  DialogTitle as UiDialogTitle,
  Input as UiInput,
  Label as UiLabel,
  Sheet as UiSheet,
} from "@/components/ui";
import { useCoarsePointer } from "@/composables/useCoarsePointer";
import { http } from "@/api/http";
import { unwrapData, unwrapPaged, type ApiEnvelope } from "@/api/envelope";
import AnalysisCategorySelect from "@/components/analyses/AnalysisCategorySelect.vue";
import GtaUploadPanel from "@/components/gta/GtaUploadPanel.vue";
import GtaReviewPanel from "@/components/gta/GtaReviewPanel.vue";
import { extractGta, generateGtaAnalysis, type GtaExtractResponse } from "@/api/gta";
import CarSelectMap from "@/components/maps/CarSelectMap.vue";
import { isValidCpfCnpj, sanitizeDoc } from "@/lib/doc-utils";
import { mvBusy } from "@/state/landwatch-status";
import { parseSearchQuery, serializeSearchQuery } from "@/lib/search-query";
import { validateGeometryFile } from "@/features/analyses/geometry-file";
import { filenameFromContentDisposition, saveBlobAsFile } from "@/lib/downloads";

type CarSearchVectorSource = {
  tiles: string[];
  bounds: [number, number, number, number];
  minzoom: number;
  maxzoom: number;
  sourceLayer: string;
  subjectSourceLayer?: string | null;
  promoteId?: string | null;
};

type CarSearchVectorMapResponse = {
  searchId: string;
  expiresAt: string;
  renderMode: "mvt";
  stats: { totalFeatures: number };
  searchMode?: "radius" | "geometry";
  featureBounds?: [number, number, number, number] | null;
  subjectBounds?: [number, number, number, number] | null;
  vectorSource: CarSearchVectorSource;
  searchCenter: { lat: number; lng: number };
  searchRadiusMeters?: number;
  analysisDate?: string;
};

type CarFallbackFeature = {
  feature_key: string;
  geom: Geometry;
};

type FarmDocument = {
  id: string;
  docType: "CPF" | "CNPJ";
  docNormalized: string;
};

type Farm = {
  id: string;
  name: string;
  carKey: string;
  orgName?: string | null;
  documents?: FarmDocument[];
};

const router = useRouter();
const route = useRoute();

const isSubmitting = ref(false);
const confirmMissingOpen = ref(false);
const radiusMode = ref(false);
const radiusName = ref("");
const geometryMode = ref(false);
const geometryName = ref("");
const geometryFile = ref<File | null>(null);
const geometryMessage = ref("");
const carSearchMode = ref<"radius" | "geometry">("radius");
const carSearchGeometryFile = ref<File | null>(null);
const carSearchGeometryMessage = ref("");

// --- Análise por GTA mode ---
const gtaMode = ref(false);
const gtaLoading = ref(false);
const gtaSubmitting = ref(false);
const gtaError = ref<string | null>(null);
const gtaResult = ref<GtaExtractResponse | null>(null);

function resetGta() {
  gtaResult.value = null;
  gtaError.value = null;
  gtaLoading.value = false;
}
function toggleRadiusMode() {
  radiusMode.value = !radiusMode.value;
  if (radiusMode.value) {
    gtaMode.value = false;
    geometryMode.value = false;
  }
}
function toggleGeometryMode() {
  geometryMode.value = !geometryMode.value;
  if (geometryMode.value) {
    radiusMode.value = false;
    gtaMode.value = false;
  }
}
function toggleGtaMode() {
  gtaMode.value = !gtaMode.value;
  if (gtaMode.value) {
    radiusMode.value = false;
    geometryMode.value = false;
    resetGta();
  }
}
function onGeometryFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  geometryFile.value = file;
  geometryMessage.value = validateGeometryFile(file) ?? "";
}
function setCarSearchMode(mode: "radius" | "geometry") {
  if (carSearchMode.value === mode) return;
  carSearchMode.value = mode;
  analysisForm.carKey = "";
  activeSearch.value = null;
  fallbackCars.value = [];
  searchMessage.value = "";
}
function onCarSearchGeometryFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  carSearchGeometryFile.value = file;
  carSearchGeometryMessage.value = validateGeometryFile(file) ?? "";
}
function onGtaInvalid(msg: string) {
  gtaError.value = msg;
}
async function onGtaFile(file: File) {
  gtaError.value = null;
  gtaLoading.value = true;
  try {
    gtaResult.value = await extractGta(file);
  } catch (e: any) {
    gtaError.value = e?.response?.data?.error?.message ?? "Falha ao extrair a GTA.";
  } finally {
    gtaLoading.value = false;
  }
}
async function onGtaGenerate(payload: {
  carKey: string;
  matchKind: "matched_with_car" | "matched_no_car" | "none" | "unavailable";
  fornecedorId?: string;
}) {
  if (!gtaResult.value) return;
  gtaSubmitting.value = true;
  gtaError.value = null;
  try {
    const { analysisId } = await generateGtaAnalysis({
      ...payload,
      origem: gtaResult.value.gta.origem,
    });
    await router.push(`/analyses/${analysisId}`);
  } catch (e: any) {
    gtaError.value = e?.response?.data?.error?.message ?? "Falha ao gerar a análise.";
  } finally {
    gtaSubmitting.value = false;
  }
}

const center = reactive({ lat: "", lng: "" });
const parsedCenter = ref({ lat: -15.5, lng: -55.5 });
const centerValue = computed(() => parsedCenter.value);
const searchMessage = ref("");
const gpsLoading = ref(false);
const searchBusy = ref(false);
const mapLoading = ref(false);
const pngBusy = ref(false);
const csvBusy = ref(false);
const kmlBusy = ref(false);
const kmlDialogOpen = ref(false);
const searchRadiusKm = ref(5);
// Radius-mode pill: meters below 1 km (e.g. "500 m"), km otherwise ("2 km").
const radiusPillLabel = computed(() => {
  const km = searchRadiusKm.value;
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km} km`;
});
// Radius mode allows 0.1–5 km; CAR-search mode allows 1–50 km. When the mode
// toggles, clamp so a value valid in one range isn't out-of-range in the other.
watch(radiusMode, (isRadius) => {
  if (isRadius) {
    if (searchRadiusKm.value > 5) searchRadiusKm.value = 5;
    if (searchRadiusKm.value < 0.1) searchRadiusKm.value = 0.1;
  } else if (searchRadiusKm.value < 1) {
    searchRadiusKm.value = 1;
  }
});
const hideUnselectedCars = ref(false);
const searchAutoZoom = ref(true);
const activeSearch = ref<CarSearchVectorMapResponse | null>(null);
const fallbackCars = ref<CarFallbackFeature[]>([]);
const searchMapRef = ref<InstanceType<typeof CarSelectMap> | null>(null);
// CarSelectMap requires v-model:selected-car-key; radius mode has no CAR
// selection, so this sink absorbs the binding without touching analysisForm.
const radiusMapNoop = ref("");
const { isCoarsePointer } = useCoarsePointer();
const adjustSheetOpen = ref(false);
const mapExpanded = ref(false);
const combinedCoord = ref("");

const hasSearchResults = computed(() => Boolean(activeSearch.value?.vectorSource) || fallbackCars.value.length > 0);
// Mobile opens location-first (entry panel) rather than an empty map: before the
// first search the map isn't initialized, so a crosshair / "Buscar neste ponto"
// CTA would be dead. The map (and that CTA) appear only once results exist.
const showLocationEntry = computed(
  () =>
    carSearchMode.value === "radius" && isCoarsePointer.value && viewMode.value === "search" && !hasSearchResults.value,
);

function onCombinedCoordInput(value: string) {
  combinedCoord.value = value ?? "";
  // Reuse the existing parser: it accepts "lat, lng" and fills both center fields.
  onSearchLatInput(value ?? "");
}

function toggleMapExpanded() {
  mapExpanded.value = !mapExpanded.value;
  void nextTick(() => searchMapRef.value?.refresh());
}

async function searchAtMapCenter() {
  if (mvBusy.value) {
    searchMessage.value = "Base geoespacial em atualização. Aguarde para buscar CARs.";
    return;
  }
  if (searchBusy.value) return;
  const c = searchMapRef.value?.getMapCenter();
  if (!c) {
    searchMessage.value = "Mapa ainda não está pronto.";
    return;
  }
  await runCarSearch({ lat: c.lat, lng: c.lng, radiusMeters: searchRadiusKm.value * 1000 });
}

async function searchCarsFromSheet() {
  // Don't close on an invalid/blocked attempt. `searchCars()` already no-ops on
  // mvBusy / invalid coords (setting searchMessage); only close once it actually
  // ran. The sheet "Buscar" button is also :disabled on !canSearch / mvBusy /
  // searchBusy, so this is the second guard, not the only one.
  if (mvBusy.value || searchBusy.value || !canSearch.value) return;
  adjustSheetOpen.value = false;
  await searchCars();
}

const canSearch = computed(() => {
  return parseCoordinate(center.lat, "lat") !== null && parseCoordinate(center.lng, "lng") !== null;
});
const canExportSearch = computed(() => Boolean(activeSearch.value?.vectorSource) || fallbackCars.value.length > 0);
const analysisCategoryId = ref("");
const analysisForm = reactive({
  farmId: "",
  farmName: "",
  farmOrgName: "",
  carKey: "",
  documents: [] as string[],
  analysisDate: "",
});
const docInput = ref("");
const message = ref("");
const autoFillLoading = ref(false);
const autoFillMessage = ref("");
const farmDocuments = ref<FarmDocument[]>([]);
const isDocSelected = (digits: string) => {
  return analysisForm.documents.includes(digits);
};

const viewMode = computed<"analysis" | "search">(() => {
  return route.path.startsWith("/analyses/search") ? "search" : "analysis";
});

const missingOptionalInfo = computed(() => {
  if (analysisForm.farmId) return false;
  return !analysisForm.farmName.trim() && analysisForm.documents.length === 0;
});

async function loadFarm(id: string) {
  const res = await http.get<ApiEnvelope<Farm>>(`/v1/farms/${id}`);
  const farm = unwrapData(res.data);
  analysisForm.farmId = farm.id;
  analysisForm.farmName = farm.name;
  analysisForm.farmOrgName = farm.orgName ?? "";
  analysisForm.carKey = farm.carKey;
  farmDocuments.value = farm.documents ?? [];
}

let autoFillRequestId = 0;

function getAutoFillState() {
  const hasCar = Boolean(analysisForm.carKey.trim());
  const docDigits = sanitizeDoc(docInput.value ?? "");
  const hasDoc = analysisForm.documents.length > 0 || Boolean(docDigits);
  const hasName = Boolean(analysisForm.farmName.trim());
  const filledCount = [hasCar, hasDoc, hasName].filter(Boolean).length;
  return { hasCar, hasDoc, hasName, filledCount };
}

function isCarKeyComplete(value: string) {
  const cleaned = value.replace(/[^A-Z0-9]/gi, "");
  return cleaned.length === 41;
}

function resolveAutoFillQuery(): { type: "car" | "doc"; value: string } | null {
  const state = getAutoFillState();
  if (state.filledCount !== 1) return null;
  const digits = sanitizeDoc(docInput.value ?? "");
  if (digits && isValidCpfCnpj(digits)) return { type: "doc", value: digits };
  if (isCarKeyComplete(analysisForm.carKey)) {
    return { type: "car", value: analysisForm.carKey.trim() };
  }
  return null;
}

async function autoFillFarm(query: { type: "car" | "doc"; value: string }) {
  if (analysisForm.farmId) return;
  const requestId = (autoFillRequestId += 1);
  autoFillLoading.value = true;
  autoFillMessage.value = "Buscando dados da fazenda...";
  try {
    let match: Farm | undefined;
    if (query.type === "car") {
      const res = await http.get<ApiEnvelope<Farm>>("/v1/farms/by-car", {
        params: { carKey: query.value },
      });
      if (requestId !== autoFillRequestId) return;
      match = unwrapData(res.data);
    } else {
      const res = await http.get<ApiEnvelope<Farm[]>>("/v1/farms", {
        params: { q: query.value, page: 1, pageSize: 1, includeDocs: true },
      });
      if (requestId !== autoFillRequestId) return;
      match = unwrapPaged(res.data).rows[0];
    }
    if (!match) {
      autoFillMessage.value = "";
      analysisForm.farmOrgName = "";
      farmDocuments.value = [];
      return;
    }
    analysisForm.farmId = match.id;
    analysisForm.farmOrgName = match.orgName ?? "";
    if (!analysisForm.farmName.trim()) {
      analysisForm.farmName = match.name ?? "";
    }
    if (!analysisForm.carKey.trim()) {
      analysisForm.carKey = maskCarKey(match.carKey ?? "");
    }
    farmDocuments.value = match.documents ?? [];
    autoFillMessage.value = "Dados da fazenda preenchidos.";
  } catch {
    if (requestId === autoFillRequestId) {
      autoFillMessage.value = "";
      farmDocuments.value = [];
    }
  } finally {
    if (requestId === autoFillRequestId) {
      autoFillLoading.value = false;
    }
  }
}

async function triggerAutoFill(forced?: { type: "car" | "doc"; value: string }) {
  if (analysisForm.farmId) return;
  const state = getAutoFillState();
  if (state.filledCount === 0) {
    autoFillMessage.value = "";
    farmDocuments.value = [];
    return;
  }
  if (state.filledCount !== 1) {
    autoFillMessage.value = "";
    return;
  }
  const query = forced ?? resolveAutoFillQuery();
  if (!query) {
    autoFillMessage.value = "";
    return;
  }
  await autoFillFarm(query);
}

async function submitAnalysis() {
  message.value = "";
  if (isSubmitting.value) return;
  commitDocIfValid();
  if (mvBusy.value) {
    message.value = "Base geoespacial em atualização. Aguarde para continuar.";
    return;
  }
  if (!analysisForm.carKey.trim()) {
    message.value = "Selecione um CAR para continuar.";
    return;
  }
  if (analysisForm.farmId && !analysisForm.farmName.trim()) {
    message.value = "Nome da fazenda é obrigatório.";
    return;
  }
  if (docError.value) {
    message.value = docError.value;
    return;
  }
  if (dateError.value) {
    message.value = "Data inválida.";
    return;
  }
  if (missingOptionalInfo.value) {
    confirmMissingOpen.value = true;
    return;
  }
  await performSubmit();
}

async function performSubmit() {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  message.value = "Criando análise...";
  const normalizedDate = normalizeAnalysisDate(analysisForm.analysisDate);
  const documents = analysisForm.documents.length ? [...analysisForm.documents] : undefined;
  const farmName = analysisForm.farmName?.trim() || undefined;
  const payload = {
    carKey: analysisForm.carKey.trim(),
    documents,
    analysisCategoryId: analysisCategoryId.value || undefined,
    analysisDate: normalizedDate,
    farmId: analysisForm.farmId || undefined,
    farmName,
  };
  try {
    const res = await http.post<ApiEnvelope<{ analysisId: string }>>("/v1/analyses", payload);
    const created = unwrapData(res.data);
    message.value = "Análise criada. Aguardando processamento.";
    await router.push(`/analyses/${created.analysisId}`);
  } catch (err: any) {
    const apiMessage = err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao criar análise.";
    message.value = apiMessage;
  } finally {
    isSubmitting.value = false;
  }
}

async function submitRadiusAnalysis() {
  message.value = "";
  if (isSubmitting.value) return;
  commitDocIfValid();
  if (mvBusy.value) {
    message.value = "Base geoespacial em atualização. Aguarde para continuar.";
    return;
  }
  const name = radiusName.value.trim();
  if (!name) {
    message.value = "Nome da análise é obrigatório.";
    return;
  }
  const lat = parseCoordinate(center.lat, "lat");
  const lng = parseCoordinate(center.lng, "lng");
  if (lat === null || lng === null) {
    message.value = "Informe coordenadas válidas (latitude e longitude).";
    return;
  }
  if (docError.value) {
    message.value = docError.value;
    return;
  }
  if (dateError.value) {
    message.value = "Data inválida.";
    return;
  }
  isSubmitting.value = true;
  message.value = "Criando análise...";
  const payload = {
    lat,
    lng,
    radiusMeters: Math.round(searchRadiusKm.value * 1000),
    name,
    analysisCategoryId: analysisCategoryId.value || undefined,
    documents: analysisForm.documents.length ? [...analysisForm.documents] : undefined,
    analysisDate: normalizeAnalysisDate(analysisForm.analysisDate),
  };
  try {
    const res = await http.post<ApiEnvelope<{ analysisId: string }>>("/v1/analyses/radius", payload);
    const created = unwrapData(res.data);
    message.value = "Análise criada. Aguardando processamento.";
    if (created?.analysisId) {
      await router.push(`/analyses/${created.analysisId}`);
    }
  } catch (err: any) {
    message.value = err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao criar análise.";
  } finally {
    isSubmitting.value = false;
  }
}

async function submitGeometryAnalysis() {
  message.value = "";
  if (isSubmitting.value) return;
  commitDocIfValid();
  if (mvBusy.value) {
    message.value = "Base geoespacial em atualização. Aguarde para continuar.";
    return;
  }
  const name = geometryName.value.trim();
  if (!name) {
    message.value = "Nome da análise é obrigatório.";
    return;
  }
  const fileError = validateGeometryFile(geometryFile.value);
  if (fileError) {
    geometryMessage.value = fileError;
    return;
  }
  if (docError.value) {
    message.value = docError.value;
    return;
  }
  if (dateError.value) {
    message.value = "Data inválida.";
    return;
  }
  isSubmitting.value = true;
  message.value = "Criando análise...";
  const formData = new FormData();
  formData.append("file", geometryFile.value!);
  formData.append("name", name);
  if (analysisCategoryId.value) formData.append("analysisCategoryId", analysisCategoryId.value);
  const normalizedDate = normalizeAnalysisDate(analysisForm.analysisDate);
  if (normalizedDate) formData.append("analysisDate", normalizedDate);
  if (analysisForm.documents.length) {
    formData.append("documents", JSON.stringify(analysisForm.documents));
  }
  try {
    const res = await http.post<ApiEnvelope<{ analysisId: string }>>("/v1/analyses/geometry", formData);
    const created = unwrapData(res.data);
    message.value = "Análise criada. Aguardando processamento.";
    if (created?.analysisId) {
      await router.push(`/analyses/${created.analysisId}`);
    }
  } catch (err: any) {
    message.value =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao criar análise por arquivo.";
  } finally {
    isSubmitting.value = false;
  }
}

async function confirmMissingAndSubmit() {
  confirmMissingOpen.value = false;
  await performSubmit();
}

async function goToAnalysisTab() {
  await router.push({
    path: "/analyses/new",
    query: analysisForm.carKey ? { carKey: analysisForm.carKey } : undefined,
  });
}

async function fetchLegacyCarsFallback(lat: number, lng: number) {
  const res = await http.get<ApiEnvelope<CarFallbackFeature[]>>("/v1/cars/point", {
    params: {
      lat,
      lng,
      tolerance: 0.0001,
    },
  });
  return unwrapData(res.data);
}

function currentSearchPayload() {
  const parsedLat = parseCoordinate(center.lat, "lat");
  const parsedLng = parseCoordinate(center.lng, "lng");
  if (parsedLat === null || parsedLng === null) {
    return null;
  }
  return {
    lat: parsedLat,
    lng: parsedLng,
    radiusMeters: searchRadiusKm.value * 1000,
  };
}

async function runCarSearch(payload: { lat: number; lng: number; radiusMeters: number }) {
  searchBusy.value = true;
  searchMessage.value = "";
  analysisForm.carKey = "";
  activeSearch.value = null;
  fallbackCars.value = [];
  center.lat = payload.lat.toFixed(6);
  center.lng = payload.lng.toFixed(6);
  parsedCenter.value = { lat: payload.lat, lng: payload.lng };

  try {
    const res = await http.post<ApiEnvelope<CarSearchVectorMapResponse>>("/v1/cars/map-searches", payload);
    activeSearch.value = unwrapData(res.data);
    fallbackCars.value = [];
  } catch (err: any) {
    try {
      const fallbackRows = await fetchLegacyCarsFallback(payload.lat, payload.lng);
      fallbackCars.value = fallbackRows;
      activeSearch.value = null;
      const apiMessage = err?.response?.data?.error?.message ?? err?.response?.data?.message ?? null;
      searchMessage.value =
        apiMessage ??
        (searchRadiusKm.value === 5 ? "Modo compatível ativado." : "Modo compatível ativado com raio fixo de 5 km.");
    } catch (fallbackErr: any) {
      fallbackCars.value = [];
      activeSearch.value = null;
      searchMessage.value =
        fallbackErr?.response?.data?.error?.message ??
        fallbackErr?.response?.data?.message ??
        err?.response?.data?.error?.message ??
        err?.response?.data?.message ??
        "Falha ao buscar CARs.";
    }
  } finally {
    searchBusy.value = false;
    syncSearchUrl();
  }
}

async function searchCarsByFile() {
  if (mvBusy.value || searchBusy.value) return;
  const fileError = validateGeometryFile(carSearchGeometryFile.value);
  if (fileError) {
    carSearchGeometryMessage.value = fileError;
    return;
  }
  searchBusy.value = true;
  searchMessage.value = "";
  analysisForm.carKey = "";
  activeSearch.value = null;
  fallbackCars.value = [];
  const formData = new FormData();
  formData.append("file", carSearchGeometryFile.value!);
  // Used by the API only when the file has just a point (coordinate search).
  formData.append("radiusMeters", String(searchRadiusKm.value * 1000));
  try {
    const res = await http.post<ApiEnvelope<CarSearchVectorMapResponse>>("/v1/cars/map-searches/geometry", formData);
    const search = unwrapData(res.data);
    activeSearch.value = search;
    if (Number.isFinite(search.searchCenter?.lat) && Number.isFinite(search.searchCenter?.lng)) {
      center.lat = search.searchCenter.lat.toFixed(6);
      center.lng = search.searchCenter.lng.toFixed(6);
      parsedCenter.value = { ...search.searchCenter };
    }
    if (search.searchRadiusMeters) {
      searchRadiusKm.value = Math.round(search.searchRadiusMeters / 1000);
    }
  } catch (err: any) {
    searchMessage.value =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao buscar CARs pelo arquivo.";
  } finally {
    searchBusy.value = false;
  }
}

async function searchCars() {
  if (mvBusy.value) {
    searchMessage.value = "Base geoespacial em atualização. Aguarde para buscar CARs.";
    return;
  }
  const payload = currentSearchPayload();
  if (!payload) {
    searchMessage.value = "Coordenadas inválidas. Use DD, DMM ou DMS (ex: 23° 26' 44.3\" S).";
    return;
  }
  await runCarSearch(payload);
}

async function searchCarsFromMap(payload: { lat: number; lng: number }) {
  if (mvBusy.value) {
    searchMessage.value = "Base geoespacial em atualização. Aguarde para buscar CARs.";
    return;
  }
  await runCarSearch({
    lat: payload.lat,
    lng: payload.lng,
    radiusMeters: searchRadiusKm.value * 1000,
  });
}

function useMyLocation() {
  if (mvBusy.value) {
    searchMessage.value = "Base geoespacial em atualização. Aguarde para buscar CARs.";
    return;
  }
  if (!("geolocation" in navigator)) {
    searchMessage.value = "Geolocalização indisponível neste dispositivo ou navegador.";
    return;
  }
  gpsLoading.value = true;
  searchMessage.value = "Obtendo localização...";

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      center.lat = lat.toFixed(6);
      center.lng = lng.toFixed(6);
      combinedCoord.value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      parsedCenter.value = { lat, lng };
      gpsLoading.value = false;
      // Auto-run the CAR search as soon as the location is found (mobile + desktop) —
      // no extra "Buscar CARs" tap needed.
      void runCarSearch({ lat, lng, radiusMeters: searchRadiusKm.value * 1000 });
    },
    (err) => {
      if (err?.code === err.PERMISSION_DENIED) {
        searchMessage.value = "Permissão de localização negada.";
      } else if (err?.code === err.TIMEOUT) {
        searchMessage.value = "Tempo esgotado ao obter localização.";
      } else {
        searchMessage.value = "Não foi possível obter a localização.";
      }
      gpsLoading.value = false;
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
  );
}

function onCarInput(value: string) {
  const masked = maskCarKey(value ?? "");
  analysisForm.carKey = masked;
  if (analysisForm.farmId) {
    analysisForm.farmId = "";
    analysisForm.farmOrgName = "";
    farmDocuments.value = [];
  }
}

function onCarCommit() {
  analysisForm.carKey = maskCarKey(analysisForm.carKey ?? "");
  void triggerAutoFill();
}

function onDocInput(value: string) {
  const digits = (value ?? "").replace(/\D/g, "").slice(0, 14);
  docInput.value = maskCpfCnpj(digits);
}

function onDocCommit() {
  const digits = (docInput.value ?? "").replace(/\D/g, "");
  if (!digits) {
    docInput.value = "";
    return;
  }
  if ((digits.length === 11 || digits.length === 14) && isValidCpfCnpj(digits)) {
    addDocument(digits);
    docInput.value = "";
    void triggerAutoFill({ type: "doc", value: digits });
  }
}

function onDateInput(value: string) {
  analysisForm.analysisDate = maskDate(value ?? "");
}

function applySearchCoordinates(lat: number, lng: number) {
  center.lat = lat.toFixed(6);
  center.lng = lng.toFixed(6);
  parsedCenter.value = { lat, lng };
}

function parseCombinedCoordinates(value: string) {
  const raw = value.trim();
  if (!raw) return null;

  const decimalMatch = raw.match(/^\s*([+-]?\d+(?:[.,]\d+)?)\s*[,;\s]\s*([+-]?\d+(?:[.,]\d+)?)\s*$/);
  if (decimalMatch) {
    const lat = parseCoordinate(decimalMatch[1], "lat");
    const lng = parseCoordinate(decimalMatch[2], "lng");
    if (lat !== null && lng !== null) {
      return { lat, lng };
    }
  }

  const hemiMatches: string[] = [];
  let currentChunk = "";
  for (const char of raw.toUpperCase()) {
    currentChunk += char;
    if (/[NSEWO]/.test(char) && /\d/.test(currentChunk)) {
      hemiMatches.push(currentChunk.trim());
      currentChunk = "";
      if (hemiMatches.length === 2) break;
    }
  }
  if (hemiMatches.length < 2) return null;

  const lat = parseCoordinate(hemiMatches[0], "lat");
  const lng = parseCoordinate(hemiMatches[1], "lng");
  if (lat === null || lng === null) return null;
  return { lat, lng };
}

function onSearchLatInput(value: string) {
  const nextValue = value ?? "";
  const combined = parseCombinedCoordinates(nextValue);
  if (combined) {
    applySearchCoordinates(combined.lat, combined.lng);
    return;
  }
  center.lat = nextValue;
}

function onSearchLngInput(value: string) {
  center.lng = value ?? "";
}

function normalizeAnalysisDate(value: string) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
    const [dd, mm, yyyy] = trimmed.split("/");
    return `${yyyy}-${mm}-${dd}`;
  }
  return trimmed;
}

function maskDate(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  let masked = digits;
  if (digits.length > 2) {
    masked = `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  if (digits.length > 4) {
    masked = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  }
  return masked;
}

function maskCarKey(value: string) {
  const cleaned = value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 41);
  const uf = cleaned.slice(0, 2);
  const mid = cleaned.slice(2, 9);
  const tail = cleaned.slice(9);
  let out = uf;
  if (mid) out += `-${mid}`;
  if (tail) out += `-${tail}`;
  return out;
}

function maskCpfCnpj(digits: string) {
  if (digits.length <= 11) {
    const p1 = digits.slice(0, 3);
    const p2 = digits.slice(3, 6);
    const p3 = digits.slice(6, 9);
    const p4 = digits.slice(9, 11);
    let out = p1;
    if (p2) out += `.${p2}`;
    if (p3) out += `.${p3}`;
    if (p4) out += `-${p4}`;
    return out;
  }
  const p1 = digits.slice(0, 2);
  const p2 = digits.slice(2, 5);
  const p3 = digits.slice(5, 8);
  const p4 = digits.slice(8, 12);
  const p5 = digits.slice(12, 14);
  let out = p1;
  if (p2) out += `.${p2}`;
  if (p3) out += `.${p3}`;
  if (p4) out += `/${p4}`;
  if (p5) out += `-${p5}`;
  return out;
}

function formatDoc(doc: string) {
  return maskCpfCnpj(doc ?? "");
}

function parseCoordinate(raw: string | null | undefined, kind: "lat" | "lng") {
  const value = raw?.trim();
  if (!value) return null;
  let normalized = value.toUpperCase().replace(/,/g, ".");
  const hemiMatches = normalized.match(/[NSEWO]/g);
  const hemi = hemiMatches ? hemiMatches[hemiMatches.length - 1] : null;
  normalized = normalized.replace(/[NSEWO]/g, " ");
  const nums = normalized.match(/-?\d+(?:\.\d+)?/g) ?? [];
  if (nums.length === 0) return null;
  const first = nums[0];
  if (!first) return null;
  let sign = first.startsWith("-") ? -1 : 1;
  if (hemi) {
    sign = hemi === "S" || hemi === "W" || hemi === "O" ? -1 : 1;
  }
  const deg = Math.abs(Number(first));
  const minutes = nums.length >= 2 ? Number(nums[1]) : 0;
  const seconds = nums.length >= 3 ? Number(nums[2]) : 0;
  if (Number.isNaN(deg) || Number.isNaN(minutes) || Number.isNaN(seconds)) {
    return null;
  }
  if (nums.length >= 2 && (minutes < 0 || minutes >= 60)) return null;
  if (nums.length >= 3 && (seconds < 0 || seconds >= 60)) return null;
  let decimal = deg;
  if (nums.length === 2) {
    decimal = deg + minutes / 60;
  } else if (nums.length >= 3) {
    decimal = deg + minutes / 60 + seconds / 3600;
  }
  decimal *= sign;
  const limit = kind === "lat" ? 90 : 180;
  if (decimal < -limit || decimal > limit) return null;
  return decimal;
}

function isValidDate(value: string) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return false;
  const [dd, mm, yyyy] = value.split("/").map((v) => Number(v));
  if (!dd || !mm || !yyyy) return false;
  if (mm < 1 || mm > 12) return false;
  if (dd < 1 || dd > 31) return false;
  const date = new Date(yyyy, mm - 1, dd);
  return date.getFullYear() === yyyy && date.getMonth() === mm - 1 && date.getDate() === dd;
}

const dateError = computed(() => {
  const value = analysisForm.analysisDate?.trim();
  if (!value) return "";
  return isValidDate(value) ? "" : "Data inválida";
});

const docError = computed(() => {
  const digits = sanitizeDoc(docInput.value ?? "");
  if (!digits) return "";
  if (digits.length !== 11 && digits.length !== 14) return "";
  return isValidCpfCnpj(digits) ? "" : "CPF/CNPJ inválido";
});

function addDocument(digits: string) {
  if (!analysisForm.documents.includes(digits)) {
    analysisForm.documents.push(digits);
  }
}

function removeDoc(doc: string) {
  const index = analysisForm.documents.indexOf(doc);
  if (index >= 0) analysisForm.documents.splice(index, 1);
}

function toggleFarmDoc(doc: FarmDocument) {
  if (analysisForm.documents.includes(doc.docNormalized)) {
    removeDoc(doc.docNormalized);
  } else {
    addDocument(doc.docNormalized);
  }
}

function commitDocIfValid() {
  const digits = sanitizeDoc(docInput.value ?? "");
  if (!digits) return;
  if ((digits.length === 11 || digits.length === 14) && isValidCpfCnpj(digits)) {
    addDocument(digits);
    docInput.value = "";
  }
}

function updateCenter(payload: { lat: number; lng: number }) {
  center.lat = payload.lat.toFixed(6);
  center.lng = payload.lng.toFixed(6);
}

function syncSearchUrl() {
  if (viewMode.value !== "search") return;
  const lat = parseCoordinate(center.lat, "lat");
  const lng = parseCoordinate(center.lng, "lng");
  const query = serializeSearchQuery({
    lat,
    lng,
    radiusKm: searchRadiusKm.value,
    carKey: analysisForm.carKey || null,
  });
  void router.replace({ path: route.path, query });
}

function onMapLoadingChange(value: boolean) {
  mapLoading.value = value;
}

function buildSearchExportBaseName() {
  const lat = parseCoordinate(center.lat, "lat");
  const lng = parseCoordinate(center.lng, "lng");
  const today = new Date().toISOString().slice(0, 10);
  const latLabel = lat === null ? "lat" : `lat-${lat.toFixed(6)}`;
  const lngLabel = lng === null ? "lng" : `lng-${lng.toFixed(6)}`;
  return `Sigfarm-LandWatch-Busca-CAR-${latLabel}-${lngLabel}-${today}`;
}

async function downloadSearchPng() {
  if (!canExportSearch.value || searchBusy.value || pngBusy.value) return;
  pngBusy.value = true;
  try {
    await searchMapRef.value?.exportPng(`${buildSearchExportBaseName()}.png`);
  } catch (err: any) {
    searchMessage.value = err?.message ?? "Falha ao exportar PNG.";
  } finally {
    pngBusy.value = false;
  }
}

async function downloadSearchCsv() {
  const searchId = activeSearch.value?.searchId;
  if (!searchId || searchBusy.value || csvBusy.value) return;
  csvBusy.value = true;
  try {
    const res = await http.get<Blob>(`/v1/cars/map-searches/${searchId}/csv`, {
      responseType: "blob",
    });
    const filename =
      filenameFromContentDisposition(res.headers?.["content-disposition"]) ?? `${buildSearchExportBaseName()}.csv`;
    saveBlobAsFile(res.data, filename);
  } catch (err: any) {
    searchMessage.value =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao exportar CSV.";
  } finally {
    csvBusy.value = false;
  }
}

function openKmlDialog() {
  if (!activeSearch.value?.searchId || searchBusy.value || kmlBusy.value) return;
  kmlDialogOpen.value = true;
}

async function downloadSearchKml(scope: "all" | "selected") {
  const searchId = activeSearch.value?.searchId;
  kmlDialogOpen.value = false;
  if (!searchId || kmlBusy.value) return;
  const carKey = scope === "selected" ? analysisForm.carKey.trim() : "";
  kmlBusy.value = true;
  try {
    const res = await http.get<Blob>(`/v1/cars/map-searches/${searchId}/kml`, {
      params: carKey ? { carKey } : undefined,
      responseType: "blob",
    });
    const filename =
      filenameFromContentDisposition(res.headers?.["content-disposition"]) ??
      `${carKey || buildSearchExportBaseName()}.kml`;
    saveBlobAsFile(res.data, filename);
  } catch (err: any) {
    searchMessage.value =
      err?.response?.data?.error?.message ?? err?.response?.data?.message ?? "Falha ao exportar KML.";
  } finally {
    kmlBusy.value = false;
  }
}

onMounted(() => {
  const farmId = route.query.farmId as string | undefined;
  if (farmId) {
    void loadFarm(farmId);
  }
  const carKey = route.query.carKey as string | undefined;
  if (carKey) {
    analysisForm.carKey = maskCarKey(carKey);
  }
  if (viewMode.value === "search") {
    const parsed = parseSearchQuery(route.query as Record<string, unknown>);
    if (parsed.lat !== null && parsed.lng !== null) {
      applySearchCoordinates(parsed.lat, parsed.lng);
      combinedCoord.value = `${parsed.lat}, ${parsed.lng}`;
    }
    if (parsed.radiusKm !== null) searchRadiusKm.value = parsed.radiusKm;
    if (parsed.carKey) analysisForm.carKey = maskCarKey(parsed.carKey);
    // Deep-link / refresh restore: arriving on /analyses/search with valid
    // coordinates re-runs the search so the map (with results) is shown instead
    // of the initial "Onde buscar?" panel. activeSearch is in-memory only, so a
    // fresh mount has none until we re-fetch.
    if (parsed.lat !== null && parsed.lng !== null && !mvBusy.value) {
      void runCarSearch({
        lat: parsed.lat,
        lng: parsed.lng,
        radiusMeters: (parsed.radiusKm ?? searchRadiusKm.value) * 1000,
      });
    }
  }
});

watch(
  () => route.query.carKey,
  (value) => {
    if (typeof value === "string" && value.trim()) {
      analysisForm.carKey = maskCarKey(value);
    }
  },
);

watch(
  () => analysisForm.carKey,
  (value) => {
    if (!value) return;
    const masked = maskCarKey(value);
    if (masked !== value) {
      analysisForm.carKey = masked;
      return;
    }
    message.value = "";
  },
);

watch(
  () => analysisForm.carKey,
  () => syncSearchUrl(),
);

watch(
  () => [center.lat, center.lng],
  ([lat, lng]) => {
    const parsedLat = parseCoordinate(lat, "lat");
    const parsedLng = parseCoordinate(lng, "lng");
    if (parsedLat !== null && parsedLng !== null) {
      parsedCenter.value = { lat: parsedLat, lng: parsedLng };
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.search-radius-card {
  display: flex;
  align-items: center;
  gap: 0.875rem;
  min-height: 2.75rem;
  padding: 0.5rem 0.875rem;
  border: 1px solid var(--border);
  border-radius: 0.875rem;
  background: var(--background);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.search-radius-slider {
  flex: 1;
  accent-color: #16a34a;
}

.search-radius-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 4.75rem;
  padding: 0.3rem 0.75rem;
  border-radius: 999px;
  background: rgba(22, 163, 74, 0.1);
  color: #166534;
  font-size: 0.75rem;
  font-weight: 700;
}

.search-map-frame {
  height: clamp(360px, 70dvh, 760px);
}
@media (min-width: 768px) {
  .search-map-frame {
    height: clamp(320px, calc(100dvh - 360px), 720px);
  }
}
/* Radius mode packs more fields above the map (name, lat, lng, GPS, radius,
   submit); keep the map small enough that those stay visible without scroll. */
.search-map-frame--radius {
  height: clamp(200px, 32dvh, 340px);
}
@media (min-width: 768px) {
  .search-map-frame--radius {
    height: clamp(240px, 38dvh, 420px);
  }
}
</style>
