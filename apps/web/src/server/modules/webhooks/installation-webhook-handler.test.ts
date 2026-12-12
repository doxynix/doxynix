import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { error: vi.fn(), info: vi.fn() },
  deleteMany: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({
  prisma: {
    githubInstallation: { deleteMany: mocks.deleteMany, updateMany: mocks.updateMany },
  },
}));

import type { InstallationPayload } from "@/server/core/github/github-webhook.types";

import { handleInstallationEvent } from "./installation-webhook-handler";

const INSTALLATION_ID = 9_912_345;
const INSTALLATION_ID_TEXT = "9912345";
const AVATAR_URL = "https://avatars.githubusercontent.com/u/4242";
const HTML_URL = "https://github.com/settings/installations/9912345";
const LOGIN = "ivan";

type PayloadOptions = {
  account?: unknown;
  action?: string;
  htmlUrl?: string | null;
  id?: number;
  login?: string;
  repositorySelection?: string;
};

function makePayload(options: PayloadOptions = {}): InstallationPayload {
  const {
    account = { avatar_url: AVATAR_URL, login: options.login ?? LOGIN, type: "User" },
    action = "created",
    htmlUrl = HTML_URL,
    id = INSTALLATION_ID,
    repositorySelection = "selected",
  } = options;

  return {
    action,
    installation: {
      account,
      html_url: htmlUrl,
      id,
      repository_selection: repositorySelection,
    },
  } as unknown as InstallationPayload;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.deleteMany.mockResolvedValue({ count: 1 });
});

describe("handleInstallationEvent", () => {
  it("writes the full installation snapshot on created", async () => {
    // breaks when: a column stops being written, or the selection stops being upper-cased.
    await handleInstallationEvent(makePayload());

    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      data: {
        accountAvatar: AVATAR_URL,
        accountLogin: LOGIN,
        htmlUrl: HTML_URL,
        isSuspended: false,
        repositorySelection: "SELECTED",
      },
      where: { id: BigInt(INSTALLATION_ID) },
    });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("logs the affected rows after a created event", async () => {
    mocks.updateMany.mockResolvedValue({ count: 3 });

    await handleInstallationEvent(makePayload());

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      affectedRows: 3,
      installationId: INSTALLATION_ID_TEXT,
      msg: "GitHub installation created via webhook",
    });
  });

  it("truncates the GitHub login to the 39 characters the column allows", async () => {
    // breaks when: the slice is dropped and a long account login overflows the column.
    await handleInstallationEvent(makePayload({ login: `${"a".repeat(39)}extra` }));

    expect(mocks.updateMany.mock.calls[0]?.[0].data.accountLogin).toBe("a".repeat(39));
  });

  it("deletes the installation row on deleted without updating it", async () => {
    mocks.deleteMany.mockResolvedValue({ count: 2 });

    await handleInstallationEvent(makePayload({ action: "deleted" }));

    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { id: BigInt(INSTALLATION_ID) } });
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      affectedRows: 2,
      installationId: INSTALLATION_ID_TEXT,
      msg: "GitHub installation deleted via webhook",
    });
  });

  it("marks the installation suspended on suspend", async () => {
    await handleInstallationEvent(makePayload({ action: "suspend" }));

    expect(mocks.updateMany).toHaveBeenCalledWith({
      data: { isSuspended: true },
      where: { id: BigInt(INSTALLATION_ID) },
    });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("clears the suspended flag on unsuspend", async () => {
    await handleInstallationEvent(makePayload({ action: "unsuspend" }));

    expect(mocks.updateMany).toHaveBeenCalledWith({
      data: { isSuspended: false },
      where: { id: BigInt(INSTALLATION_ID) },
    });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("only logs an accepted permission change", async () => {
    // breaks when: a permissions event starts mutating the installation row.
    await handleInstallationEvent(makePayload({ action: "new_permissions_accepted" }));

    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      installationId: INSTALLATION_ID_TEXT,
      msg: "GitHub App permissions updated by user",
    });
  });

  it("ignores an action it does not handle", async () => {
    // breaks when: an unknown action falls through into a write.
    await handleInstallationEvent(makePayload({ action: "unhandled_action" }));

    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).not.toHaveBeenCalled();
  });

  it.each([
    ["no account", null],
    ["an account without a login", { node_id: "MDM6Qm90" }],
  ])("skips %s without writing", async (_name, account) => {
    // breaks when: the account guard is removed and BigInt(undefined) throws or a partial row is written.
    await handleInstallationEvent(makePayload({ account }));

    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      installationId: INSTALLATION_ID_TEXT,
      msg: "GitHub installation skipped: no user or organization account",
    });
  });

  it("logs a DB failure and rethrows so the delivery is marked failed", async () => {
    // breaks when: the catch swallows the error and GitHub is told the webhook succeeded.
    const failure = new Error("database unavailable");
    mocks.updateMany.mockRejectedValue(failure);

    await expect(handleInstallationEvent(makePayload())).rejects.toThrow("database unavailable");

    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: failure,
      msg: "Webhook DB Processing Error",
    });
  });
});
