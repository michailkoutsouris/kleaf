import { useAuth } from "@/context/AuthContext";

type OrgRole = "owner" | "admin" | "editor" | "viewer";

export function useOrgRole() {
  const { organization } = useAuth();
  const role = organization?.role as OrgRole | undefined;

  return {
    role,
    isViewer: role === "viewer",
    isEditor: role === "editor",
    canEdit: role === "editor" || role === "admin" || role === "owner",
    canManage: role === "admin" || role === "owner",
    isOwner: role === "owner",
    canRead: true, // all roles
  };
}
