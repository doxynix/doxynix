// @vitest-environment jsdom
import type { SubmitEvent } from "react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useTwoFactorVerification } from "./use-two-factor-verification";

const TARGET = "/dashboard";
const TOTP_CODE = "123456";
const BACKUP_CODE = "ABCDE-12345";

const mocks = vi.hoisted(() => ({
  errorMessage: vi.fn((error: unknown) => (error instanceof Error ? error.message : String(error))),
  router: { replace: vi.fn() },
  setTwoFactorParam: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  twoFactorParam: null as null | string,
  verifyBackupCode: vi.fn(),
  verifyTotp: vi.fn(),
}));

vi.mock("nuqs", () => ({
  useQueryState: () => [mocks.twoFactorParam, mocks.setTwoFactorParam],
}));

vi.mock("@/shared/i18n/navigation", () => ({ useRouter: () => mocks.router }));

vi.mock("@/shared/i18n/use-error-message", () => ({
  useErrorMessage: () => mocks.errorMessage,
}));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: {
    twoFactor: {
      verifyBackupCode: mocks.verifyBackupCode,
      verifyTotp: mocks.verifyTotp,
    },
  },
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function renderVerification() {
  return renderHook(() => useTwoFactorVerification({ target: TARGET }));
}

function submitEvent() {
  return { preventDefault: vi.fn() } as unknown as SubmitEvent<HTMLFormElement>;
}

async function typeAndVerify(
  result: ReturnType<typeof renderVerification>["result"],
  code: string,
) {
  act(() => {
    result.current.setCode(code);
  });

  const event = submitEvent();

  await act(async () => {
    await result.current.verify(event);
  });

  return event;
}

describe("useTwoFactorVerification", () => {
  beforeEach(() => {
    mocks.errorMessage.mockClear();
    mocks.router.replace.mockReset();
    mocks.setTwoFactorParam.mockReset();
    mocks.toast.error.mockReset();
    mocks.toast.success.mockReset();
    mocks.twoFactorParam = null;
    mocks.verifyBackupCode.mockReset();
    mocks.verifyBackupCode.mockResolvedValue({ data: null, error: null });
    mocks.verifyTotp.mockReset();
    mocks.verifyTotp.mockResolvedValue({ data: null, error: null });
  });

  it("starts empty, in authenticator mode and not required", () => {
    const { result } = renderVerification();

    expect(result.current.code).toBe("");
    expect(result.current.isBackupMode).toBe(false);
    expect(result.current.isRequired).toBe(false);
    expect(result.current.isVerifying).toBe(false);
  });

  it("reads the required flag from the two_factor query param", () => {
    mocks.twoFactorParam = "true";

    const { result } = renderVerification();

    expect(result.current.isRequired).toBe(true);
  });

  it("refuses a five-digit code without calling the auth endpoint", async () => {
    const { result } = renderVerification();

    const event = await typeAndVerify(result, "12345");

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(mocks.toast.error).toHaveBeenCalledWith("error_enter_6digit_code");
    expect(mocks.verifyTotp).not.toHaveBeenCalled();
    expect(mocks.verifyBackupCode).not.toHaveBeenCalled();
    expect(result.current.isVerifying).toBe(false);
  });

  it("verifies the trimmed six-digit code as a trusted device", async () => {
    const { result } = renderVerification();

    await typeAndVerify(result, ` ${TOTP_CODE} `);

    expect(mocks.verifyTotp).toHaveBeenCalledWith({ code: TOTP_CODE, trustDevice: true });
    expect(mocks.verifyBackupCode).not.toHaveBeenCalled();
    expect(mocks.toast.success).toHaveBeenCalledWith("success_authenticated");
    expect(mocks.setTwoFactorParam).toHaveBeenCalledWith(null);
    expect(mocks.router.replace).toHaveBeenCalledWith(TARGET);
    expect(result.current.isVerifying).toBe(false);
  });

  it("marks verification as running while the code is being checked", async () => {
    const request = deferred<{ data: null; error: null }>();
    mocks.verifyTotp.mockReturnValue(request.promise);
    const { result } = renderVerification();

    act(() => {
      result.current.setCode(TOTP_CODE);
    });
    act(() => {
      void result.current.verify(submitEvent());
    });

    expect(result.current.isVerifying).toBe(true);

    await act(async () => {
      request.resolve({ data: null, error: null });
      await request.promise;
    });

    expect(result.current.isVerifying).toBe(false);
    expect(mocks.router.replace).toHaveBeenCalledWith(TARGET);
  });

  // breaks when: the length gate compares against the TOTP length instead of codeLengthFor(isBackupMode).
  it("requires the longer backup code after switching modes", async () => {
    const { result } = renderVerification();

    act(() => {
      result.current.setCode(TOTP_CODE);
    });
    act(() => {
      result.current.toggleBackupMode();
    });

    expect(result.current.isBackupMode).toBe(true);
    expect(result.current.code).toBe("");

    await typeAndVerify(result, TOTP_CODE);

    expect(mocks.toast.error).toHaveBeenCalledWith("error_enter_backup_code");
    expect(mocks.verifyTotp).not.toHaveBeenCalled();
    expect(mocks.verifyBackupCode).not.toHaveBeenCalled();
  });

  it("verifies an eleven-character backup code without trusting the device", async () => {
    const { result } = renderVerification();

    act(() => {
      result.current.toggleBackupMode();
    });
    await typeAndVerify(result, BACKUP_CODE);

    expect(mocks.verifyBackupCode).toHaveBeenCalledWith({ code: BACKUP_CODE });
    expect(mocks.verifyTotp).not.toHaveBeenCalled();
    expect(mocks.toast.success).toHaveBeenCalledWith("success_authenticated");
    expect(mocks.router.replace).toHaveBeenCalledWith(TARGET);
  });

  it("switches back to the authenticator without touching the auth endpoint", () => {
    const { result } = renderVerification();

    act(() => {
      result.current.toggleBackupMode();
    });
    act(() => {
      result.current.toggleBackupMode();
    });

    expect(result.current.isBackupMode).toBe(false);
    expect(mocks.verifyTotp).not.toHaveBeenCalled();
    expect(mocks.verifyBackupCode).not.toHaveBeenCalled();
  });

  it("surfaces the provider message for an invalid code and stays on the form", async () => {
    mocks.verifyTotp.mockResolvedValueOnce({
      data: null,
      error: { message: "Invalid code" },
    });
    const { result } = renderVerification();

    await typeAndVerify(result, TOTP_CODE);

    const mapped = mocks.errorMessage.mock.calls[0]?.[0];
    expect(mapped).toBeInstanceOf(Error);
    expect((mapped as Error).message).toBe("Invalid code");
    expect(mocks.toast.error).toHaveBeenCalledWith("Invalid code");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(mocks.setTwoFactorParam).not.toHaveBeenCalled();
    expect(result.current.isVerifying).toBe(false);
  });

  it("surfaces an expired backup code message", async () => {
    mocks.verifyBackupCode.mockResolvedValueOnce({
      data: null,
      error: { message: "Invalid backup code" },
    });
    const { result } = renderVerification();

    act(() => {
      result.current.toggleBackupMode();
    });
    await typeAndVerify(result, BACKUP_CODE);

    expect(mocks.toast.error).toHaveBeenCalledWith("Invalid backup code");
    expect(mocks.router.replace).not.toHaveBeenCalled();
  });

  it("surfaces a rejected request and clears the verifying flag", async () => {
    mocks.verifyTotp.mockRejectedValueOnce(new Error("fetch failed"));
    const { result } = renderVerification();

    await typeAndVerify(result, TOTP_CODE);

    expect(mocks.toast.error).toHaveBeenCalledWith("fetch failed");
    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(result.current.isVerifying).toBe(false);
  });

  it("accepts a retry after an invalid code", async () => {
    mocks.verifyTotp.mockResolvedValueOnce({ data: null, error: { message: "Invalid code" } });
    const { result } = renderVerification();

    await typeAndVerify(result, TOTP_CODE);
    expect(mocks.router.replace).not.toHaveBeenCalled();

    await typeAndVerify(result, TOTP_CODE);

    expect(mocks.verifyTotp).toHaveBeenCalledTimes(2);
    expect(mocks.router.replace).toHaveBeenCalledTimes(1);
    expect(mocks.router.replace).toHaveBeenCalledWith(TARGET);
  });

  it("dismisses by clearing the two_factor query param", () => {
    const { result } = renderVerification();

    act(() => {
      result.current.dismiss();
    });

    expect(mocks.setTwoFactorParam).toHaveBeenCalledWith(null);
    expect(mocks.router.replace).not.toHaveBeenCalled();
  });
});
