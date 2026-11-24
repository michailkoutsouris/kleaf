import { createAccessControl } from "better-auth/plugins/access";

// Mirror of the org access-control model in src/lib/auth-client.ts. Keep both
// in sync — the client and server must agree on statements + roles.
//
// Two enforcement regimes share this model:
//  • `organization` / `member` / `invitation` — consumed by Better Auth's org
//    plugin (auth.api + hasPermission). These are the load-bearing ACL for
//    member/invitation/org management.
//  • `domainData` / `settings` / `dataManagement` — Better Auth never checks
//    these; they document the intent that the custom RPC/HTTP handlers enforce
//    via EDITOR_ROLES / MANAGE_ROLES / owner-only checks. Keep the grants below
//    byte-accurate to that enforcement so the model is a truthful spec:
//      domainData  → create/update/delete = EDITOR_ROLES (owner/admin/editor)
//      settings.update → MANAGE_ROLES (owner/admin) [settings.ts guard]
//      dataManagement  → owner-only (export/import/delete-with-data/clear)
export const orgStatements = {
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  domainData: ["create", "read", "update", "delete"],
  settings: ["read", "update"],
  dataManagement: ["export", "import", "delete"],
} as const;

export const ac = createAccessControl(orgStatements);

export const roles = {
  owner: ac.newRole({
    organization: ["update", "delete"],
    member: ["create", "update", "delete"],
    invitation: ["create", "cancel"],
    domainData: ["create", "read", "update", "delete"],
    settings: ["read", "update"],
    dataManagement: ["export", "import", "delete"],
  }),
  admin: ac.newRole({
    organization: ["update"],
    member: ["create", "update", "delete"],
    invitation: ["create", "cancel"],
    domainData: ["create", "read", "update", "delete"],
    settings: ["read", "update"],
    // Data export/import/wipe is owner-only in both the UI (isOwner gate) and
    // the server (org.role !== "owner"). Admin gets no dataManagement grant so
    // the model doesn't overstate the role.
    dataManagement: [],
  }),
  editor: ac.newRole({
    domainData: ["create", "read", "update", "delete"],
    settings: ["read"],
  }),
  viewer: ac.newRole({
    domainData: ["read"],
    settings: ["read"],
  }),
};

// Roles permitted to write business/domain data (mirrors EDITOR_ROLES in the
// Convex modules, e.g. convex/customers.ts).
export const EDITOR_ROLES = new Set(["owner", "admin", "editor"]);

// Roles permitted to manage the org / perform privileged actions like reversing
// logged actions from the History page (mirrors `canManage` in useOrgRole).
export const MANAGE_ROLES = new Set(["owner", "admin"]);
