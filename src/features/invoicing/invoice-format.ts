import { defineVocabulary } from "@/lib/vocabulary";
import { DELIVERY_PURPOSES, DELIVERY_STATUSES, DOCUMENT_ISSUE_KINDS } from "@/shared/vocabularies";

/** Why goods move under a delivery note. */
export const DELIVERY_PURPOSE = defineVocabulary(DELIVERY_PURPOSES.entries);

/** Where a delivery note's goods are on their way to the customer. */
export const DELIVERY_STATUS = defineVocabulary(DELIVERY_STATUSES.entries);

/** Which document a draft invoice is issued as. */
export const DOCUMENT_ISSUE_KIND = defineVocabulary(DOCUMENT_ISSUE_KINDS.entries);
