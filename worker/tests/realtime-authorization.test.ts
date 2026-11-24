import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Auth } from "../src/auth";
import type { Env } from "../src/types";
import {
  getOrgSessionFromAuthSession,
  resolveAuthSession,
} from "../src/session";
import { authorizeSyncScope } from "../src/routes/realtime";

vi.mock("../src/session", () => ({
  getOrgSessionFromAuthSession: vi.fn(),
  resolveAuthSession: vi.fn(),
}));

const resolveSession = vi.mocked(resolveAuthSession);
const resolveOrganization = vi.mocked(getOrgSessionFromAuthSession);
const auth = {} as Auth;
const env = {} as Env;
const headers = new Headers();
const authSession = {
  user: { id: "user-1", email: "user@example.com" },
  session: { id: "session-1", activeOrganizationId: "org-1" },
};

describe("realtime scope authorization", () => {
  beforeEach(() => {
    resolveSession.mockReset();
    resolveOrganization.mockReset();
    resolveSession.mockResolvedValue(authSession as never);
  });

  it("authorizes an organization from the already resolved session", async () => {
    resolveOrganization.mockResolvedValue({
      userId: "user-1",
      user: { id: "user-1", email: "user@example.com" },
      organizationId: "org-1",
      role: "owner",
      sessionId: "session-1",
    });

    await expect(
      authorizeSyncScope(auth, env, headers, "organization", "org-1"),
    ).resolves.toEqual({
      scopeType: "organization",
      scopeId: "org-1",
      userId: "user-1",
      sessionId: "session-1",
    });
    expect(resolveSession).toHaveBeenCalledOnce();
    expect(resolveOrganization).toHaveBeenCalledOnce();
    expect(resolveOrganization).toHaveBeenCalledWith(env, authSession);
  });

  it("authorizes a user scope without an organization lookup", async () => {
    await expect(
      authorizeSyncScope(auth, env, headers, "user", "user-1"),
    ).resolves.toMatchObject({ scopeType: "user", scopeId: "user-1" });
    expect(resolveSession).toHaveBeenCalledOnce();
    expect(resolveOrganization).not.toHaveBeenCalled();
  });
});
