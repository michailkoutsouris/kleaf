// Sign-in is gone (Better Auth, organizations and roles were removed). The
// local service (src/local/service.ts) runs every dispatch as the fixed local
// owner. The web-era Worker in index.ts has no way to identify anyone, so it
// fails closed until "Delete Postgres, Neon and the Cloudflare Worker" removes it.

export interface OrgSession {
  userId: string;
  user: { id: string; email: string; name?: string | null };
  organizationId: string;
  sessionId?: string | null;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Always refuses: the Worker cannot serve organization data without sign-in. */
export function requireOrgSession(): OrgSession {
  throw new HttpError(410, "The hosted service was removed. Run the local service (bun run dev:local).");
}
