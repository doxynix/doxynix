import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendWorkspaceInviteEmail } from "./send-workspace-invite";

const { errorMock, getTranslationsMock, infoMock, sendMock, translateMock } = vi.hoisted(() => {
  const translate = vi.fn((key: string, values?: Record<string, unknown>) =>
    values == null ? `Dashboard:${key}` : `Dashboard:${key} ${JSON.stringify(values)}`,
  );

  return {
    errorMock: vi.fn(),
    getTranslationsMock: vi.fn(async () => translate),
    infoMock: vi.fn(),
    sendMock: vi.fn(),
    translateMock: translate,
  };
});

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: sendMock };
  },
}));

vi.mock("next-intl/server", () => ({ getTranslations: getTranslationsMock }));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ name: "NEXT_LOCALE", value: "en" }) }),
  headers: async () => new Headers(),
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { error: errorMock, info: infoMock },
}));

const INPUT = {
  expiresAt: new Date("2026-03-15T12:00:00Z"),
  inviterName: "Ada Lovelace",
  to: "bob@example.com",
  url: "https://app.doxynix.test/invite/tok_AbC-123_xyz",
  workspaceName: "Acme",
};

describe("sendWorkspaceInviteEmail", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getTranslationsMock.mockResolvedValue(translateMock);
    translateMock.mockImplementation((key: string, values?: Record<string, unknown>) =>
      values == null ? `Dashboard:${key}` : `Dashboard:${key} ${JSON.stringify(values)}`,
    );
    sendMock.mockResolvedValue({ data: { id: "email-1" }, error: null });
  });

  it("sends the invite to the recipient with the fixed sender, reply-to and tag", async () => {
    await expect(sendWorkspaceInviteEmail(INPUT)).resolves.toBe(true);

    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Doxynix <invites@doxynix.space>",
        replyTo: "support@doxynix.space",
        tags: [{ name: "category", value: "workspace_invite" }],
        to: "bob@example.com",
      }),
    );
    expect(infoMock).toHaveBeenCalledWith({
      msg: "Workspace invite email sent",
      type: "workspace.invite_email_sent",
    });
    expect(errorMock).not.toHaveBeenCalled();
  });

  it("renders the invite url verbatim and names the workspace in the subject", async () => {
    await sendWorkspaceInviteEmail(INPUT);

    const payload = sendMock.mock.calls[0]?.[0] as { html: string; subject: string };

    expect(payload.subject).toContain("Acme");
    expect(payload.html).toContain(INPUT.url);
    expect(payload.html).toContain("Acme");
    expect(payload.html).toContain("app.doxynix.test");
    expect(payload.html).toMatch(/© 2026 Doxynix[^<]*app\.doxynix\.test/);
  });

  it("feeds the inviter, workspace and expiry into the email copy", async () => {
    await sendWorkspaceInviteEmail(INPUT);

    expect(getTranslationsMock).toHaveBeenCalledWith({ locale: "en", namespace: "Dashboard" });
    expect(translateMock).toHaveBeenCalledWith("invite_email_body", {
      inviter: "Ada Lovelace",
      workspace: "Acme",
    });
    expect(translateMock).toHaveBeenCalledWith("invite_email_heading", { workspace: "Acme" });
    expect(translateMock).toHaveBeenCalledWith("invite_email_preview", { workspace: "Acme" });
    expect(translateMock).toHaveBeenCalledWith("invite_email_subject", { workspace: "Acme" });
    expect(translateMock).toHaveBeenCalledWith("invite_email_button");
    expect(translateMock).toHaveBeenCalledWith("invite_email_ignore");
    expect(translateMock).toHaveBeenCalledWith("invite_email_expires", {
      date: expect.stringContaining("2026"),
    });
  });

  it("reports failure instead of success when the provider rejects the send", async () => {
    sendMock.mockRejectedValueOnce(new Error("resend is down"));

    await expect(sendWorkspaceInviteEmail(INPUT)).resolves.toBe(false);
    expect(infoMock).not.toHaveBeenCalled();
    expect(errorMock).toHaveBeenCalledWith({
      error: "resend is down",
      msg: "Failed to send workspace invite email",
      type: "workspace.invite_email_error",
    });
  });

  it("reports failure instead of success when the provider returns an error", async () => {
    sendMock.mockResolvedValueOnce({
      data: null,
      error: { message: "domain is not verified", name: "validation_error" },
    });

    await expect(sendWorkspaceInviteEmail(INPUT)).resolves.toBe(false);
    expect(infoMock).not.toHaveBeenCalled();
    expect(errorMock).toHaveBeenCalledWith({
      error: "domain is not verified",
      msg: "Failed to send workspace invite email",
      type: "workspace.invite_email_error",
    });
  });

  it("reports failure instead of throwing when the invite url cannot be parsed", async () => {
    await expect(sendWorkspaceInviteEmail({ ...INPUT, url: "not-an-absolute-url" })).resolves.toBe(
      false,
    );

    expect(sendMock).not.toHaveBeenCalled();
    expect(errorMock).toHaveBeenCalledWith(
      expect.objectContaining({ type: "workspace.invite_email_error" }),
    );
  });
});
