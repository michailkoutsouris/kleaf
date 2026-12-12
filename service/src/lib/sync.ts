// Row version stamps.
export function buildCreateSyncFields(args: { now: number }) {
  return { version: 1, updatedAt: args.now };
}
