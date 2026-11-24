/**
 * E2E tests for the simplified signup flow.
 *
 * Tests the single-step signup form:
 * - Password mismatch / weakness → checklist shows failures
 * - Missing required fields → submit button disabled
 * - Valid client-side form state enables submission
 *
 * Run with: npx playwright test tests/signup.spec.ts
 */

import { test, expect } from "@playwright/test";

const unique = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

async function fillSignupForm(
  page: import("@playwright/test").Page,
  overrides: Partial<{
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    confirmPassword: string;
  }> = {},
) {
  const tag = unique();
  const values = {
    firstName: "Test",
    lastName: "User",
    email: `${tag}@test.com`,
    password: "SecurePass1!test",
    confirmPassword: "SecurePass1!test",
    ...overrides,
  };

  await page.getByLabel(/first name/i).fill(values.firstName);
  await page.getByLabel(/last name/i).fill(values.lastName);
  await page.getByLabel(/email/i).fill(values.email);
  await page.getByLabel(/^password$/i).fill(values.password);
  await page.getByLabel(/confirm password/i).fill(values.confirmPassword);
}

test.describe("Signup Flow", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("language", "en");
    });
    await page.goto("/signup");
    await expect(page.locator("form")).toBeVisible();
  });

  test("submit button is disabled when form is empty", async ({ page }) => {
    const submitBtn = page.getByRole("button", { name: /create account/i });
    await expect(submitBtn).toBeDisabled();
  });

  test("submit button is disabled with weak password", async ({ page }) => {
    await fillSignupForm(page, {
      password: "short",
      confirmPassword: "short",
    });

    const submitBtn = page.getByRole("button", { name: /create account/i });
    await expect(submitBtn).toBeDisabled();
  });

  test("password requirements checklist appears when typing password", async ({
    page,
  }) => {
    await page.getByLabel(/^password$/i).fill("Ab");

    // The checklist should be visible
    const checklist = page.locator("[data-testid='password-checklist']").or(
      page.getByText(/at least 10 characters/i),
    );
    await expect(checklist.first()).toBeVisible();
  });

  test("submit button is disabled when passwords do not match", async ({
    page,
  }) => {
    await fillSignupForm(page, {
      password: "StrongPass1!xx",
      confirmPassword: "DifferentPass1!xx",
    });

    const submitBtn = page.getByRole("button", { name: /create account/i });
    await expect(submitBtn).toBeDisabled();
  });

  test("submit button is enabled when the signup form is valid", async ({
    page,
  }) => {
    await fillSignupForm(page, {
      firstName: "E2E",
      lastName: "Tester",
    });

    const submitBtn = page.getByRole("button", { name: /create account/i });
    await expect(submitBtn).toBeEnabled();
  });

  test("login link navigates to login page", async ({ page }) => {
    const loginLink = page.getByRole("link", { name: /log in/i });
    await expect(loginLink).toBeVisible();
    await loginLink.click();
    await expect(page).toHaveURL(/\/login/);
  });
});
