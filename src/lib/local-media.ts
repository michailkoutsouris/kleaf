export type LocalAvatarKind = "customer" | "supplier" | "profile";

/**
 * Avatars are served directly from their R2-backed source URL; there is no
 * offline blob cache. This hook keeps its former signature so callers
 * (`LocalAvatarImage`, `ProfileAvatarButton`) stay unchanged.
 */
export function useLocalAvatarUrl(
  _kind: LocalAvatarKind,
  _id: string | null | undefined,
  sourceUrl?: string | null,
): string | null {
  return sourceUrl ?? null;
}
