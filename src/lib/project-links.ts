// The project's public addresses. The window opens or copies them in the
// person's own browser; only the main process's update check reaches the
// releases (ADR-0004, docs/updates.md).
export const PROJECT_URL = "https://github.com/michailkoutsouris/lm-korvin";
export const RELEASES_URL = `${PROJECT_URL}/releases`;
export const NEW_ISSUE_URL = `${PROJECT_URL}/issues/new`;

/** The public tracker's new-issue page, with the app version filled in. */
export const newIssueUrl = (version: string) =>
  `${NEW_ISSUE_URL}?${new URLSearchParams({ body: `\n\n---\nLM Korvin version: ${version}` })}`;
