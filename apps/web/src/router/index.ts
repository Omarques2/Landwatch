import { createRouter, createWebHistory } from "vue-router";
import { authClient } from "../auth/sigfarm-auth";
import { acquireApiToken } from "../auth/auth";
import { getAccessCached, getAccessStatus, getMeCached, getMeResult } from "../auth/me";
import { createAuthNavigationGuard } from "./auth-guard";

// Lazy-loaded views: each view (and its heavy deps like maplibre/leaflet) is
// split into its own chunk so the initial bundle stays small and routes that
// never render a map don't download map libraries.
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/login", component: () => import("../views/LoginView.vue") },
    { path: "/auth/callback", component: () => import("../views/CallbackView.vue") },
    {
      path: "/pending",
      component: () => import("../views/PendingView.vue"),
      meta: { requiresAuth: true },
    },
    {
      path: "/",
      component: () => import("../views/AppShellView.vue"),
      meta: { requiresAuth: true },
      children: [
        { path: "", redirect: "/analyses/new" },
        {
          path: "dashboard",
          component: () => import("../views/DashboardView.vue"),
          meta: { title: "Dashboard", platformUserOnly: true },
        },
        {
          path: "farms",
          component: () => import("../views/FarmsView.vue"),
          meta: { title: "Fazendas", feature: "FARMS" },
        },
        {
          path: "farms/:id",
          component: () => import("../views/FarmDetailView.vue"),
          meta: { title: "Detalhe da fazenda", feature: "FARMS" },
        },
        {
          path: "analyses",
          component: () => import("../views/AnalysesView.vue"),
          meta: { title: "Análises", feature: "ANALYSES" },
        },
        {
          path: "analyses/new",
          component: () => import("../views/NewAnalysisView.vue"),
          meta: { title: "Nova análise", feature: "ANALYSIS_CREATE" },
        },
        {
          path: "analyses/search",
          component: () => import("../views/NewAnalysisView.vue"),
          meta: { title: "Buscar CAR", feature: "CAR_SEARCH" },
        },
        {
          path: "gee",
          component: () => import("../views/GeeView.vue"),
          meta: { title: "Monitoramento por satélite", feature: "ANALYSIS_CREATE" },
        },
        {
          path: "analyses/:id",
          component: () => import("../views/AnalysisDetailView.vue"),
          meta: { title: "Detalhe da análise", feature: "ANALYSES" },
        },
        {
          path: "schedules",
          component: () => import("../views/SchedulesView.vue"),
          meta: { title: "Agendamento", feature: "SCHEDULES" },
        },
        {
          path: "attachments",
          component: () => import("../views/AttachmentsView.vue"),
          meta: { title: "Anexos", platformUserOnly: true },
        },
        {
          path: "admin",
          component: () => import("../views/AdminView.vue"),
          meta: { title: "Painel Admin", platformOnly: true },
        },
        {
          path: "admin/analysis-categories",
          component: () => import("../views/AnalysisCategoriesView.vue"),
          meta: { title: "Categorias de análise", platformOnly: true },
        },
        {
          path: "fornecedores",
          component: () => import("../views/FornecedoresView.vue"),
          meta: { title: "Fornecedores", platformUserOnly: true },
        },
        {
          path: "tier",
          component: () => import("../views/tier/TierListView.vue"),
          meta: { title: "Tier", feature: "TIER" },
        },
        {
          path: "tier/proprietarios",
          component: () => import("../views/tier/ProprietariosView.vue"),
          meta: { title: "Tier — Proprietários", feature: "TIER" },
        },
        {
          path: "tier/fazendas",
          component: () => import("../views/tier/FazendasView.vue"),
          meta: { title: "Tier — Fazendas", feature: "TIER" },
        },
        {
          path: "tier/frigorificos",
          component: () => import("../views/tier/FrigorificosView.vue"),
          meta: { title: "Tier — Frigoríficos", feature: "TIER" },
        },
        {
          path: "tier/gtas",
          component: () => import("../views/tier/GtasView.vue"),
          meta: { title: "Tier — GTAs", feature: "TIER" },
        },
        {
          path: "tier/abates",
          component: () => import("../views/tier/AbatesView.vue"),
          meta: { title: "Tier — Abates", feature: "TIER" },
        },
        {
          path: "tier/credito",
          component: () => import("../views/tier/CreditoView.vue"),
          meta: { title: "Tier — Crédito", feature: "TIER" },
        },
        {
          path: "tier/cobrancas",
          component: () => import("../views/tier/CobrancasView.vue"),
          meta: { title: "Tier — Pagamentos", feature: "TIER" },
        },
        {
          path: "tier/cobrancas/:id",
          component: () => import("../views/tier/CobrancaDetailView.vue"),
          meta: { title: "Tier — Fatura", feature: "TIER" },
        },
        {
          path: "tier/:id",
          component: () => import("../views/tier/TierDetailView.vue"),
          meta: { title: "Tier", feature: "TIER" },
        },
        {
          path: "403",
          component: () => import("../views/AccessDeniedView.vue"),
          meta: { title: "Acesso negado" },
        },
      ],
    },
    {
      path: "/analyses/:id/public",
      component: () => import("../views/AnalysisPublicView.vue"),
      meta: { requiresAuth: false, title: "Análise pública" },
    },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});

router.beforeEach(
  createAuthNavigationGuard({
    acquireToken: () => acquireApiToken({ reason: "auth-guard" }),
    ensureSession: () => authClient.ensureSession(),
    exchangeSession: () => authClient.exchangeSession(),
    getMeCached,
    getMeResult,
    getAccessStatus,
    getAccessCached,
  }),
);

export default router;
