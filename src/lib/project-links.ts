// The project's public addresses. The app never contacts them: the person
// opens or copies them in their own browser.
export const PROJECT_URL = "https://github.com/michailkoutsouris/lm-korvin";
export const RELEASES_URL = `${PROJECT_URL}/releases`;
export const NEW_ISSUE_URL = `${PROJECT_URL}/issues/new`;

/** The public tracker's new-issue page, with the app version filled in. */
export const newIssueUrl = (version: string) =>
  `${NEW_ISSUE_URL}?${new URLSearchParams({ body: `\n\n---\nLM Korvin version: ${version}` })}`;
