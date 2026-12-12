// The one wording of a record's save and delete confirmations, from its kind
// (src/shared/entity-types.ts): the title says what happened, the description
// names the kind and the record, and the action opens it (History after a
// deletion, where it can be undone). Never word a record's toast per dialog.
import { labelValue, t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { followLink, toastLinks } from "@/lib/toast-actions";
import { ENTITY_TYPES, entityLink, type EntityType } from "@/shared/entity-types";
import type { Link } from "@/shared/links";

const describe = (kind: EntityType, name?: string | null) =>
  name ? labelValue(t(ENTITY_TYPES[kind].label), name) : t(ENTITY_TYPES[kind].label);

/**
 * A record of `kind` was created (`isNew`) or changed. The action opens it:
 * `link` when the place it was saved from differs from its kind's (a
 * workshop appointment, an expense), else its kind's link with `id`.
 */
export function recordSavedToast(
  kind: EntityType,
  { isNew, name, id, link = entityLink(kind, id) }: { isNew: boolean; name?: string | null; id?: string | null; link?: Link },
) {
  toast({ title: isNew ? t("Created") : t("Changes saved"), description: describe(kind, name), actions: link ? [followLink(link)] : [] });
}

/** A record of `kind` was deleted. */
export function recordDeletedToast(kind: EntityType, name?: string | null) {
  toast({ title: t("Deleted"), description: describe(kind, name), actions: [toastLinks.history()] });
}
