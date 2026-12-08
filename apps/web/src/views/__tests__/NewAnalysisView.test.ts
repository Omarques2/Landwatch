import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import NewAnalysisView from "@/views/NewAnalysisView.vue";
import { http } from "@/api/http";
import { mvBusy } from "@/state/landwatch-status";

let routePath = "/analyses/new";
let routeQuery: Record<string, string> = {};

vi.mock("@/components/analyses/AnalysisCategorySelect.vue", () => ({
  default: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    mounted() {
      (this as any).$emit("update:modelValue", "cat-1");
    },
    template: "<div />",
  },
}));

vi.mock("@/api/http", () => ({
  http: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useRoute: () => ({ path: routePath, query: routeQuery }),
}));

vi.mock("@/state/landwatch-status", () => ({
  mvBusy: ref(false),
}));

vi.mock("@/components/maps/CarSelectMap.vue", () => ({
  default: {
    name: "CarSelectMapStub",
    props: ["selectedCarKey", "hideUnselectedCars", "autoZoomOnExport"],
    template:
      '<div data-testid="car-select-map" :data-hide-unselected-cars="String(hideUnselectedCars)" :data-auto-zoom-on-export="String(autoZoomOnExport)"></div>',
  },
}));

describe("NewAnalysisView", () => {
  beforeEach(() => {
    routePath = "/analyses/new";
    routeQuery = {};
    mvBusy.value = false;
    vi.clearAllMocks();
  });

  it("re-runs the search on mount when arriving with coordinates (deep-link restore)", async () => {
    routePath = "/analyses/search";
    routeQuery = { lat: "-21.1746", lng: "-47.7996", radius: "5" };
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "s1",
          expiresAt: "",
          renderMode: "mvt",
          stats: { totalFeatures: 3 },
          vectorSource: {
            tiles: [],
            bounds: [0, 0, 0, 0],
            minzoom: 0,
            maxzoom: 14,
            sourceLayer: "cars",
          },
          searchCenter: { lat: -21.1746, lng: -47.7996 },
          searchRadiusMeters: 5000,
        },
      },
    });

    mount(NewAnalysisView);
    await flushPromises();

    // Arriving on the search route with coords must restore the map by
    // re-running the search (so the user never lands back on the entry panel).
    expect(http.post).toHaveBeenCalledWith("/v1/cars/map-searches", expect.objectContaining({ radiusMeters: 5000 }));
  });

  it("preenche coordenadas com GPS na busca de CAR", async () => {
    routePath = "/analyses/search";
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: {
          latitude: -10.1234567,
          longitude: -50.7654321,
          accuracy: 1,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      } as GeolocationPosition);
    });

    Object.defineProperty(globalThis.navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "gps-1",
          expiresAt: "",
          renderMode: "mvt",
          stats: { totalFeatures: 1 },
          vectorSource: { tiles: [], bounds: [0, 0, 0, 0], minzoom: 0, maxzoom: 14, sourceLayer: "cars" },
          searchCenter: { lat: -10.123457, lng: -50.765432 },
          searchRadiusMeters: 5000,
        },
      },
    });

    const wrapper = mount(NewAnalysisView);
    const button = wrapper.find('[data-testid="gps-button"]');
    await button.trigger("click");
    await flushPromises();

    const latInput = wrapper.find('[data-testid="gps-lat"]').element as HTMLInputElement;
    const lngInput = wrapper.find('[data-testid="gps-lng"]').element as HTMLInputElement;
    expect(latInput.value).toBe("-10.123457");
    expect(lngInput.value).toBe("-50.765432");
    // "Usar minha localização" must auto-run the search right after the GPS fix
    // resolves (the reported real-device failure was this step not happening).
    expect(http.post).toHaveBeenCalledWith("/v1/cars/map-searches", expect.objectContaining({ radiusMeters: 5000 }));
  });

  it("cria uma busca vetorial com raio de 5 km por padrão", async () => {
    routePath = "/analyses/search";
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "search-1",
          expiresAt: "2026-04-22T12:30:00.000Z",
          renderMode: "mvt",
          stats: { totalFeatures: 2 },
          vectorSource: {
            tiles: ["/v1/cars/tiles/search-1/{z}/{x}/{y}.mvt"],
            bounds: [-50.1, -10.1, -49.9, -9.9],
            minzoom: 0,
            maxzoom: 22,
            sourceLayer: "cars_search",
            promoteId: "feature_key",
          },
          searchCenter: { lat: -10, lng: -50 },
          searchRadiusMeters: 5000,
        },
      },
    });

    const wrapper = mount(NewAnalysisView);

    await wrapper.find('[data-testid="gps-lat"]').setValue("-10");
    await wrapper.find('[data-testid="gps-lng"]').setValue("-50");
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("Buscar CARs"))
      ?.trigger("click");
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith(
      "/v1/cars/map-searches",
      expect.objectContaining({
        lat: -10,
        lng: -50,
        radiusMeters: 5000,
      }),
    );
  });

  it("busca CARs que intersectam um arquivo KML", async () => {
    routePath = "/analyses/search";
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "search-file-1",
          searchMode: "geometry",
          expiresAt: "2026-08-27T12:30:00.000Z",
          renderMode: "mvt",
          stats: { totalFeatures: 4 },
          subjectBounds: [-49.2, -22, -49.1, -21.9],
          vectorSource: {
            tiles: ["/v1/cars/tiles/search-file-1/{z}/{x}/{y}.mvt"],
            bounds: [-49.2, -22, -49.1, -21.9],
            minzoom: 0,
            maxzoom: 22,
            sourceLayer: "cars_search",
            subjectSourceLayer: "search_subject",
          },
          searchCenter: { lat: -21.95, lng: -49.15 },
        },
      },
    });
    const wrapper = mount(NewAnalysisView);

    await wrapper.get('[data-testid="car-file-search-mode"]').trigger("click");
    const file = new File(["<kml />"], "fazendas.kml", {
      type: "application/vnd.google-earth.kml+xml",
    });
    const input = wrapper.get('[data-testid="car-search-file"]');
    Object.defineProperty(input.element, "files", { value: [file] });
    await input.trigger("change");
    await wrapper.get('[data-testid="car-file-search-submit"]').trigger("click");
    await flushPromises();

    const [url, body] = (http.post as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe("/v1/cars/map-searches/geometry");
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("file")).toBe(file);
    expect(wrapper.text()).toContain("Baixar PNG");
    expect(wrapper.text()).toContain("Gerar análise");
  });

  it("baixa CSV com todos os CARs da busca por raio", async () => {
    routePath = "/analyses/search";
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "search-1",
          expiresAt: "2026-08-27T12:30:00.000Z",
          renderMode: "mvt",
          stats: { totalFeatures: 2 },
          vectorSource: {
            tiles: ["/v1/cars/tiles/search-1/{z}/{x}/{y}.mvt"],
            bounds: [-50.1, -10.1, -49.9, -9.9],
            minzoom: 0,
            maxzoom: 22,
            sourceLayer: "cars_search",
          },
          searchCenter: { lat: -10, lng: -50 },
          searchRadiusMeters: 5000,
        },
      },
    });
    (http.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: new Blob(["CAR;AREA_HA\r\nGO-1;10\r\n"], { type: "text/csv" }),
      headers: { "content-disposition": 'attachment; filename="busca-cars.csv"' },
    });
    if (!("createObjectURL" in URL)) {
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        value: vi.fn(),
      });
    }
    if (!("revokeObjectURL" in URL)) {
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        value: vi.fn(),
      });
    }
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:cars-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const wrapper = mount(NewAnalysisView);
    await wrapper.get('[data-testid="gps-lat"]').setValue("-10");
    await wrapper.get('[data-testid="gps-lng"]').setValue("-50");
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("Buscar CARs"))!
      .trigger("click");
    await flushPromises();

    await wrapper.get('[data-testid="download-search-csv"]').trigger("click");
    await flushPromises();

    expect(http.get).toHaveBeenCalledWith("/v1/cars/map-searches/search-1/csv", { responseType: "blob" });
  });

  it("envia o raio junto do arquivo para buscas por ponto (KMZ com pin)", async () => {
    routePath = "/analyses/search";
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "search-point-1",
          expiresAt: "2026-08-27T12:30:00.000Z",
          renderMode: "mvt",
          stats: { totalFeatures: 3 },
          vectorSource: { tiles: [], bounds: [0, 0, 0, 0], minzoom: 0, maxzoom: 22, sourceLayer: "cars_search" },
          searchCenter: { lat: -7.369047, lng: -49.182901 },
          searchRadiusMeters: 5000,
        },
      },
    });
    const wrapper = mount(NewAnalysisView);

    await wrapper.get('[data-testid="car-file-search-mode"]').trigger("click");
    const file = new File(["kmz"], "Minuana.kmz", { type: "application/vnd.google-earth.kmz" });
    const input = wrapper.get('[data-testid="car-search-file"]');
    Object.defineProperty(input.element, "files", { value: [file] });
    await input.trigger("change");
    await wrapper.get('[data-testid="car-file-search-submit"]').trigger("click");
    await flushPromises();

    const [, body] = (http.post as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(body.get("radiusMeters")).toBe("5000");
  });

  it("abre modal e baixa KML só do CAR selecionado ou de todos", async () => {
    routePath = "/analyses/search";
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "search-1",
          expiresAt: "2026-08-27T12:30:00.000Z",
          renderMode: "mvt",
          stats: { totalFeatures: 2 },
          vectorSource: { tiles: [], bounds: [0, 0, 0, 0], minzoom: 0, maxzoom: 22, sourceLayer: "cars_search" },
          searchCenter: { lat: -10, lng: -50 },
          searchRadiusMeters: 5000,
        },
      },
    });
    const kmlResponse = {
      data: new Blob(["<kml/>"], { type: "application/vnd.google-earth.kml+xml" }),
      headers: { "content-disposition": 'attachment; filename="busca.kml"' },
    };
    (http.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(kmlResponse);
    if (!("createObjectURL" in URL)) {
      Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn() });
    }
    if (!("revokeObjectURL" in URL)) {
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    }
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:cars-kml");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const wrapper = mount(NewAnalysisView, { global: { stubs: { teleport: true } } });
    await wrapper.get('[data-testid="gps-lat"]').setValue("-10");
    await wrapper.get('[data-testid="gps-lng"]').setValue("-50");
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("Buscar CARs"))!
      .trigger("click");
    await flushPromises();

    const carKey = "TO-1702109-8C7E2803199C43F0B15CC01B621D5913";
    wrapper.findComponent({ name: "CarSelectMapStub" }).vm.$emit("update:selectedCarKey", carKey);
    await flushPromises();

    await wrapper.get('[data-testid="download-search-kml"]').trigger("click");
    await wrapper.get('[data-testid="download-kml-selected"]').trigger("click");
    await flushPromises();
    expect(http.get).toHaveBeenCalledWith("/v1/cars/map-searches/search-1/kml", {
      params: { carKey },
      responseType: "blob",
    });

    await wrapper.get('[data-testid="download-search-kml"]').trigger("click");
    await wrapper.get('[data-testid="download-kml-all"]').trigger("click");
    await flushPromises();
    expect(http.get).toHaveBeenLastCalledWith("/v1/cars/map-searches/search-1/kml", {
      params: undefined,
      responseType: "blob",
    });
  });

  it("salva KML e CSV com extensão quando a API não expõe Content-Disposition", async () => {
    routePath = "/analyses/search";
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          searchId: "search-1",
          expiresAt: "2026-08-27T12:30:00.000Z",
          renderMode: "mvt",
          stats: { totalFeatures: 2 },
          vectorSource: { tiles: [], bounds: [0, 0, 0, 0], minzoom: 0, maxzoom: 22, sourceLayer: "cars_search" },
          searchCenter: { lat: -10, lng: -50 },
          searchRadiusMeters: 5000,
        },
      },
    });
    (http.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      data: new Blob(["x"]),
      headers: {},
    });
    if (!("createObjectURL" in URL)) {
      Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn() });
    }
    if (!("revokeObjectURL" in URL)) {
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    }
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:cars-export");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    const wrapper = mount(NewAnalysisView, { global: { stubs: { teleport: true } } });
    await wrapper.get('[data-testid="gps-lat"]').setValue("-10");
    await wrapper.get('[data-testid="gps-lng"]').setValue("-50");
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("Buscar CARs"))!
      .trigger("click");
    await flushPromises();

    await wrapper.get('[data-testid="download-search-kml"]').trigger("click");
    await wrapper.get('[data-testid="download-kml-all"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-testid="download-search-csv"]').trigger("click");
    await flushPromises();

    expect(downloads).toHaveLength(2);
    expect(downloads[0]).toMatch(/.+\.kml$/);
    expect(downloads[1]).toMatch(/.+\.csv$/);
  });

  it("separa latitude e longitude ao colar coordenadas decimais no campo de latitude", async () => {
    routePath = "/analyses/search";
    const wrapper = mount(NewAnalysisView);

    await wrapper.find('[data-testid="gps-lat"]').setValue("-20.557683, -48.769517");

    const latInput = wrapper.find('[data-testid="gps-lat"]').element as HTMLInputElement;
    const lngInput = wrapper.find('[data-testid="gps-lng"]').element as HTMLInputElement;
    expect(latInput.value).toBe("-20.557683");
    expect(lngInput.value).toBe("-48.769517");
  });

  it("separa latitude e longitude ao colar coordenadas DMS no campo de latitude", async () => {
    routePath = "/analyses/search";
    const wrapper = mount(NewAnalysisView);

    await wrapper.find('[data-testid="gps-lat"]').setValue("20°33'27.7\"S 48°46'10.3\"W");

    const latInput = wrapper.find('[data-testid="gps-lat"]').element as HTMLInputElement;
    const lngInput = wrapper.find('[data-testid="gps-lng"]').element as HTMLInputElement;
    expect(latInput.value).toBe("-20.557694");
    expect(lngInput.value).toBe("-48.769528");
  });

  it("permite ocultar CARs não selecionados na busca", async () => {
    routePath = "/analyses/search";
    const wrapper = mount(NewAnalysisView);

    const toggle = wrapper.get('[data-testid="hide-unselected-toggle"] input');
    expect(wrapper.get('[data-testid="car-select-map"]').attributes("data-hide-unselected-cars")).toBe("false");

    await toggle.setValue(true);

    expect(wrapper.get('[data-testid="car-select-map"]').attributes("data-hide-unselected-cars")).toBe("true");
  });

  it("mantém auto zoom ativo por padrão e permite desligar para exportação", async () => {
    routePath = "/analyses/search";
    const wrapper = mount(NewAnalysisView);

    const toggle = wrapper.get('[data-testid="auto-zoom-toggle"] input');
    expect((toggle.element as HTMLInputElement).checked).toBe(true);
    expect(wrapper.get('[data-testid="car-select-map"]').attributes("data-auto-zoom-on-export")).toBe("true");

    await toggle.setValue(false);

    expect(wrapper.get('[data-testid="car-select-map"]').attributes("data-auto-zoom-on-export")).toBe("false");
  });

  it("shows warning and disables submit when MV is refreshing", async () => {
    mvBusy.value = true;
    const wrapper = mount(NewAnalysisView);

    const submitButton = wrapper.findAll("button").find((button) => button.text().includes("Gerar análise"));

    expect(submitButton?.attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain("Base geoespacial em atualização");
  });

  it("shows the owning organization for a selected farm", async () => {
    routeQuery = { farmId: "farm-teste" };
    (http.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          id: "farm-teste",
          name: "Fazenda Teste",
          carKey: "SP-1234567-0000000000000000000000000000000000",
          orgName: "Teste",
          documents: [],
        },
      },
    });

    const wrapper = mount(NewAnalysisView);
    await flushPromises();

    expect(wrapper.get('[data-testid="farm-owner-org"]').text()).toContain("Teste");
  });

  it("submits a KML file as a geometry analysis", async () => {
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { data: { analysisId: "analysis-geometry-1" } },
    });

    const wrapper = mount(NewAnalysisView);
    await wrapper.find('[data-testid="geometry-mode-toggle"]').trigger("click");
    await wrapper.find('[data-testid="geometry-name"]').setValue("Fazendas do projeto");
    const file = new File(["<kml />"], "fazendas.kml", {
      type: "application/vnd.google-earth.kml+xml",
    });
    const fileInput = wrapper.find('[data-testid="geometry-file"]');
    Object.defineProperty(fileInput.element, "files", { value: [file] });
    await fileInput.trigger("change");
    await wrapper.find('[data-testid="analysis-submit"]').trigger("click");
    await flushPromises();

    const call = (http.post as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call).toBeDefined();
    const [url, body] = call!;
    expect(url).toBe("/v1/analyses/geometry");
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("name")).toBe("Fazendas do projeto");
    expect(body.get("file")).toBeInstanceOf(File);
    expect(body.get("analysisCategoryId")).toBe("cat-1");
  });

  it("sends the selected analysis category in the CAR JSON payload", async () => {
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { data: { analysisId: "analysis-1" } },
    });
    const wrapper = mount(NewAnalysisView);
    await wrapper.find("#analysis-name").setValue("Fazenda SP");
    await wrapper.find("#analysis-car").setValue("SP-3534005-9F261A42DEE3433DBFEA5D81891B6121");
    await wrapper.find('[data-testid="analysis-submit"]').trigger("click");
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith(
      "/v1/analyses",
      expect.objectContaining({ analysisCategoryId: "cat-1" }),
    );
  });

  it("sends the selected analysis category in the radius JSON payload", async () => {
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { data: { analysisId: "analysis-radius-1" } },
    });
    const wrapper = mount(NewAnalysisView);
    await wrapper.find('[data-testid="radius-mode-toggle"]').trigger("click");
    await wrapper.find('[data-testid="radius-name"]').setValue("Raio");
    await wrapper.find('[data-testid="gps-lat"]').setValue("-10");
    await wrapper.find('[data-testid="gps-lng"]').setValue("-50");
    await wrapper.find('[data-testid="analysis-submit"]').trigger("click");
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith(
      "/v1/analyses/radius",
      expect.objectContaining({ analysisCategoryId: "cat-1" }),
    );
  });

  it("blocks submit on invalid CPF", async () => {
    const wrapper = mount(NewAnalysisView);

    await wrapper.find("#analysis-car").setValue("SP-1234567-0000000000000000000000000000000000");
    await wrapper.find("#analysis-doc").setValue("111.111.111-11");
    await wrapper.find("#analysis-doc").trigger("keydown.enter");

    await wrapper.find("button").trigger("click");

    expect(wrapper.text()).toContain("CPF/CNPJ inválido");
    expect(http.post).not.toHaveBeenCalledWith("/v1/analyses", expect.anything());
  });

  it("preserves full CAR key when pasting dotted value", async () => {
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { data: { analysisId: "analysis-1" } },
    });

    const rawCar = "SP-3534005-9F26.1A42.DEE3.433D.BFEA.5D81.891B.6121";
    const normalizedCar = "SP-3534005-9F261A42DEE3433DBFEA5D81891B6121";

    const wrapper = mount(NewAnalysisView);
    const carInput = wrapper.find("#analysis-car");
    expect(Number(carInput.attributes("maxlength"))).toBeGreaterThanOrEqual(rawCar.length);

    await wrapper.find("#analysis-name").setValue("Fazenda SP");
    await carInput.setValue(rawCar);
    await wrapper.find('[data-testid="analysis-submit"]').trigger("click");
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith("/v1/analyses", expect.objectContaining({ carKey: normalizedCar }));
  });

  it("auto-fills farm data on blur when carKey is complete", async () => {
    (http.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          id: "farm-1",
          name: "Fazenda Teste",
          carKey: "SP-1234567-0000000000000000000000000000000000",
          documents: [{ id: "doc-1", docType: "CPF", docNormalized: "52998224725" }],
        },
      },
    });

    const wrapper = mount(NewAnalysisView);

    await wrapper.find("#analysis-car").setValue("SP-1234567-0000000000000000000000000000000000");
    await wrapper.find("#analysis-car").trigger("blur");

    await flushPromises();

    const nameInput = wrapper.find("#analysis-name").element as HTMLInputElement;
    expect(nameInput.value).toBe("Fazenda Teste");
  });

  it("keeps farm name editable after auto-fill by CAR", async () => {
    (http.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: {
          id: "farm-1",
          name: "Fazenda Teste",
          carKey: "SP-1234567-0000000000000000000000000000000000",
          documents: [],
        },
      },
    });

    const wrapper = mount(NewAnalysisView);

    await wrapper.find("#analysis-car").setValue("SP-1234567-0000000000000000000000000000000000");
    await wrapper.find("#analysis-car").trigger("blur");
    await flushPromises();

    expect(wrapper.find("#analysis-name").attributes("disabled")).toBeUndefined();
  });

  it("submits edited farm name for existing farm", async () => {
    const getMock = http.get as unknown as ReturnType<typeof vi.fn>;
    getMock.mockResolvedValueOnce({
      data: {
        data: {
          id: "farm-1",
          name: "Fazenda Antiga",
          carKey: "SP-1234567-0000000000000000000000000000000000",
          documents: [],
        },
      },
    });
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { data: { analysisId: "analysis-1" } },
    });

    const wrapper = mount(NewAnalysisView);

    await wrapper.find("#analysis-car").setValue("SP-1234567-0000000000000000000000000000000000");
    await wrapper.find("#analysis-car").trigger("blur");
    await flushPromises();

    await wrapper.find("#analysis-name").setValue("  Fazenda Nova  ");
    await wrapper.find('[data-testid="analysis-submit"]').trigger("click");
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith(
      "/v1/analyses",
      expect.objectContaining({
        farmId: "farm-1",
        farmName: "Fazenda Nova",
      }),
    );
  });

  it("auto-fills farm data on Enter when CPF/CNPJ is valid", async () => {
    (http.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: {
        data: [
          {
            id: "farm-2",
            name: "Fazenda CPF",
            carKey: "SP-7654321-1111111111111111111111111111111111",
            documents: [{ id: "doc-1", docType: "CPF", docNormalized: "52998224725" }],
          },
        ],
        meta: { page: 1, pageSize: 20, total: 1 },
      },
    });

    const wrapper = mount(NewAnalysisView);

    await wrapper.find("#analysis-doc").setValue("529.982.247-25");
    await wrapper.find("#analysis-doc").trigger("keydown.enter");

    await flushPromises();

    const nameInput = wrapper.find("#analysis-name").element as HTMLInputElement;
    expect(nameInput.value).toBe("Fazenda CPF");
  });

  it("submits selected documents in the payload", async () => {
    (http.post as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      data: { data: { analysisId: "analysis-1" } },
    });

    const wrapper = mount(NewAnalysisView);

    await wrapper.find("#analysis-car").setValue("SP-1234567-0000000000000000000000000000000000");
    await wrapper.find("#analysis-doc").setValue("529.982.247-25");
    await wrapper.find("#analysis-doc").trigger("keydown.enter");
    await wrapper.find("#analysis-doc").setValue("04.252.011/0001-10");
    await wrapper.find("#analysis-doc").trigger("keydown.enter");

    await wrapper.find('[data-testid="analysis-submit"]').trigger("click");
    await flushPromises();

    expect(http.post).toHaveBeenCalledWith(
      "/v1/analyses",
      expect.objectContaining({
        documents: ["52998224725", "04252011000110"],
      }),
    );
  });
});
