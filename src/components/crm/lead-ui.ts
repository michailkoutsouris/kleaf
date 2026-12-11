import type { LeadRecord, LeadStage } from "@/lib/crm-storage";
import { formatDate, RECORD_DATE } from "@/lib/formats";
import { defineVocabulary } from "@/lib/vocabulary";
import { CLOSED_LEAD_STAGES, LEAD_ACTIVITY_KINDS, LEAD_STAGES } from "@/shared/vocabularies";

// A stage takes a colour only for how a lead ended; an open stage is neutral.
export const LEAD_STAGE = defineVocabulary(LEAD_STAGES.entries);

export const LEAD_SOURCE = defineVocabulary({
  referral: { label: "Referral" },
  phone: { label: "Phone" },
  walk_in: { label: "Walk-in" },
  website: { label: "Website" },
  other: { label: "Other" },
});

export const LEAD_ACTIVITY = defineVocabulary(LEAD_ACTIVITY_KINDS.entries);

export const isClosedStage = (stage: LeadStage) => CLOSED_LEAD_STAGES.includes(stage);

/** A lead's next follow-up day, the same on the board and in Follow-ups due. */
export const formatFollowUp = (lead: Pick<LeadRecord, "nextFollowUpAt">) => formatDate(lead.nextFollowUpAt, RECORD_DATE);
