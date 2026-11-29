// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useProfileActions } from "./use-profile-actions";

const FIXED_NOW = 1_767_225_600_000;
const PREVIEW_URL = "blob:http://localhost/avatar-preview";
const BLOB_URL = "https://blob.test/avatars/1767225600000-my-avatar.webp";
const SESSION_IMAGE = "https://img.test/old.png";

const mocks = vi.hoisted(() => {
  const session: {
    data: null | { user: { email: string; id: string; image: null | string; name: string } };
  } = { data: null };

  return {
    compressImage: vi.fn(),
    createObjectURL: vi.fn(),
    deleteAccount: vi.fn(),
    errorMessage: vi.fn((error: unknown) =>
      error instanceof Error ? error.message : String(error),
    ),
    push: vi.fn(),
    removeAvatar: vi.fn(),
    revokeObjectURL: vi.fn(),
    session,
    signOut: vi.fn(),
    toast: { error: vi.fn(), promise: vi.fn(), success: vi.fn() },
    track: vi.fn(),
    updateProfile: vi.fn(),
    updateUserAuth: vi.fn(),
    upload: vi.fn(),
    userMeKey: ["user", "me"],
    useTranslations: vi.fn(),
  };
});

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    user: {
      deleteAccount: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.deleteAccount(input),
        }),
      },
      me: { queryKey: () => mocks.userMeKey },
      removeAvatar: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: () => mocks.removeAvatar(),
        }),
      },
      updateUser: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.updateProfile(input),
        }),
      },
    },
  }),
}));

vi.mock("@/shared/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/shared/i18n/use-error-message", () => ({
  useErrorMessage: () => mocks.errorMessage,
}));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: {
    signOut: mocks.signOut,
    updateUser: mocks.updateUserAuth,
    useSession: () => mocks.session,
  },
}));

vi.mock("@/shared/lib/image-compression", () => ({
  compressImage: mocks.compressImage,
}));

vi.mock("@/shared/lib/posthog-client", () => ({
  trackClientEvent: mocks.track,
}));

vi.mock("@vercel/blob/client", () => ({ upload: mocks.upload }));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    mocks.useTranslations(namespace);
    return (key: string) => key;
  },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

type Props = NonNullable<Parameters<typeof useProfileActions>[0]>;

type SignOutOptions = { fetchOptions?: { onSuccess?: () => void } };

class FakeImage {
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;

  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

function renderActions(props: Props = {}) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });

  const view = renderHook(() => useProfileActions(props), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });

  return { client, ...view };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

const AVATAR_FILE = () => new File(["avatar-bytes"], "My Avatar.PNG", { type: "image/png" });

const ME_CACHE = {
  user: {
    email: "old@acme.test",
    id: "user-1",
    image: SESSION_IMAGE,
    name: "Old Name",
  },
};

describe("useProfileActions", () => {
  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(FIXED_NOW);
    vi.stubGlobal("Image", FakeImage);
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: mocks.createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: mocks.revokeObjectURL,
    });

    mocks.compressImage.mockReset();
    mocks.compressImage.mockResolvedValue(new Blob(["compressed"], { type: "image/webp" }));
    mocks.createObjectURL.mockReset();
    mocks.createObjectURL.mockReturnValue(PREVIEW_URL);
    mocks.deleteAccount.mockReset();
    mocks.deleteAccount.mockResolvedValue({ success: true });
    mocks.errorMessage.mockClear();
    mocks.push.mockReset();
    mocks.removeAvatar.mockReset();
    mocks.removeAvatar.mockResolvedValue({ success: true });
    mocks.revokeObjectURL.mockReset();
    mocks.session.data = { user: { ...ME_CACHE.user } };
    mocks.signOut.mockReset();
    mocks.signOut.mockImplementation(async (options?: SignOutOptions) => {
      options?.fetchOptions?.onSuccess?.();
      return { data: {}, error: null };
    });
    mocks.toast.error.mockReset();
    mocks.toast.promise.mockReset();
    mocks.toast.success.mockReset();
    mocks.track.mockReset();
    mocks.updateProfile.mockReset();
    mocks.updateProfile.mockResolvedValue({
      user: { email: "old@acme.test", id: "user-1", name: "Old Name" },
    });
    mocks.updateUserAuth.mockReset();
    mocks.updateUserAuth.mockResolvedValue({ data: {}, error: null });
    mocks.upload.mockReset();
    mocks.upload.mockResolvedValue({ url: BLOB_URL });
    mocks.useTranslations.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads the Dashboard namespace", () => {
    renderActions();

    expect(mocks.useTranslations).toHaveBeenCalledWith("Dashboard");
  });

  it("does nothing when no file is selected", async () => {
    const onAvatarUpdateSuccess = vi.fn();
    const { result } = renderActions({ onAvatarUpdateSuccess });

    let outcome: unknown = "not-called";
    await act(async () => {
      outcome = await result.current.uploadAvatar([]);
    });

    expect(outcome).toBeUndefined();
    expect(mocks.compressImage).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(onAvatarUpdateSuccess).not.toHaveBeenCalled();
    expect(result.current.isUploading).toBe(false);
  });

  it("compresses the avatar to a 512px webp with the avatar budget", async () => {
    const file = AVATAR_FILE();
    const { result } = renderActions();

    await act(async () => {
      await result.current.uploadAvatar([file]);
    });

    expect(mocks.compressImage).toHaveBeenCalledWith(file, {
      fileType: "image/webp",
      initialQuality: 0.8,
      maxSizeMB: 0.1,
      maxWidthOrHeight: 512,
    });
  });

  it("uploads the sanitized file to the avatars prefix and saves the returned URL", async () => {
    const { client, result } = renderActions();
    client.setQueryData(mocks.userMeKey, ME_CACHE);

    await act(async () => {
      await result.current.uploadAvatar([AVATAR_FILE()]);
    });

    const expectedName = `${FIXED_NOW}-my-avatar.webp`;
    expect(mocks.upload).toHaveBeenCalledWith(`avatars/${expectedName}`, expect.any(File), {
      access: "public",
      handleUploadUrl: "/api/blob/upload",
    });

    const uploadedFile = mocks.upload.mock.calls[0]?.[1] as File;
    expect(uploadedFile.name).toBe(expectedName);
    expect(uploadedFile.type).toBe("image/webp");

    expect(mocks.updateUserAuth).toHaveBeenCalledWith({ image: BLOB_URL });
    expect(client.getQueryData(mocks.userMeKey)).toEqual({
      user: { ...ME_CACHE.user, image: BLOB_URL },
    });
  });

  it("previews the local file immediately and resolves the success toast", async () => {
    const onAvatarUpdateSuccess = vi.fn();
    const { result } = renderActions({ onAvatarUpdateSuccess });

    await act(async () => {
      await result.current.uploadAvatar([AVATAR_FILE()]);
    });

    expect(labelOf(onAvatarUpdateSuccess, 1)).toBe(PREVIEW_URL);
    expect(mocks.toast.promise).toHaveBeenCalledTimes(1);

    const toastOptions = toastOptionsOf();
    expect(toastOptions.success()).toBe("settings_profile_update_avatar_toast_success");
  });

  it("restores the previous avatar and reports the size error when the upload fails", async () => {
    const sizeError = new Error(
      "Body size of 6291456 bytes exceeds the maximum allowed size of 5242880 bytes",
    );
    mocks.compressImage.mockRejectedValueOnce(sizeError);
    const onAvatarUpdateSuccess = vi.fn();
    const { result } = renderActions({ onAvatarUpdateSuccess });

    let outcome: unknown = "not-called";
    await act(async () => {
      outcome = await result.current.uploadAvatar([AVATAR_FILE()]);
    });

    expect(outcome).toBeUndefined();
    expect(labelOf(onAvatarUpdateSuccess, 1)).toBe(PREVIEW_URL);
    expect(labelOf(onAvatarUpdateSuccess, 2)).toBe(SESSION_IMAGE);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.updateUserAuth).not.toHaveBeenCalled();
    expect(result.current.isUploading).toBe(false);
    expect(toastOptionsOf().error(sizeError)).toBe("settings_profile_file_too_large");
  });

  it("reports uploading while the image is still being compressed", async () => {
    const compression = deferred<Blob>();
    mocks.compressImage.mockReturnValue(compression.promise);
    const { result } = renderActions();

    act(() => {
      void result.current.uploadAvatar([AVATAR_FILE()]);
    });

    expect(result.current.isUploading).toBe(true);
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      compression.resolve(new Blob(["compressed"], { type: "image/webp" }));
      await compression.promise;
    });

    await waitFor(() => expect(result.current.isUploading).toBe(false));
    expect(result.current.isPending).toBe(false);
  });

  it("updates the profile, refreshes the session and mirrors the name into the cache", async () => {
    mocks.updateProfile.mockResolvedValue({
      user: { email: "new@acme.test", id: "user-1", name: "New Name" },
    });
    const onProfileUpdateSuccess = vi.fn();
    const { client, result } = renderActions({ onProfileUpdateSuccess });
    client.setQueryData(mocks.userMeKey, ME_CACHE);

    await act(async () => {
      result.current.updateProfile.mutate({ name: "New Name" });
    });

    await waitFor(() =>
      expect(mocks.toast.success).toHaveBeenCalledWith(
        "settings_profile_update_profile_toast_success",
      ),
    );
    expect(mocks.updateProfile).toHaveBeenCalledWith({ name: "New Name" });
    expect(mocks.updateUserAuth).toHaveBeenCalledWith({ name: "New Name" });
    expect(client.getQueryData(mocks.userMeKey)).toEqual({
      user: { ...ME_CACHE.user, name: "New Name" },
    });
    expect(onProfileUpdateSuccess).toHaveBeenCalledWith({
      email: "new@acme.test",
      name: "New Name",
    });
    expect(mocks.track).toHaveBeenCalledWith("profile_updated", {
      has_email_changed: true,
      has_name_changed: true,
      user_id: "user-1",
    });
  });

  it("reports only the email as changed when the returned name is unchanged", async () => {
    mocks.updateProfile.mockResolvedValue({
      user: { email: "new@acme.test", id: "user-1", name: "Old Name" },
    });
    const onProfileUpdateSuccess = vi.fn();
    const { result } = renderActions({ onProfileUpdateSuccess });

    await act(async () => {
      result.current.updateProfile.mutate({ email: "new@acme.test", name: "Old Name" });
    });

    await waitFor(() => expect(onProfileUpdateSuccess).toHaveBeenCalledTimes(1));
    expect(mocks.updateUserAuth).toHaveBeenCalledWith({ name: "Old Name" });
    expect(onProfileUpdateSuccess).toHaveBeenCalledWith({
      email: "new@acme.test",
      name: "Old Name",
    });
    expect(mocks.track).toHaveBeenCalledWith("profile_updated", {
      has_email_changed: true,
      has_name_changed: false,
      user_id: "user-1",
    });
  });

  it("does not refresh the session when the response carries no name", async () => {
    mocks.updateProfile.mockResolvedValue({
      user: { email: "new@acme.test", id: "user-1", name: null },
    });
    const onProfileUpdateSuccess = vi.fn();
    const { result } = renderActions({ onProfileUpdateSuccess });

    await act(async () => {
      result.current.updateProfile.mutate({ email: "new@acme.test", name: "Old Name" });
    });

    await waitFor(() => expect(onProfileUpdateSuccess).toHaveBeenCalledTimes(1));
    expect(mocks.updateUserAuth).not.toHaveBeenCalled();
    expect(onProfileUpdateSuccess).toHaveBeenCalledWith({
      email: "new@acme.test",
      name: null,
    });
    expect(mocks.track).toHaveBeenCalledWith("profile_updated", {
      has_email_changed: true,
      has_name_changed: true,
      user_id: "user-1",
    });
  });

  it("surfaces the profile error and leaves the mutation retryable", async () => {
    mocks.updateProfile.mockRejectedValueOnce(new Error("profile save failed"));
    const { result } = renderActions();

    await act(async () => {
      result.current.updateProfile.mutate({ name: "New Name" });
    });

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("profile save failed"));
    expect(mocks.errorMessage).toHaveBeenCalledTimes(1);
    expect(result.current.isPending).toBe(false);

    await act(async () => {
      result.current.updateProfile.mutate({ name: "New Name" });
    });

    await waitFor(() =>
      expect(mocks.toast.success).toHaveBeenCalledWith(
        "settings_profile_update_profile_toast_success",
      ),
    );
    expect(mocks.updateProfile).toHaveBeenCalledTimes(2);
  });

  it("removes the avatar and clears it from the session and cache", async () => {
    const onAvatarRemoveSuccess = vi.fn();
    const { client, result } = renderActions({ onAvatarRemoveSuccess });
    client.setQueryData(mocks.userMeKey, ME_CACHE);

    await act(async () => {
      result.current.removeAvatar.mutate();
    });

    await waitFor(() =>
      expect(mocks.toast.success).toHaveBeenCalledWith(
        "settings_profile_remove_avatar_toast_success",
      ),
    );
    expect(mocks.updateUserAuth).toHaveBeenCalledWith({ image: null });
    expect(client.getQueryData(mocks.userMeKey)).toEqual({
      user: { ...ME_CACHE.user, image: null },
    });
    expect(onAvatarRemoveSuccess).toHaveBeenCalledTimes(1);
  });

  it("deletes the account, tracks it and redirects once sign-out completes", async () => {
    mocks.session.data = null;
    const { result } = renderActions();

    await act(async () => {
      result.current.deleteProfile.mutate();
    });

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/auth"));
    expect(mocks.toast.success).toHaveBeenCalledWith(
      "settings_danger_delete_account_toast_success",
    );
    expect(mocks.track).toHaveBeenCalledWith("account_deleted");
    expect(mocks.signOut).toHaveBeenCalledWith({ fetchOptions: expect.any(Object) });
  });

  it("explains a blocked deletion when the user owns an active subscription", async () => {
    mocks.deleteAccount.mockRejectedValueOnce(new Error("OWNER_OF_ACTIVE_SUBSCRIPTION"));
    const { result } = renderActions();

    await act(async () => {
      result.current.deleteProfile.mutate();
    });

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith("settings_danger_owned_subscription_error"),
    );
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("reports pending while a profile mutation is in flight", async () => {
    const update = deferred<{ user: { email: string; id: string; name: string } }>();
    mocks.updateProfile.mockReturnValue(update.promise);
    const { result } = renderActions();

    await act(async () => {
      result.current.updateProfile.mutate({ name: "New Name" });
    });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      update.resolve({ user: { email: "old@acme.test", id: "user-1", name: "New Name" } });
      await update.promise;
    });

    await waitFor(() => expect(result.current.isPending).toBe(false));
  });
});

function labelOf(mock: { mock: { calls: unknown[][] } }, call: number): unknown {
  return mock.mock.calls[call - 1]?.[0];
}

function toastOptionsOf(): { error: (error: unknown) => string; success: () => string } {
  return mocks.toast.promise.mock.calls[0]?.[1] as {
    error: (error: unknown) => string;
    success: () => string;
  };
}
