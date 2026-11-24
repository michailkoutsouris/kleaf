/**
 * LM Korvin E2E - Signup/Auth route hardening verification.
 *
 * These tests run against the live Docker Compose stack and cover the current
 * Better Auth signup surface. Legacy signup start/abort endpoints are no
 * longer part of the runtime contract.
 */

import { expect, test, type Page } from "@playwright/test";

async function setupPage(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("language", "en");
  });

  await page.route("**/challenges.cloudflare.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `
        window.turnstile = {
          render: function(el, opts) {
            if (opts && opts.callback) opts.callback("e2e-test-token");
            return "e2e-widget-id";
          },
          execute: function() {},
          reset: function() {},
          remove: function() {},
        };
      `,
    });
  });
}

async function openNotOnboardedLogin(page: Page) {
  await setupPage(page);
  await page.goto("/login?error=not_onboarded");
  await page.waitForLoadState("domcontentloaded");

  const errorText = page.locator(
    "text=/not linked to an active LM Korvin|sign up first|δεν είναι συνδεμένος|εγγραφείτε πρώτα/i",
  );
  await expect(errorText).toBeVisible({ timeout: 15_000 });
}

async function expectSettledLoginPage(page: Page) {
  await page.waitForTimeout(2_000);
  expect(page.url()).toContain("/login");
  await expect(page.locator(".animate-spin")).toHaveCount(0);
}

test.describe("Signup/auth route hardening", () => {
  test("renders the signup form in the requested language without a loading loop", async ({
    page,
  }) => {
    await setupPage(page);
    await page.goto("/signup");
    await page.waitForLoadState("domcontentloaded");

    await expect(
      page.getByRole("heading", { name: /create your account/i }),
    ).toBeVisible();
    await expect(page.getByLabel(/first name/i)).toBeVisible();
    await expect(page.getByLabel(/last name/i)).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(
      page.getByRole("button", { name: /create account/i }),
    ).toBeDisabled();
    await expect(page.locator(".animate-spin")).toHaveCount(0);
  });

  test("/login?error=not_onboarded shows the expected error without a loading loop", async ({
    page,
  }) => {
    await openNotOnboardedLogin(page);
    await expectSettledLoginPage(page);
  });

  test("unauthenticated /dashboard redirects to /login cleanly", async ({
    page,
  }) => {
    await setupPage(page);
    await page.goto("/dashboard");

    await page.waitForURL("**/login**", { timeout: 15_000 });
    await expectSettledLoginPage(page);
  });

  test("not_onboarded error URL is cleaned after display", async ({ page }) => {
    await openNotOnboardedLogin(page);
    await expect(async () => {
      expect(page.url()).toMatch(/\/login\/?$/);
    }).toPass({ timeout: 5_000 });
  });
});
