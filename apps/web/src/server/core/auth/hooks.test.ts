import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  accountFindFirst: vi.fn(),
  bannedEmailFindUnique: vi.fn(),
  createPersonalWorkspace: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/server/core/db", () => ({
  prisma: {
    account: { findFirst: mocks.accountFindFirst },
    bannedEmail: { findUnique: mocks.bannedEmailFindUnique },
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
  },
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { error: mocks.error, info: mocks.info, warn: mocks.warn },
}));

vi.mock("@/server/core/workspaces/personal-workspace", () => ({
  createPersonalWorkspace: mocks.createPersonalWorkspace,
}));

const { auth } = await import("./index");

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

// The seven profile columns the create hooks read; everything else on `User` is unused there.
const PROFILE_SELECT = {
  createdAt: true,
  email: true,
  emailHash: true,
  id: true,
  image: true,
  name: true,
  role: true,
};

type Hooks = {
  account?: {
    create?: {
      after?: (account: Record<string, unknown>) => Promise<void>;
      before?: (account: Record<string, unknown>) => Promise<{ data: Record<string, unknown> }>;
    };
  };
  session?: {
    create?: {
      after?: (session: { userId: string }) => Promise<void>;
      before?: (session: { userId: string }) => Promise<{ data: unknown } | undefined>;
    };
  };
  user?: {
    create?: {
      after?: (user: { email: string; id: string; name: string }) => Promise<void>;
      before?: (user: Record<string, unknown>) => Promise<{ data: Record<string, unknown> }>;
    };
    update?: {
      after?: (user: { id: string }) => Promise<void>;
    };
  };
};

const hooks = (auth.options as unknown as { databaseHooks: Hooks }).databaseHooks;

function dbUser(overrides: Record<string, unknown> = {}) {
  return {
    createdAt: new Date("2020-01-01T00:00:00.000Z"),
    email: "karen@example.com",
    emailHash: "hash-of-karen",
    id: USER_ID,
    image: "https://cdn/old.png",
    name: "karen",
    role: "USER",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.bannedEmailFindUnique.mockResolvedValue(null);
  mocks.createPersonalWorkspace.mockResolvedValue("workspace-1");
  mocks.userFindUnique.mockResolvedValue(null);
});

describe("account.create.before", () => {
  it("reads only the profile columns it copies onto the account", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser());

    const result = await hooks.account?.create?.before?.({
      image: null,
      name: null,
      providerId: "github",
      userId: USER_ID,
    });

    expect(mocks.userFindUnique).toHaveBeenCalledWith({
      select: PROFILE_SELECT,
      where: { id: USER_ID },
    });
    expect(result?.data).toMatchObject({
      email: "karen@example.com",
      emailHash: "hash-of-karen",
      image: "https://cdn/old.png",
    });
  });

  it("upgrades the placeholder name from the provider profile", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser());

    await hooks.account?.create?.before?.({
      name: "Karen Avakoff",
      providerId: "github",
      userId: USER_ID,
    });

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      data: { name: "Karen Avakoff" },
      where: { id: USER_ID },
    });
  });

  it("returns the account untouched when the user is gone", async () => {
    const account = { email: "a@example.com", name: "A", providerId: "github", userId: USER_ID };

    const result = await hooks.account?.create?.before?.(account);

    expect(result?.data).toStrictEqual(account);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.info).not.toHaveBeenCalled();
  });
});

describe("account.create.after", () => {
  it("copies a provider avatar onto a user who has none", async () => {
    mocks.userFindUnique.mockResolvedValue({ id: USER_ID, image: null });

    await hooks.account?.create?.after?.({
      image: "https://cdn/oauth.png",
      providerId: "github",
      userId: USER_ID,
    });

    expect(mocks.userFindUnique).toHaveBeenCalledWith({
      select: { id: true, image: true },
      where: { id: USER_ID },
    });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      data: { image: "https://cdn/oauth.png" },
      where: { id: USER_ID },
    });
  });

  it("keeps an avatar the user already has", async () => {
    mocks.userFindUnique.mockResolvedValue({ id: USER_ID, image: "https://cdn/old.png" });

    await hooks.account?.create?.after?.({
      image: "https://cdn/oauth.png",
      providerId: "github",
      userId: USER_ID,
    });

    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("logs the linked provider even when the user row is gone", async () => {
    mocks.userFindUnique.mockResolvedValue(null);

    await hooks.account?.create?.after?.({ providerId: "yandex", userId: USER_ID });

    expect(mocks.info).toHaveBeenCalledWith({
      msg: "External account linked",
      provider: "yandex",
      type: "auth.link_account",
      userId: USER_ID,
    });
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });
});

describe("session.create.before", () => {
  it("reads the profile columns the ban check, the OAuth sync and the sign-in log need", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser());
    mocks.accountFindFirst.mockResolvedValue(null);

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.userFindUnique).toHaveBeenCalledWith({
      select: PROFILE_SELECT,
      where: { id: USER_ID },
    });
  });

  it("syncs the avatar and the name from the newest OAuth account", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser());
    mocks.accountFindFirst.mockResolvedValue({
      image: "https://cdn/new.png",
      name: "Karen Avakoff",
      providerId: "github",
    });

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      data: { image: "https://cdn/new.png", name: "Karen Avakoff" },
      where: { id: USER_ID },
    });
  });

  it("logs the sign-in from the row it already read", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ role: "ADMIN" }));
    mocks.accountFindFirst.mockResolvedValue(null);

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.info).toHaveBeenCalledWith({
      msg: "User signed in",
      role: "ADMIN",
      type: "auth.signin",
      userId: USER_ID,
    });
    expect(mocks.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: "First time login experience triggered" }),
    );
  });

  it("flags the first sign-in of a freshly created user", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ createdAt: new Date() }));
    mocks.accountFindFirst.mockResolvedValue(null);

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.info).toHaveBeenCalledWith({
      msg: "First time login experience triggered",
      userId: USER_ID,
    });
  });

  it("rejects a banned email without touching the account row", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser());
    mocks.bannedEmailFindUnique.mockResolvedValue({ id: "ban-1" });

    await expect(hooks.session?.create?.before?.({ userId: USER_ID })).rejects.toMatchObject({
      body: { message: "EmailBanned" },
    });
    expect(mocks.accountFindFirst).not.toHaveBeenCalled();
    expect(mocks.info).not.toHaveBeenCalled();
  });

  it("registers no session.create.after hook", () => {
    expect(hooks.session?.create?.after).toBeUndefined();
  });

  it("skips the ban lookup when a legacy row has neither email nor emailHash", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ email: null, emailHash: null }));
    mocks.accountFindFirst.mockResolvedValue(null);

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.bannedEmailFindUnique).not.toHaveBeenCalled();
    expect(mocks.info).toHaveBeenCalledWith(expect.objectContaining({ msg: "User signed in" }));
  });

  it("derives the ban hash from a legacy row that has no emailHash", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ emailHash: null }));
    mocks.bannedEmailFindUnique.mockResolvedValue({ id: "ban-1" });

    await expect(hooks.session?.create?.before?.({ userId: USER_ID })).rejects.toMatchObject({
      body: { message: "EmailBanned" },
    });
    expect(mocks.bannedEmailFindUnique).toHaveBeenCalledWith({
      where: { emailHash: expect.stringMatching(/^[\da-f]{64}$/) },
    });
  });

  it.each(["email", "credential"])(
    "does not sync the profile from a %s account",
    async (providerId) => {
      mocks.userFindUnique.mockResolvedValue(dbUser());
      mocks.accountFindFirst.mockResolvedValue({
        image: "https://cdn/new.png",
        name: "Karen Avakoff",
        providerId,
      });

      await hooks.session?.create?.before?.({ userId: USER_ID });

      expect(mocks.userUpdate).not.toHaveBeenCalled();
    },
  );

  it("writes nothing when the OAuth account repeats the stored profile", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ name: "Karen Avakoff" }));
    mocks.accountFindFirst.mockResolvedValue({
      image: "https://cdn/old.png",
      name: "Karen Avakoff",
      providerId: "github",
    });

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("updates only the avatar when the name is already personalized", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ name: "Karen Avakoff" }));
    mocks.accountFindFirst.mockResolvedValue({
      image: "https://cdn/new.png",
      name: "K. Avakoff",
      providerId: "github",
    });

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      data: { image: "https://cdn/new.png" },
      where: { id: USER_ID },
    });
  });

  it("updates only the name when the avatar is already current", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ name: "karen" }));
    mocks.accountFindFirst.mockResolvedValue({
      image: "https://cdn/old.png",
      name: "Karen Avakoff",
      providerId: "github",
    });

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.userUpdate).toHaveBeenCalledWith({
      data: { name: "Karen Avakoff" },
      where: { id: USER_ID },
    });
  });

  it("does not flag a user created more than ten seconds ago", async () => {
    mocks.userFindUnique.mockResolvedValue(dbUser({ createdAt: new Date(Date.now() - 11_000) }));
    mocks.accountFindFirst.mockResolvedValue(null);

    await hooks.session?.create?.before?.({ userId: USER_ID });

    expect(mocks.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: "First time login experience triggered" }),
    );
  });

  it("returns the session untouched when the user row is missing", async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    const session = { userId: USER_ID };

    await expect(hooks.session?.create?.before?.(session)).resolves.toStrictEqual({
      data: session,
    });
    expect(mocks.accountFindFirst).not.toHaveBeenCalled();
  });
});

describe("user.create.after", () => {
  it("creates the personal workspace and logs the registration", async () => {
    mocks.createPersonalWorkspace.mockResolvedValue("workspace-1");

    await hooks.user?.create?.after?.({ email: "Karen@Example.com", id: USER_ID, name: "Karen" });

    expect(mocks.createPersonalWorkspace).toHaveBeenCalledWith(USER_ID, "Karen");
    expect(mocks.info).toHaveBeenCalledWith({
      email: expect.stringMatching(/^k\.\.\.[\da-f]{10}@example\.com$/),
      msg: "New user created",
      name: "Karen",
      type: "auth.register",
      userId: USER_ID,
    });
  });

  it("swallows a workspace failure after logging it", async () => {
    mocks.createPersonalWorkspace.mockRejectedValue(new Error("db down"));

    await expect(
      hooks.user?.create?.after?.({ email: "karen@example.com", id: USER_ID, name: "Karen" }),
    ).resolves.toBeUndefined();

    expect(mocks.error).toHaveBeenCalledWith({
      error: "db down",
      msg: "Failed to create personal workspace",
      userId: USER_ID,
    });
  });

  it("stringifies a non-Error workspace failure", async () => {
    mocks.createPersonalWorkspace.mockRejectedValue("no workspace");

    await hooks.user?.create?.after?.({ email: "karen@example.com", id: USER_ID, name: "Karen" });

    expect(mocks.error).toHaveBeenCalledWith({
      error: "no workspace",
      msg: "Failed to create personal workspace",
      userId: USER_ID,
    });
  });
});

describe("user.create.before", () => {
  it("normalizes the email and keeps a real provider name", async () => {
    const result = await hooks.user?.create?.before?.({
      email: "  Karen+news@GoogleMail.com  ",
      name: "Karen Avakoff",
    });

    expect(result?.data).toStrictEqual({
      email: "karen@gmail.com",
      name: "Karen Avakoff",
    });
    expect(mocks.bannedEmailFindUnique).toHaveBeenCalledWith({
      where: { emailHash: expect.stringMatching(/^[\da-f]{64}$/) },
    });
  });

  it("derives the default name from the normalized email when the name is blank", async () => {
    const result = await hooks.user?.create?.before?.({
      email: "  New.User@Example.com ",
      name: "",
    });

    expect(result?.data).toStrictEqual({
      email: "new.user@example.com",
      name: "new.user",
    });
  });

  it("derives the default name when the provider sends none", async () => {
    const result = await hooks.user?.create?.before?.({ email: "new@example.com" });

    expect(result?.data.name).toBe("new");
  });

  it("rejects a banned email and logs it", async () => {
    mocks.bannedEmailFindUnique.mockResolvedValue({ id: "ban-1" });

    await expect(
      hooks.user?.create?.before?.({ email: "karen@example.com", name: "Karen" }),
    ).rejects.toMatchObject({ body: { message: "EmailBanned" } });

    expect(mocks.warn).toHaveBeenCalledWith({
      email: expect.stringMatching(/^k\.\.\.[\da-f]{10}@example\.com$/),
      msg: "Banned email tried to register via social OAuth",
    });
  });

  it("leaves a user without an email alone", async () => {
    const result = await hooks.user?.create?.before?.({ email: null, name: "Karen" });

    expect(result?.data).toStrictEqual({ email: null, name: "Karen" });
    expect(mocks.bannedEmailFindUnique).not.toHaveBeenCalled();
  });
});

describe("user.update.after", () => {
  it("logs a profile update", async () => {
    await hooks.user?.update?.after?.({ id: USER_ID });

    expect(mocks.info).toHaveBeenCalledWith({
      msg: "User profile updated",
      type: "auth.user_update",
      userId: USER_ID,
    });
  });
});
