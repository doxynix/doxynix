// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceMembersPage } from "./workspace-members-page";

const workspace = vi.hoisted(() => ({ isOwner: true, planCode: "HOBBY" }));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    workspace: {
      members: { infiniteQueryOptions: () => ({ queryFn: async () => null, queryKey: [] }) },
    },
  }),
}));

vi.mock("@tanstack/react-query", () => ({
  useInfiniteQuery: () => ({
    data: { pages: [{ items: [], meta: { nextCursor: null }, ownerCount: 0 }] },
    fetchNextPage: () => undefined,
    hasNextPage: false,
    isFetchingNextPage: false,
    isLoading: false,
  }),
}));

vi.mock("@/entities/workspace/model/workspace-context", () => ({
  useWorkspace: () => ({
    activeWorkspace: {
      entitlement: { planCode: workspace.planCode },
      id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
      role: workspace.isOwner ? "OWNER" : "MEMBER",
    },
    activeWorkspaceId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
    isOwner: workspace.isOwner,
    items: [],
    switchWorkspace: () => undefined,
  }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/shared/i18n/navigation", async () => {
  const { createElement: h } = await import("react");

  return {
    Link: (props: { children?: unknown; href: string }) =>
      h("a", { href: props.href }, props.children as never),
  };
});

vi.mock("./invite-member-dialog", async () => {
  const { createElement: h } = await import("react");

  return { InviteMemberDialog: () => h("div", { "data-testid": "invite-member-dialog" }) };
});

const BILLING_HREF = "/dashboard/settings/billing";
const UPGRADE_LABEL = "settings_members_upgrade";

// jsdom ships no IntersectionObserver, and the infinite sentinel constructs one on mount.
class StubIntersectionObserver {
  disconnect() {}
  observe() {}
  unobserve() {}
}

describe("WorkspaceMembersPage upgrade entry point", () => {
  beforeAll(() => {
    vi.stubGlobal("IntersectionObserver", StubIntersectionObserver);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    workspace.isOwner = true;
    workspace.planCode = "HOBBY";
  });

  afterEach(() => {
    cleanup();
  });

  it("sends an owner on a HOBBY plan to the billing screen instead of an upgrade mutation", () => {
    // breaks when: the CTA href changes away from the billing screen.
    render(createElement(WorkspaceMembersPage));

    expect(screen.getByRole("link", { name: UPGRADE_LABEL }).getAttribute("href")).toBe(
      BILLING_HREF,
    );
  });

  it("replaces the upgrade CTA with the invite control once the plan is paid", () => {
    // breaks when: the CTA is shown on a paid plan, or the invite control disappears from it.
    workspace.planCode = "PRO";
    render(createElement(WorkspaceMembersPage));

    expect(screen.queryByRole("link", { name: UPGRADE_LABEL })).toBeNull();
    expect(screen.getByTestId("invite-member-dialog")).toBeTruthy();
  });

  it("hides the upgrade CTA from a member who does not own the workspace", () => {
    // breaks when: the `isOwner` guard around the CTA is dropped.
    workspace.isOwner = false;
    render(createElement(WorkspaceMembersPage));

    // Render control: the read-only notice proves the non-owner branch ran.
    expect(screen.getByText("settings_members_read_only")).toBeTruthy();
    expect(screen.queryByRole("link", { name: UPGRADE_LABEL })).toBeNull();
  });
});
