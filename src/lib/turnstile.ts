// Cloudflare Turnstile types
declare global {
  interface Window {
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "compact" | "flexible";
          appearance?: "always" | "execute" | "interaction-only";
          execution?: "render" | "execute";
          "timeout-callback"?: () => void;
        },
      ) => string;
      execute: (containerOrWidgetId: string | HTMLElement) => void;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";

export const CAPTCHA_ENABLED =
  String(import.meta.env.VITE_TURNSTILE_ENABLED ?? "false").toLowerCase() ===
    "true" && !!TURNSTILE_SITE_KEY;

let turnstileScriptPromise: Promise<void> | null = null;

export function ensureTurnstileScript() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile is only available in the browser"));
  }

  if ((window as Window & { turnstile?: unknown }).turnstile) {
    return Promise.resolve();
  }

  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-turnstile-script="true"]',
    );

    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Turnstile script")),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.turnstileScript = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Turnstile script"));
    document.head.appendChild(script);
  }).catch((error) => {
    turnstileScriptPromise = null;
    throw error;
  });

  return turnstileScriptPromise;
}

const TURNSTILE_VERIFICATION_TIMEOUT_MS = 15_000;

/**
 * Execute an invisible Turnstile challenge and return the verification token.
 *
 * Creates a hidden off-screen container, renders a manually executed Turnstile
 * widget, and resolves with the token once Cloudflare verifies the request.
 * The container and widget are cleaned up after resolution.
 */
export async function executeTurnstileInvisible(): Promise<string> {
  await ensureTurnstileScript();

  if (!window.turnstile) {
    throw new Error("Turnstile not available");
  }

  return new Promise<string>((resolve, reject) => {
    const container = document.createElement("div");
    container.style.position = "fixed";
    container.style.top = "-9999px";
    container.style.left = "-9999px";
    document.body.appendChild(container);

    let widgetId: string | null = null;
    let settled = false;

    const cleanup = () => {
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          /* widget already removed */
        }
      }
      container.remove();
    };

    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error("Turnstile verification timed out"));
      }
    }, TURNSTILE_VERIFICATION_TIMEOUT_MS);

    try {
      widgetId = window.turnstile!.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token: string) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            cleanup();
            resolve(token);
          }
        },
        "expired-callback": () => {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            cleanup();
            reject(new Error("Turnstile token expired"));
          }
        },
        "error-callback": () => {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            cleanup();
            reject(new Error("Turnstile verification failed"));
          }
        },
        "timeout-callback": () => {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            cleanup();
            reject(new Error("Turnstile verification timed out"));
          }
        },
        execution: "execute",
        appearance: "interaction-only",
      });
      window.turnstile!.execute(widgetId);
    } catch (err) {
      settled = true;
      clearTimeout(timeoutId);
      cleanup();
      reject(err);
    }
  });
}
