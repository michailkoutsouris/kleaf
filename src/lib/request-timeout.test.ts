import { afterEach, describe, expect, it, vi } from "vitest";

import {
  RequestTimeoutError,
  toUserFacingRequestError,
  withRequestTimeout,
} from "@/lib/request-timeout";

afterEach(() => {
  vi.useRealTimers();
});

describe("withRequestTimeout", () => {
  it("resolves when the wrapped promise settles before timeout", async () => {
    vi.useFakeTimers();

    const wrapped = withRequestTimeout(
      new Promise<string>((resolve) => {
        setTimeout(() => resolve("ok"), 20);
      }),
      { timeoutMs: 200 },
    );

    await vi.advanceTimersByTimeAsync(20);

    await expect(wrapped).resolves.toBe("ok");
  });

  it("rejects with RequestTimeoutError when timeout is exceeded", async () => {
    vi.useFakeTimers();

    const wrapped = withRequestTimeout(new Promise<string>(() => {}), {
      timeoutMs: 50,
      message: "Custom timeout message",
    });
    const rejection = wrapped.catch((error) => error as Error);

    await vi.advanceTimersByTimeAsync(50);

    const error = await rejection;
    expect(error).toBeInstanceOf(RequestTimeoutError);
    expect(error).toMatchObject({
      message: "Custom timeout message",
    });
  });

  it("uses the default timeout message when none is provided", async () => {
    vi.useFakeTimers();

    const wrapped = withRequestTimeout(new Promise<string>(() => {}), {
      timeoutMs: 25,
    });
    const rejection = wrapped.catch((error) => error as Error);

    await vi.advanceTimersByTimeAsync(25);

    const error = await rejection;
    expect(error).toMatchObject({
      name: "RequestTimeoutError",
      message: "The server is taking too long to respond. Please try again.",
    });
  });
});

describe("toUserFacingRequestError", () => {
  it("returns timeout messages unchanged", () => {
    const error = new RequestTimeoutError("Please wait a bit");

    expect(toUserFacingRequestError(error)).toBe("Please wait a bit");
  });

  it("maps captcha failures to a user-friendly message", () => {
    const error = new Error("captcha verification failed");

    expect(toUserFacingRequestError(error)).toBe(
      "Please complete the security check",
    );
  });

  it("maps network failures to a connectivity message", () => {
    const error = new Error("Failed to fetch");

    expect(toUserFacingRequestError(error)).toBe(
      "Network connection lost. Please check your internet connection and try again.",
    );
  });

  it("returns the original error message when it is already user-facing", () => {
    const error = new Error("Password is incorrect");

    expect(toUserFacingRequestError(error, "Fallback message")).toBe(
      "Password is incorrect",
    );
  });

  it("falls back when error is unknown", () => {
    expect(toUserFacingRequestError({ raw: true }, "Fallback message")).toBe(
      "Fallback message",
    );
  });
});
