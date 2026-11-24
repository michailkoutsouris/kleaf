export type LocalAvatarKind = "customer" | "supplier" | "profile";

/**
 * Avatars are read from the business file through their `/api/files/<id>`
 * URL; there is no separate cache. This hook keeps its former signature so
 * callers (`LocalAvatarImage`, `ProfileAvatarButton`) stay unchanged.
 */
export function useLocalAvatarUrl(
  _kind: LocalAvatarKind,
  _id: string | null | undefined,
  sourceUrl?: string | null,
): string | null {
  return sourceUrl ?? null;
}
