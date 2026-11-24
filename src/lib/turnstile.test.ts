import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TurnstileRenderOptions = {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
  "timeout-callback"?: () => void;
  theme?: string;
  size?: string;
  appearance?: string;
  execution?: string;
};

type TurnstileApi = {
  render: (
    container: string | HTMLElement,
    options: TurnstileRenderOptions,
  ) => string;
  execute: (containerOrWidgetId: string | HTMLElement) => void;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

async function loadTurnstileModule() {
  vi.resetModules();
  return import("@/lib/turnstile");
}

describe("ensureTurnstileScript", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  beforeEach(() => {
    const browserWindow = window as Window & { turnstile?: TurnstileApi };

    document.head.innerHTML = "";
    document.body.innerHTML = "";
    delete browserWindow.turnstile;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.stubGlobal("window", originalWindow);
    vi.stubGlobal("document", originalDocument);
  });

  it("rejects outside browser environments", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);

    const { ensureTurnstileScript } = await loadTurnstileModule();
    await expect(ensureTurnstileScript()).rejects.toThrow(
      "Turnstile is only available in the browser",
    );
  });

  it("resolves immediately when turnstile is already available", async () => {
    const browserWindow = window as Window & { turnstile?: TurnstileApi };

    const turnstileStub: TurnstileApi = {
      render: vi
        .fn<
          (
            container: string | HTMLElement,
            options: TurnstileRenderOptions,
          ) => string
        >()
        .mockReturnValue("widget-id"),
      execute: vi.fn<(containerOrWidgetId: string | HTMLElement) => void>(),
      reset: vi.fn<(widgetId: string) => void>(),
      remove: vi.fn<(widgetId: string) => void>(),
    };

    browserWindow.turnstile = turnstileStub;
    const { ensureTurnstileScript } = await loadTurnstileModule();

    await expect(ensureTurnstileScript()).resolves.toBeUndefined();
    expect(
      document.querySelector('script[data-turnstile-script="true"]'),
    ).toBeNull();
  });

  it("injects the script once and reuses the same in-flight promise", async () => {
    const { ensureTurnstileScript } = await loadTurnstileModule();

    const firstPromise = ensureTurnstileScript();
    const secondPromise = ensureTurnstileScript();

    expect(secondPromise).toBe(firstPromise);

    const script = document.querySelector<HTMLScriptElement>(
      'script[data-turnstile-script="true"]',
    );
    expect(script).not.toBeNull();
    expect(script?.src).toContain(
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    );

    script?.dispatchEvent(new Event("load"));

    await expect(firstPromise).resolves.toBeUndefined();
  });

  it("reuses an existing turnstile script tag instead of appending another", async () => {
    const existingScript = document.createElement("script");
    existingScript.dataset.turnstileScript = "true";
    document.head.appendChild(existingScript);

    const appendSpy = vi.spyOn(document.head, "appendChild");
    const { ensureTurnstileScript } = await loadTurnstileModule();

    const pending = ensureTurnstileScript();

    expect(appendSpy).not.toHaveBeenCalled();

    existingScript.dispatchEvent(new Event("load"));
    await expect(pending).resolves.toBeUndefined();

    appendSpy.mockRestore();
  });

  it("allows retry after a failed load", async () => {
    const { ensureTurnstileScript } = await loadTurnstileModule();

    const firstAttempt = ensureTurnstileScript();
    const script = document.querySelector<HTMLScriptElement>(
      'script[data-turnstile-script="true"]',
    );
    script?.dispatchEvent(new Event("error"));

    await expect(firstAttempt).rejects.toThrow(
      "Failed to load Turnstile script",
    );

    const retryAttempt = ensureTurnstileScript();
    expect(retryAttempt).not.toBe(firstAttempt);

    script?.dispatchEvent(new Event("load"));
    await expect(retryAttempt).resolves.toBeUndefined();
  });
});

describe("executeTurnstileInvisible", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    vi.stubEnv("VITE_TURNSTILE_ENABLED", "true");
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "test-site-key");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.stubGlobal("window", originalWindow);
    vi.stubGlobal("document", originalDocument);
  });

  it("resolves with a token when verification succeeds", async () => {
    const browserWindow = window as Window & { turnstile?: TurnstileApi };

    let capturedCallback: ((token: string) => void) | null = null;

    browserWindow.turnstile = {
      render: vi.fn((_container: string | HTMLElement, opts: TurnstileRenderOptions) => {
        capturedCallback = opts.callback;
        // Simulate async Cloudflare verification
        setTimeout(() => opts.callback("test-token-123"), 10);
        return "invisible-widget-id";
      }),
      execute: vi.fn(),
      reset: vi.fn(),
      remove: vi.fn(),
    };

    const { executeTurnstileInvisible } = await loadTurnstileModule();
    const token = await executeTurnstileInvisible();

    expect(token).toBe("test-token-123");
    expect(capturedCallback).not.toBeNull();
    expect(browserWindow.turnstile!.render).toHaveBeenCalledWith(
      expect.any(HTMLDivElement),
      expect.objectContaining({
        appearance: "interaction-only",
        execution: "execute",
        sitekey: "test-site-key",
      }),
    );
    expect(browserWindow.turnstile!.render).toHaveBeenCalledWith(
      expect.any(HTMLDivElement),
      expect.not.objectContaining({
        size: expect.any(String),
      }),
    );
    expect(browserWindow.turnstile!.execute).toHaveBeenCalledWith("invisible-widget-id");
    expect(browserWindow.turnstile!.remove).toHaveBeenCalledWith("invisible-widget-id");
  });

  it("rejects when the error callback fires", async () => {
    const browserWindow = window as Window & { turnstile?: TurnstileApi };

    browserWindow.turnstile = {
      render: vi.fn((_container: string | HTMLElement, opts: TurnstileRenderOptions) => {
        setTimeout(() => opts["error-callback"]?.(), 10);
        return "invisible-widget-id";
      }),
      execute: vi.fn(),
      reset: vi.fn(),
      remove: vi.fn(),
    };

    const { executeTurnstileInvisible } = await loadTurnstileModule();
    await expect(executeTurnstileInvisible()).rejects.toThrow(
      "Turnstile verification failed",
    );
  });

  it("rejects when the expired callback fires", async () => {
    const browserWindow = window as Window & { turnstile?: TurnstileApi };

    browserWindow.turnstile = {
      render: vi.fn((_container: string | HTMLElement, opts: TurnstileRenderOptions) => {
        setTimeout(() => opts["expired-callback"]?.(), 10);
        return "invisible-widget-id";
      }),
      execute: vi.fn(),
      reset: vi.fn(),
      remove: vi.fn(),
    };

    const { executeTurnstileInvisible } = await loadTurnstileModule();
    await expect(executeTurnstileInvisible()).rejects.toThrow(
      "Turnstile token expired",
    );
  });

  it("rejects when the timeout callback fires", async () => {
    const browserWindow = window as Window & { turnstile?: TurnstileApi };

    browserWindow.turnstile = {
      render: vi.fn((_container: string | HTMLElement, opts: TurnstileRenderOptions) => {
        setTimeout(() => opts["timeout-callback"]?.(), 10);
        return "invisible-widget-id";
      }),
      execute: vi.fn(),
      reset: vi.fn(),
      remove: vi.fn(),
    };

    const { executeTurnstileInvisible } = await loadTurnstileModule();
    await expect(executeTurnstileInvisible()).rejects.toThrow(
      "Turnstile verification timed out",
    );
  });

  it("cleans up the hidden container after resolution", async () => {
    const browserWindow = window as Window & { turnstile?: TurnstileApi };

    browserWindow.turnstile = {
      render: vi.fn((_container: string | HTMLElement, opts: TurnstileRenderOptions) => {
        setTimeout(() => opts.callback("token"), 10);
        return "widget-id";
      }),
      execute: vi.fn(),
      reset: vi.fn(),
      remove: vi.fn(),
    };

    const { executeTurnstileInvisible } = await loadTurnstileModule();
    await executeTurnstileInvisible();

    // The hidden container should be removed from the DOM after resolution
    const containers = document.querySelectorAll("div[style*='-9999px']");
    expect(containers.length).toBe(0);
  });

  it("rejects when turnstile is not available after script load", async () => {
    // Don't set window.turnstile — ensureTurnstileScript will resolve
    // but turnstile won't be available
    const browserWindow = window as Window & { turnstile?: TurnstileApi };
    delete browserWindow.turnstile;

    // Inject a script tag so ensureTurnstileScript resolves
    const script = document.createElement("script");
    script.dataset.turnstileScript = "true";
    document.head.appendChild(script);

    const { executeTurnstileInvisible } = await loadTurnstileModule();
    const promise = executeTurnstileInvisible();

    // Fire the load event to resolve ensureTurnstileScript
    script.dispatchEvent(new Event("load"));

    await expect(promise).rejects.toThrow("Turnstile not available");
  });
});
