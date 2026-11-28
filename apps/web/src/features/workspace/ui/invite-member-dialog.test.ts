// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InviteMemberDialog } from "./invite-member-dialog";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const EXPIRES_AT = new Date("2026-12-01T00:00:00.000Z");

const { createInvite, toasts, workspace } = vi.hoisted(() => ({
  createInvite: vi.fn(),
  toasts: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
  workspace: { activeWorkspaceId: "" },
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    workspace: {
      createInvite: {
        mutationOptions: (options: Record<string, unknown>) => ({
          mutationFn: (input: { email?: string }) => createInvite(input),
          ...options,
        }),
      },
    },
  }),
}));

vi.mock("@/entities/workspace/model/workspace-context", () => ({
  useWorkspace: () => ({ activeWorkspaceId: workspace.activeWorkspaceId }),
}));

vi.mock("@/shared/config/env.client", () => ({ APP_URL: "https://app.test" }));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("sonner", () => ({ toast: toasts }));

function linkResponse(token: string) {
  return { emailSent: false, expiresAt: EXPIRES_AT, token };
}

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(createElement(QueryClientProvider, { client }, createElement(InviteMemberDialog)));
}

function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "invite_dialog_title" }));
}

function emailInput() {
  return screen.getByLabelText<HTMLInputElement>("settings_members_add_email_label");
}

function sendButton() {
  return screen.getByRole<HTMLButtonElement>("button", { name: "invite_email_send" });
}

async function submitEmail(email: string) {
  fireEvent.change(emailInput(), { target: { value: email } });
  fireEvent.submit(emailInput().closest("form") as HTMLFormElement);
}

describe("InviteMemberDialog", () => {
  beforeEach(() => {
    workspace.activeWorkspaceId = WORKSPACE_ID;
    createInvite.mockReset();
    createInvite.mockResolvedValue(linkResponse("link-token"));
    toasts.error.mockReset();
    toasts.success.mockReset();
    toasts.warning.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("requests a fresh invite link and shows it when the dialog opens", async () => {
    renderDialog();

    openDialog();

    await expect(screen.findByText("https://app.test/invite/link-token")).resolves.toBeTruthy();
    expect(createInvite).toHaveBeenCalledWith({});
  });

  it("keeps send disabled until a real address is typed", async () => {
    renderDialog();
    openDialog();

    expect(sendButton().disabled).toBe(true);

    fireEvent.change(emailInput(), { target: { value: "   " } });
    expect(sendButton().disabled).toBe(true);

    fireEvent.change(emailInput(), { target: { value: "new@test.com" } });
    expect(sendButton().disabled).toBe(false);
  });

  it("sends the typed address and clears the field afterwards", async () => {
    createInvite.mockImplementation(async () => ({
      emailSent: true,
      expiresAt: EXPIRES_AT,
      token: "emailed-token",
    }));
    renderDialog();
    openDialog();

    await submitEmail("new@test.com");

    await waitFor(() => expect(createInvite).toHaveBeenCalledWith({ email: "new@test.com" }));
    expect(toasts.success).toHaveBeenCalledWith("invite_email_sent");
    await waitFor(() => expect(emailInput().value).toBe(""));
  });

  it("shows a forwardable link when the invite email could not be sent", async () => {
    createInvite.mockImplementation(async (input: { email?: string }) =>
      input.email == null
        ? linkResponse("link-token")
        : { emailSent: false, expiresAt: EXPIRES_AT, token: "manual-token" },
    );
    renderDialog();
    openDialog();
    await screen.findByText("https://app.test/invite/link-token");

    await submitEmail("new@test.com");

    await expect(screen.findByText("https://app.test/invite/manual-token")).resolves.toBeTruthy();
    expect(toasts.warning).toHaveBeenCalledWith("invite_email_not_sent");
  });

  it("does not leak the emailed invite token next to the workspace link", async () => {
    createInvite.mockImplementation(async (input: { email?: string }) =>
      input.email == null
        ? linkResponse("link-token")
        : { emailSent: true, expiresAt: EXPIRES_AT, token: "emailed-token" },
    );
    renderDialog();
    openDialog();

    await submitEmail("new@test.com");

    await waitFor(() => expect(toasts.success).toHaveBeenCalled());
    expect(screen.queryByText("https://app.test/invite/emailed-token")).toBeNull();
  });

  it("discards the typed address when the dialog is dismissed with Escape", async () => {
    renderDialog();
    openDialog();
    await screen.findByText("https://app.test/invite/link-token");

    fireEvent.change(emailInput(), { target: { value: "new@test.com" } });
    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    openDialog();
    expect(emailInput().value).toBe("");
  });

  it("offers a retry that re-requests the link after a failure", async () => {
    createInvite
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(linkResponse("retry-token"));
    renderDialog();
    openDialog();

    fireEvent.click(await screen.findByRole("button", { name: "retry" }));

    await expect(screen.findByText("https://app.test/invite/retry-token")).resolves.toBeTruthy();
    expect(createInvite).toHaveBeenCalledTimes(2);
  });
});
