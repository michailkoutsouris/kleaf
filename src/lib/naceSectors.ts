import { defineVocabulary } from "@/lib/vocabulary";
import { NACE_SECTIONS } from "@/shared/nace";

/** The NACE Rev. 2 sections, by their official names (Greek: the ΚΑΔ sections). */
export const NACE_SECTOR = defineVocabulary(NACE_SECTIONS);
