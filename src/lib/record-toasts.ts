// The one wording of a record's save and delete confirmations, from its kind
// (src/shared/entity-types.ts): the title says what happened, the description
// names the kind and the record, and the action opens it (History after a
// deletion, where it can be undone). Never word a record's toast per dialog.
import { labelValue, t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { followLink, toastLinks } from "@/lib/toast-actions";
import { entityLabelKey, entityLink, type EntityType } from "@/shared/entity-types";
import type { Link } from "@/shared/links";

// `recordKind` is the record's own kind column, which names an expense an expense.
const describe = (kind: EntityType, name?: string | null, recordKind?: string) =>
  name ? labelValue(t(entityLabelKey(kind, recordKind)), name) : t(entityLabelKey(kind, recordKind));

/**
 * A record of `kind` was created (`isNew`) or changed, or the change
 * `completed` it (a purchase order received in full). The action opens it:
 * `link` when the place it was saved from differs from its kind's (a
 * workshop appointment, an expense), else its kind's link with `id`.
 */
export function recordSavedToast(
  kind: EntityType,
  {
    isNew,
    completed = false,
    name,
    id,
    recordKind,
    link = entityLink(kind, id),
  }: { isNew: boolean; completed?: boolean; name?: string | null; id?: string | null; recordKind?: string; link?: Link },
) {
  const title = isNew ? t("Created") : completed ? t("Completed") : t("Changes saved");
  toast({ title, description: describe(kind, name, recordKind), actions: link ? [followLink(link)] : [] });
}

/** A record of `kind` (and of its own `recordKind`) was deleted. */
export function recordDeletedToast(kind: EntityType, name?: string | null, recordKind?: string) {
  toast({ title: t("Deleted"), description: describe(kind, name, recordKind), actions: [toastLinks.history()] });
}
