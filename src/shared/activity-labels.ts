// History's words for a logged change: what happened and to which kind of record. The History
// page and the notices of an agent's changes (desktop/agent-notice.ts) both use them, each with
// its own `t`: the window's, or the main process's in the same language.
import type { AgentActivity } from "./desktop-contract";
import type { Translate } from "./i18n-core";
import { entityLabelKey, isEntityType } from "./entity-types";

/** A record type's name, such as "Customer", for `entity_type` (stored snake_case); `kind`, the record's own kind column, names an expense an expense. */
// A type no build declares (a newer file) shows as stored.
export const activityEntityLabel = (type: string, t: Translate, kind?: unknown) => (isEntityType(type) ? t(entityLabelKey(type, kind)) : type);

export const ACTION_LABELS = { create: "Created", update: "Updated", delete: "Deleted", reverse: "Reversed" } as const;


/** An agent's changes as one notice: a title, and the first three changes as History words them. */
export function agentActivityText({ agent, changes }: AgentActivity, t: Translate) {
  const title = t("{{name}} made {{count}} changes", { name: agent, count: changes.length });
  const lines = changes
    .slice(0, 3)
    .map((change) =>
      [t(ACTION_LABELS[change.action as keyof typeof ACTION_LABELS] ?? change.action), activityEntityLabel(change.entityType, t), change.entityLabel]
        .filter(Boolean)
        .join(" · "),
    );
  if (changes.length > 3) lines.push(t("and {{count}} more", { count: changes.length - 3 }));
  return { title, body: lines.join("; ") };
}
