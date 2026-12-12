// @vitest-environment jsdom
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import { act, renderHook } from "@testing-library/react";
import type { UseFormReturn } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MagicLinkSchemaValue } from "./magic-link";
import { useSignInSubmission } from "./use-sign-in-submission";

const EMAIL = "user@example.com";
const TARGET = "/dashboard";
const NEW_USER_TARGET = "/welcome";
const CAPTCHA_COOKIE = "cf-turnstile-response";
const CAPTCHA_TOKEN = "captcha-token";

const mocks = vi.hoisted(() => ({
  getValues: vi.fn(),
  magicLink: vi.fn(),
  resetTurnstile: vi.fn(),
  setClientCookie: vi.fn(),
  social: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  track: vi.fn(),
}));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: { signIn: { magicLink: mocks.magicLink, social: mocks.social } },
}));

vi.mock("@/shared/lib/cookies", () => ({ setClientCookie: mocks.setClientCookie }));

vi.mock("@/shared/lib/posthog-client", () => ({ trackClientEvent: mocks.track }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

const VALUES: MagicLinkSchemaValue = { email: EMAIL };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function renderSubmission(email = "") {
  mocks.getValues.mockReturnValue(email);

  return renderHook(() =>
    useSignInSubmission({
      form: { getValues: mocks.getValues } as unknown as UseFormReturn<MagicLinkSchemaValue>,
      newUserTarget: NEW_USER_TARGET,
      target: TARGET,
    }),
  );
}

function attachTurnstile(result: ReturnType<typeof renderSubmission>["result"]) {
  result.current.turnstileRef.current = {
    reset: mocks.resetTurnstile,
  } as unknown as TurnstileInstance;
}

describe("useSignInSubmission", () => {
  beforeEach(() => {
    mocks.getValues.mockReset();
    mocks.magicLink.mockReset();
    mocks.magicLink.mockResolvedValue({ data: null, error: null });
    mocks.resetTurnstile.mockReset();
    mocks.setClientCookie.mockReset();
    mocks.social.mockReset();
    mocks.social.mockResolvedValue({ data: null, error: null });
    mocks.toast.error.mockReset();
    mocks.toast.success.mockReset();
    mocks.track.mockReset();
  });

  it("starts idle with no turnstile widget attached", () => {
    const { result } = renderSubmission();

    expect(result.current.isSent).toBe(false);
    expect(result.current.isVerifying).toBe(false);
    expect(result.current.loadingProvider).toBeNull();
    expect(result.current.sentEmail).toBeNull();
    expect(result.current.turnstileRef.current).toBeNull();
  });

  it("defers the email submission until the captcha returns a token", async () => {
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });

    expect(mocks.resetTurnstile).toHaveBeenCalledTimes(1);
    expect(mocks.magicLink).not.toHaveBeenCalled();
    expect(mocks.setClientCookie).not.toHaveBeenCalled();
    expect(result.current.isVerifying).toBe(true);
    expect(result.current.loadingProvider).toBeNull();
  });

  it("stops waiting when the turnstile widget was never mounted", async () => {
    const { result } = renderSubmission();

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });

    expect(mocks.resetTurnstile).not.toHaveBeenCalled();
    expect(mocks.magicLink).not.toHaveBeenCalled();
    expect(result.current.isVerifying).toBe(false);
  });

  it("sends the magic link with the captcha token and both redirect targets", async () => {
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });

    expect(mocks.setClientCookie).toHaveBeenCalledWith(CAPTCHA_COOKIE, CAPTCHA_TOKEN, 300);
    expect(mocks.magicLink).toHaveBeenCalledWith({
      callbackURL: TARGET,
      email: EMAIL,
      fetchOptions: { headers: { "x-captcha-response": CAPTCHA_TOKEN } },
      newUserCallbackURL: NEW_USER_TARGET,
    });
    expect(mocks.toast.success).toHaveBeenCalledWith("sent_toast_success");
    expect(mocks.track).toHaveBeenCalledWith("sign_in_email_sent", { provider: "email" });
    expect(result.current.isSent).toBe(true);
    expect(result.current.sentEmail).toBe(EMAIL);
    expect(result.current.isVerifying).toBe(false);
    expect(result.current.loadingProvider).toBeNull();
  });

  it("marks the email provider as loading while the magic link is in flight", async () => {
    const request = deferred<{ data: null; error: null }>();
    mocks.magicLink.mockReturnValue(request.promise);
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    act(() => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });

    expect(result.current.loadingProvider).toBe("email");
    expect(result.current.isSent).toBe(false);

    await act(async () => {
      request.resolve({ data: null, error: null });
      await request.promise;
    });

    expect(result.current.loadingProvider).toBeNull();
    expect(result.current.isSent).toBe(true);
    expect(result.current.sentEmail).toBe(EMAIL);
  });

  it("resets the widget and reports the error when the magic link is rejected", async () => {
    mocks.magicLink.mockRejectedValueOnce(new Error("mailer down"));
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    mocks.resetTurnstile.mockClear();
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("sent_toast_error");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.resetTurnstile).toHaveBeenCalledTimes(1);
    expect(mocks.track).not.toHaveBeenCalled();
    expect(result.current.isSent).toBe(false);
    expect(result.current.sentEmail).toBeNull();
    expect(result.current.loadingProvider).toBeNull();
  });

  it("reports an error that resolves instead of throwing", async () => {
    mocks.magicLink.mockResolvedValueOnce({ data: null, error: { message: "email not allowed" } });
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    mocks.resetTurnstile.mockClear();
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("sent_toast_error");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
    expect(result.current.isSent).toBe(false);
    expect(mocks.resetTurnstile).toHaveBeenCalledTimes(1);
    expect(result.current.loadingProvider).toBeNull();
  });

  // breaks when: the failed attempt keeps turnstileToken, so a retry submits without a fresh captcha.
  it("asks the captcha widget for a new token on the next attempt after a failure", async () => {
    mocks.magicLink.mockRejectedValueOnce(new Error("mailer down"));
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    mocks.resetTurnstile.mockClear();
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });
    await act(async () => {
      await result.current.onSubmit(VALUES);
    });

    expect(mocks.magicLink).toHaveBeenCalledTimes(1);
    expect(mocks.resetTurnstile).toHaveBeenCalledTimes(2);
    expect(result.current.isVerifying).toBe(true);

    await act(async () => {
      result.current.onTurnstileSuccess("second-token");
    });

    expect(mocks.magicLink).toHaveBeenCalledTimes(2);
    expect(mocks.magicLink).toHaveBeenLastCalledWith(
      expect.objectContaining({
        fetchOptions: { headers: { "x-captcha-response": "second-token" } },
      }),
    );
    expect(result.current.isSent).toBe(true);
  });

  it("submits straight away when a captcha token is already cached", async () => {
    const { result } = renderSubmission();
    attachTurnstile(result);

    act(() => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });
    await act(async () => {
      await result.current.onSubmit(VALUES);
    });

    expect(mocks.magicLink).toHaveBeenCalledTimes(1);
    expect(mocks.resetTurnstile).not.toHaveBeenCalled();
    expect(result.current.isSent).toBe(true);
  });

  it("drops a pending submission when the captcha reports an error", async () => {
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    act(() => {
      result.current.onTurnstileError();
    });
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("error_verification_service");
    expect(mocks.magicLink).not.toHaveBeenCalled();
    expect(result.current.isVerifying).toBe(false);
  });

  it("drops a pending submission when the captcha token expires", async () => {
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    act(() => {
      result.current.onTurnstileExpire();
    });
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });

    expect(mocks.magicLink).not.toHaveBeenCalled();
    expect(result.current.isVerifying).toBe(false);
  });

  it("keeps the sent screen when the captcha expires after the email went out", async () => {
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });
    act(() => {
      result.current.onTurnstileExpire();
    });

    expect(result.current.isSent).toBe(true);
    expect(result.current.sentEmail).toBe(EMAIL);
  });

  it("returns to the sign-in step when the sent state is reset", async () => {
    const { result } = renderSubmission();
    attachTurnstile(result);

    await act(async () => {
      await result.current.onSubmit(VALUES);
    });
    await act(async () => {
      result.current.onTurnstileSuccess(CAPTCHA_TOKEN);
    });
    act(() => {
      result.current.reset();
    });

    expect(result.current.isSent).toBe(false);
  });

  it("starts the yandex flow with the typed email as the login hint", async () => {
    const { result } = renderSubmission(EMAIL);

    await act(async () => {
      await result.current.signIn("yandex");
    });

    expect(mocks.social).toHaveBeenCalledWith({
      callbackURL: TARGET,
      loginHint: EMAIL,
      newUserCallbackURL: NEW_USER_TARGET,
      provider: "yandex",
    });
    expect(mocks.track).toHaveBeenCalledWith("sign_in_attempted", { provider: "yandex" });
    expect(mocks.track.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.social.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
    expect(mocks.toast.error).not.toHaveBeenCalled();
    expect(result.current.loadingProvider).toBeNull();
  });

  it("omits the login hint when the form has no email yet", async () => {
    const { result } = renderSubmission("");

    await act(async () => {
      await result.current.signIn("yandex");
    });

    expect(mocks.social).toHaveBeenCalledWith({
      callbackURL: TARGET,
      loginHint: undefined,
      newUserCallbackURL: NEW_USER_TARGET,
      provider: "yandex",
    });
  });

  it("marks the provider as loading while the social request is in flight", async () => {
    const request = deferred<{ data: null; error: null }>();
    mocks.social.mockReturnValue(request.promise);
    const { result } = renderSubmission(EMAIL);

    act(() => {
      void result.current.signIn("yandex");
    });

    expect(result.current.loadingProvider).toBe("yandex");

    await act(async () => {
      request.resolve({ data: null, error: null });
      await request.promise;
    });

    expect(result.current.loadingProvider).toBeNull();
  });

  it("reports a social error that resolves instead of throwing", async () => {
    mocks.social.mockResolvedValueOnce({ data: null, error: { message: "provider disabled" } });
    const { result } = renderSubmission(EMAIL);

    await act(async () => {
      await result.current.signIn("yandex");
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("error_social_signin_failed");
    expect(result.current.loadingProvider).toBeNull();
  });

  it("reports a rejected social request and clears the loading provider", async () => {
    mocks.social.mockRejectedValueOnce(new Error("popup closed"));
    const { result } = renderSubmission(EMAIL);

    await act(async () => {
      await result.current.signIn("yandex");
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("error_social_signin_failed");
    expect(mocks.track).toHaveBeenCalledWith("sign_in_attempted", { provider: "yandex" });
    expect(result.current.loadingProvider).toBeNull();
  });
});
