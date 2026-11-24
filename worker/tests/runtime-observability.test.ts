import { beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  captureException: vi.fn(),
  setContext: vi.fn(),
  setFingerprint: vi.fn(),
  setLevel: vi.fn(),
  setTag: vi.fn(),
}));

vi.mock("@sentry/cloudflare", () => ({
  captureException: sentry.captureException,
  withScope: (callback: (scope: {
    setContext: typeof sentry.setContext;
    setFingerprint: typeof sentry.setFingerprint;
    setLevel: typeof sentry.setLevel;
    setTag: typeof sentry.setTag;
  }) => void) => callback({
    setContext: sentry.setContext,
    setFingerprint: sentry.setFingerprint,
    setLevel: sentry.setLevel,
    setTag: sentry.setTag,
  }),
}));

import {
  reportAuthSessionResolutionFailure,
  reportDatabaseCapacityExhausted,
  resetRuntimeObservabilityStateForTests,
  reportSyncTransportFailure,
} from "../src/lib/runtime-observability";

describe("runtime failure diagnostics", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sentry.captureException.mockReset();
    sentry.setContext.mockReset();
    sentry.setFingerprint.mockReset();
    sentry.setLevel.mockReset();
    sentry.setTag.mockReset();
    resetRuntimeObservabilityStateForTests();
  });

  it("tags a sync failure by safe boundary metadata without scope identities", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("internal error");

    reportSyncTransportFailure({
      error,
      component: "durable_object",
      stage: "accept_websocket",
      scopeType: "organization",
      requestId: "request-1",
      durationMs: 12.6,
    });

    expect(sentry.setTag).toHaveBeenCalledWith(
      "sync.stage",
      "accept_websocket",
    );
    expect(sentry.setContext).toHaveBeenCalledWith(
      "sync_transport",
      expect.objectContaining({
        component: "durable_object",
        scopeType: "organization",
        requestId: "request-1",
        durationMs: 13,
      }),
    );
    expect(sentry.captureException).toHaveBeenCalledWith(error);
    const logged = String(consoleError.mock.calls[0]?.[0]);
    expect(logged).toContain('"stage":"accept_websocket"');
    expect(logged).not.toContain("scopeId");
    expect(logged).not.toContain("sessionId");
    expect(logged).not.toContain("userId");
  });

  it("identifies session resolution failures without treating them as expiry", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("connection failed");

    reportAuthSessionResolutionFailure(error);

    expect(sentry.setTag).toHaveBeenCalledWith("auth.stage", "get_session");
    expect(sentry.captureException).toHaveBeenCalledWith(error);
  });

  it("groups and rate-limits the root capacity incident", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("exceeded the compute time quota");

    expect(reportDatabaseCapacityExhausted({
      error,
      stage: "sign_in",
      requestId: "request-1",
    })).toBe(true);
    expect(reportDatabaseCapacityExhausted({
      error,
      stage: "sign_in",
      requestId: "request-2",
    })).toBe(false);

    expect(sentry.captureException).toHaveBeenCalledOnce();
    expect(sentry.setFingerprint).toHaveBeenCalledWith([
      "neon",
      "compute-quota-exhausted",
    ]);
  });
});
