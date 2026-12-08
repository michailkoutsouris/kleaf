/** What a notification row can hold: the service's schema enforces these, and the toast store trims to them before recording. */
export const NOTIFICATION_LIMITS = {
  title: 500,
  body: 5_000,
  actions: 5,
  actionLabel: 200,
  route: 500,
} as const;
