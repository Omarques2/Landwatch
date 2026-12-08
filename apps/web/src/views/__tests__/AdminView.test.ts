import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi, beforeEach } from "vitest";
import AdminView from "@/views/AdminView.vue";
import {
  listAdminOrgFeatures,
  listAdminMemberships,
  listAdminOrgs,
  listAdminUsers,
  preRegisterAdminMember,
  updateAdminOrgFeatures,
  updateAdminUserStatus,
} from "@/features/attachments/api";

vi.mock("@/features/attachments/api", () => ({
  addAdminMembership: vi.fn(),
  createAdminOrg: vi.fn(),
  listAdminOrgFeatures: vi.fn(),
  listAdminMemberships: vi.fn(),
  listAdminOrgs: vi.fn(),
  listAdminUsers: vi.fn(),
  preRegisterAdminMember: vi.fn(),
  removeAdminMembership: vi.fn(),
  updateAdminMembership: vi.fn(),
  updateAdminOrg: vi.fn(),
  updateAdminOrgFeatures: vi.fn(),
  updateAdminUserStatus: vi.fn(),
}));

vi.mock("@/components/ui", () => ({
  Button: {
    props: ["disabled"],
    emits: ["click"],
    template: `<button :disabled="disabled" @click="$emit('click')"><slot /></button>`,
  },
  Dialog: {
    props: ["open"],
    emits: ["close"],
    template: `<div v-if="open"><slot /></div>`,
  },
  Input: {
    props: ["modelValue", "placeholder"],
    emits: ["update:modelValue"],
    template: `<input :value="modelValue" :placeholder="placeholder" @input="$emit('update:modelValue', $event.target.value)" />`,
  },
  Select: {
    props: ["modelValue"],
    emits: ["update:modelValue"],
    template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)"><slot /></select>`,
  },
  Skeleton: { template: `<div />` },
  useToast: () => ({ push: vi.fn() }),
}));

describe("AdminView", () => {
  beforeEach(() => {
    (listAdminOrgs as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "org-1",
        name: "Org 1",
        slug: "org-1",
        status: "active",
        createdAt: "2026-05-04T00:00:00.000Z",
      },
    ]);
    (listAdminMemberships as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (listAdminOrgFeatures as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { feature: "FARMS", enabled: true },
      { feature: "ANALYSES", enabled: false },
      { feature: "ANALYSIS_CREATE", enabled: false },
      { feature: "CAR_SEARCH", enabled: true },
      { feature: "SCHEDULES", enabled: false },
      { feature: "TIER", enabled: true },
    ]);
    (listAdminUsers as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "user-1",
        identityUserId: "identity-1",
        email: "pending@example.com",
        displayName: "Pending User",
        status: "pending",
        createdAt: "2026-05-04T00:00:00.000Z",
        lastLoginAt: null,
        memberships: [],
      },
    ]);
    (updateAdminUserStatus as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "user-1",
      status: "active",
      memberships: [{ orgId: "org-1", role: "member", org: { id: "org-1", name: "Org 1", slug: "org-1" } }],
    });
    (updateAdminOrgFeatures as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { feature: "FARMS", enabled: true },
      { feature: "ANALYSES", enabled: true },
      { feature: "ANALYSIS_CREATE", enabled: false },
      { feature: "CAR_SEARCH", enabled: true },
      { feature: "SCHEDULES", enabled: false },
      { feature: "TIER", enabled: true },
    ]);
  });

  it("renders pending user and activates with selected org and role", async () => {
    const wrapper = mount(AdminView, { global: { stubs: { RouterLink: RouterLinkStub } } });
    await flushPromises();
    await flushPromises();

    expect(wrapper.text()).toContain("Pending User");
    expect(wrapper.text()).toContain("Pendente");

    const activateButton = wrapper.findAll("button").find((node) => node.text().includes("Ativar"));
    expect(activateButton).toBeTruthy();
    await activateButton!.trigger("click");
    await flushPromises();

    const confirmButton = wrapper.findAll("button").find((node) => node.text().includes("Confirmar ativação"));
    expect(confirmButton).toBeTruthy();
    await confirmButton!.trigger("click");
    await flushPromises();

    expect(updateAdminUserStatus).toHaveBeenCalledWith("user-1", {
      status: "active",
      orgId: "org-1",
      role: "member",
    });
  });

  it("loads and saves organization feature access", async () => {
    const wrapper = mount(AdminView, { global: { stubs: { RouterLink: RouterLinkStub } } });
    await flushPromises();

    expect(listAdminOrgFeatures).toHaveBeenCalledWith("org-1");
    expect(wrapper.text()).toContain("Fazendas");
    expect(wrapper.text()).toContain("Análises");
    expect(wrapper.text()).toContain("Tier");
    expect(wrapper.text()).not.toContain("Anexos");

    const analysesInput = wrapper
      .findAll("input")
      .find((node) => node.attributes("value") === "ANALYSES");
    expect(analysesInput).toBeTruthy();
    await analysesInput!.setValue(true);

    const saveButton = wrapper
      .findAll("button")
      .find((node) => node.text().includes("Salvar acessos"));
    expect(saveButton).toBeTruthy();
    await saveButton!.trigger("click");

    expect(updateAdminOrgFeatures).toHaveBeenCalledWith("org-1", {
      features: expect.arrayContaining([
        { feature: "ANALYSES", enabled: true },
      ]),
    });
  });

  it("pre-registers an unknown email as member of the selected org", async () => {
    (preRegisterAdminMember as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "membership-9",
      orgId: "org-1",
      userId: "user-9",
      role: "member",
      preRegistered: true,
    });
    const wrapper = mount(AdminView, { global: { stubs: { RouterLink: RouterLinkStub } } });
    await flushPromises();

    const memberButton = wrapper.findAll("button").find((node) => node.text() === "Membro");
    expect(memberButton).toBeTruthy();
    await memberButton!.trigger("click");
    await flushPromises();

    expect(wrapper.text()).not.toContain("Pré-cadastrar");
    await wrapper.find('input[placeholder="Nome ou email"]').setValue("  New.User@Example.com ");

    const preRegisterButton = wrapper
      .findAll("button")
      .find((node) => node.text().includes("Pré-cadastrar new.user@example.com"));
    expect(preRegisterButton).toBeTruthy();
    await preRegisterButton!.trigger("click");
    await flushPromises();

    expect(preRegisterAdminMember).toHaveBeenCalledWith("org-1", {
      email: "new.user@example.com",
      role: "member",
    });
  });

  it("does not offer pre-registration for an email that already has a user", async () => {
    const wrapper = mount(AdminView, { global: { stubs: { RouterLink: RouterLinkStub } } });
    await flushPromises();

    const memberButton = wrapper.findAll("button").find((node) => node.text() === "Membro");
    await memberButton!.trigger("click");
    await wrapper.find('input[placeholder="Nome ou email"]').setValue("Pending@Example.com");

    expect(wrapper.text()).not.toContain("Pré-cadastrar");
  });
});
