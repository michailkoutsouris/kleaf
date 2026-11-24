import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const userAEmail = process.env.E2E_USER_A_EMAIL?.trim();
const userBEmail = process.env.E2E_USER_B_EMAIL?.trim();
const userCEmail = process.env.E2E_USER_C_EMAIL?.trim();
const fixturePassword = process.env.E2E_USER_PASSWORD;
const hasFixtures = Boolean(
  userAEmail && userBEmail && userCEmail && fixturePassword,
);

type RpcResult = Record<string, unknown>;

async function login(context: BrowserContext, email: string, password: string) {
  const page = await context.newPage();
  const websocketUrls: string[] = [];
  page.on("websocket", (socket) => websocketUrls.push(socket.url()));
  await page.addInitScript(() => localStorage.setItem("language", "en"));
  await page.goto("/login");
  await page.getByLabel(/^email$/i).fill(email);
  await page.getByLabel(/^password$/i).fill(password);
  const signedIn = page.waitForResponse(
    (response) => response.url().includes("/api/auth/sign-in/email") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: /^login$/i }).click();
  expect((await signedIn).ok()).toBe(true);

  const organizationId = await page.evaluate(async () => {
    const response = await fetch("/api/user/context", { credentials: "include" });
    if (!response.ok) throw new Error(`user context failed: ${response.status}`);
    const context = await response.json() as {
      activeOrganizationId?: string | null;
      organizations?: Array<{ id?: string }>;
    };
    const organizationId = context.activeOrganizationId ?? context.organizations?.[0]?.id;
    if (!organizationId) throw new Error("fixture user has no organization");
    if (!context.activeOrganizationId) {
      const active = await fetch("/api/auth/organization/set-active", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId }),
      });
      if (!active.ok) throw new Error(`set-active failed: ${active.status}`);
    }
    return organizationId;
  });
  return { page, organizationId, websocketUrls };
}

async function rpc(
  page: Page,
  organizationId: string,
  operation: string,
  args: Record<string, unknown>,
): Promise<RpcResult> {
  return page.evaluate(async ({ organizationId, operation, args }) => {
    const response = await fetch(`/api/rpc/${operation}`, {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/json",
        "X-Korvin-Organization-Id": organizationId,
      },
      body: JSON.stringify(args),
    });
    const body = await response.json().catch(() => ({})) as RpcResult;
    if (!response.ok) {
      throw new Error(`${operation} failed (${response.status}): ${JSON.stringify(body)}`);
    }
    return body;
  }, { organizationId, operation, args });
}

async function rpcAttempt(
  page: Page,
  organizationId: string,
  operation: string,
  args: Record<string, unknown>,
): Promise<{ status: number; body: RpcResult }> {
  return page.evaluate(async ({ organizationId, operation, args }) => {
    const response = await fetch(`/api/rpc/${operation}`, {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/json",
        "X-Korvin-Organization-Id": organizationId,
      },
      body: JSON.stringify(args),
    });
    return {
      status: response.status,
      body: await response.json().catch(() => ({})) as RpcResult,
    };
  }, { organizationId, operation, args });
}

test.describe("organization realtime across independent sessions", () => {
  test.skip(
    !hasFixtures,
    "requires explicit local fixture credentials; run booking-authenticated-test.ts with KEEP_FIXTURES=1",
  );

  test("converges two sessions for one user while isolating another organization", async ({ browser }) => {
    test.setTimeout(90_000);
    const firstContext = await browser.newContext();
    const secondContext = await browser.newContext();
    const collaboratorContext = await browser.newContext();
    const isolatedContext = await browser.newContext();
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const initialName = `E2E Realtime ${stamp}`;
    const updatedName = `${initialName} Updated`;
    let createdId = "";
    let replayedId = "";
    let currentVersion: number | undefined;

    try {
      const first = await login(firstContext, userAEmail!, fixturePassword!);
      const second = await login(secondContext, userAEmail!, fixturePassword!);
      const collaborator = await login(
        collaboratorContext,
        userCEmail!,
        fixturePassword!,
      );
      const isolated = await login(isolatedContext, userBEmail!, fixturePassword!);
      expect(second.organizationId).toBe(first.organizationId);
      expect(collaborator.organizationId).toBe(first.organizationId);
      expect(isolated.organizationId).not.toBe(first.organizationId);

      const [firstSession, secondSession] = await Promise.all([
        firstContext.cookies(),
        secondContext.cookies(),
      ]);
      const firstSessionToken = firstSession.find((cookie) => cookie.name.includes("session"))?.value;
      const secondSessionToken = secondSession.find((cookie) => cookie.name.includes("session"))?.value;
      expect(firstSessionToken).toBeTruthy();
      expect(secondSessionToken).toBeTruthy();
      expect(secondSessionToken).not.toBe(firstSessionToken);

      await Promise.all([
        first.page.goto("/operations/customers"),
        second.page.goto("/operations/customers"),
        collaborator.page.goto("/operations/customers"),
        isolated.page.goto("/operations/customers"),
      ]);
      await Promise.all([
        expect(first.page.locator("h1.korvin-header-title")).toBeVisible(),
        expect(second.page.locator("h1.korvin-header-title")).toBeVisible(),
        expect(collaborator.page.locator("h1.korvin-header-title")).toBeVisible(),
        expect(isolated.page.locator("h1.korvin-header-title")).toBeVisible(),
      ]);
      await Promise.all(
        [first, second, collaborator, isolated].map((session) =>
          expect
            .poll(
              () =>
                session.websocketUrls.filter((url) =>
                  url.includes("/api/sync/connect"),
                ).length,
              { timeout: 10_000 },
            )
            .toBeGreaterThanOrEqual(2),
        ),
      );

      const replayMutationId = `e2e-replay-${stamp}`;
      const replayArgs = {
        customerType: "individual",
        fullName: `${initialName} Idempotent`,
        country: "GRC",
        clientMutationId: replayMutationId,
      };
      const [firstReplay, secondReplay] = await Promise.all([
        rpcAttempt(
          first.page,
          first.organizationId,
          "customers.upsertCustomer",
          replayArgs,
        ),
        rpcAttempt(
          second.page,
          second.organizationId,
          "customers.upsertCustomer",
          replayArgs,
        ),
      ]);
      expect(firstReplay.status).toBe(200);
      expect(secondReplay.status).toBe(200);
      replayedId = String(firstReplay.body.publicId ?? firstReplay.body.id ?? "");
      expect(replayedId).toMatch(/^CUS-/);
      expect(secondReplay.body.publicId ?? secondReplay.body.id).toBe(replayedId);

      const mismatchedReplay = await rpcAttempt(
        collaborator.page,
        collaborator.organizationId,
        "customers.upsertCustomer",
        {
          ...replayArgs,
          fullName: `${initialName} Reused Differently`,
        },
      );
      expect(mismatchedReplay.status).toBe(409);
      expect(mismatchedReplay.body.code).toBe("IDEMPOTENCY_KEY_REUSED");

      const created = await rpc(first.page, first.organizationId, "customers.upsertCustomer", {
        customerType: "individual",
        fullName: initialName,
        country: "GRC",
        clientMutationId: `e2e-create-${stamp}`,
      });
      createdId = String(created.publicId ?? created.id ?? "");
      currentVersion = Number(created.version ?? 1);
      expect(createdId).toMatch(/^CUS-/);

      const createConvergenceStartedAt = Date.now();
      await Promise.all([
        expect(first.page.getByText(initialName, { exact: true })).toBeVisible({ timeout: 25_000 }),
        expect(second.page.getByText(initialName, { exact: true })).toBeVisible({ timeout: 25_000 }),
        expect(collaborator.page.getByText(initialName, { exact: true })).toBeVisible({ timeout: 25_000 }),
      ]);
      expect(Date.now() - createConvergenceStartedAt).toBeLessThan(12_000);
      await expect(isolated.page.getByText(initialName, { exact: true })).toHaveCount(0);

      const updated = await rpc(second.page, second.organizationId, "customers.upsertCustomer", {
        id: createdId,
        customerType: "individual",
        fullName: updatedName,
        country: "GRC",
        expectedVersion: currentVersion,
        clientMutationId: `e2e-update-${stamp}`,
      });
      currentVersion = Number(updated.version ?? currentVersion + 1);
      const updateConvergenceStartedAt = Date.now();
      await Promise.all([
        expect(first.page.getByText(updatedName, { exact: true })).toBeVisible({ timeout: 25_000 }),
        expect(second.page.getByText(updatedName, { exact: true })).toBeVisible({ timeout: 25_000 }),
        expect(collaborator.page.getByText(updatedName, { exact: true })).toBeVisible({ timeout: 25_000 }),
      ]);
      expect(Date.now() - updateConvergenceStartedAt).toBeLessThan(12_000);
      await expect(isolated.page.getByText(updatedName, { exact: true })).toHaveCount(0);

      const firstRaceName = `${initialName} Race A`;
      const collaboratorRaceName = `${initialName} Race C`;
      const raceArgs = {
        id: createdId,
        customerType: "individual",
        country: "GRC",
        expectedVersion: currentVersion,
      };
      const [firstRace, collaboratorRace] = await Promise.all([
        rpcAttempt(first.page, first.organizationId, "customers.upsertCustomer", {
          ...raceArgs,
          fullName: firstRaceName,
          clientMutationId: `e2e-race-a-${stamp}`,
        }),
        rpcAttempt(
          collaborator.page,
          collaborator.organizationId,
          "customers.upsertCustomer",
          {
            ...raceArgs,
            fullName: collaboratorRaceName,
            clientMutationId: `e2e-race-c-${stamp}`,
          },
        ),
      ]);
      expect([firstRace.status, collaboratorRace.status].sort()).toEqual([
        200,
        409,
      ]);
      const winner = firstRace.status === 200 ? firstRace : collaboratorRace;
      const loser = firstRace.status === 409 ? firstRace : collaboratorRace;
      expect(loser.body.code).toBe("VERSION_CONFLICT");
      const winningName = String(winner.body.fullName ?? winner.body.full_name);
      currentVersion = Number(winner.body.version ?? currentVersion + 1);
      const raceConvergenceStartedAt = Date.now();
      await Promise.all([
        expect(first.page.getByText(winningName, { exact: true })).toBeVisible({ timeout: 25_000 }),
        expect(second.page.getByText(winningName, { exact: true })).toBeVisible({ timeout: 25_000 }),
        expect(collaborator.page.getByText(winningName, { exact: true })).toBeVisible({ timeout: 25_000 }),
      ]);
      expect(Date.now() - raceConvergenceStartedAt).toBeLessThan(12_000);
      await expect(isolated.page.getByText(winningName, { exact: true })).toHaveCount(0);
    } finally {
      if (createdId) {
        const pages = firstContext.pages();
        const page = pages[0];
        if (page) {
          const context = await page.evaluate(async () => {
            const response = await fetch("/api/user/context", { credentials: "include" });
            return response.ok ? response.json() : null;
          }) as { activeOrganizationId?: string | null } | null;
          if (context?.activeOrganizationId) {
            await rpc(page, context.activeOrganizationId, "customers.deleteCustomer", {
              id: createdId,
              clientMutationId: `e2e-delete-${stamp}`,
            });
          }
        }
      }
      if (replayedId) {
        const page = firstContext.pages()[0];
        if (page) {
          const context = await page.evaluate(async () => {
            const response = await fetch("/api/user/context", { credentials: "include" });
            return response.ok ? response.json() : null;
          }) as { activeOrganizationId?: string | null } | null;
          if (context?.activeOrganizationId) {
            await rpc(page, context.activeOrganizationId, "customers.deleteCustomer", {
              id: replayedId,
              clientMutationId: `e2e-delete-replayed-${stamp}`,
            });
          }
        }
      }
      await Promise.all([
        firstContext.close(),
        secondContext.close(),
        collaboratorContext.close(),
        isolatedContext.close(),
      ]);
    }
  });
});
